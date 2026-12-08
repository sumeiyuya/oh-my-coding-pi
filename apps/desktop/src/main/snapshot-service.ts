import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type {
  SnapshotCreateResult,
  SnapshotEntry,
  SnapshotListResult,
  SnapshotRestoreResult,
  SnapshotSummary,
} from "@oh-my-coding-pi/shared";

/**
 * 工作区文件快照（M4-09）。
 *
 * 一件事：**在某一刻把工作区的样子记下来**，之后能原样复制到别处核对。
 *
 * 边界（很重要）：
 * - 只写 `.omcp/snapshots/<ts>/`，**从不删除、不覆盖任何工作区文件**；
 * - 「恢复」只能恢复到**不存在的新目录**，目标已存在直接拒 —— 没有原地回滚这条路；
 * - 排除表挡住依赖与构建产物，否则一次快照就是几个 GB；
 * - 超限降级成「只记哈希、不拷内容」，宁可少存也不能把磁盘写满。
 */

export const SNAPSHOT_MAX_FILES = 5000;
export const SNAPSHOT_MAX_FILE_BYTES = 8 * 1024 * 1024;
export const SNAPSHOT_MAX_TOTAL_BYTES = 200 * 1024 * 1024;
export const SNAPSHOT_MAX_DEPTH = 8;

/** 目录名黑名单（任意层级命中即跳过）。 */
export const SNAPSHOT_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "release",
  "dist",
  "out",
  "build",
  ".venv",
  "venv",
  "env",
  "__pycache__",
  ".ipynb_checkpoints",
  ".mypy_cache",
  ".pytest_cache",
]);

/** 相对工作区根的路径前缀黑名单：快照自己与素材缓存不该进快照。 */
const SKIP_PREFIXES = [".omcp/snapshots", ".omcp/assets"];

function snapshotsRoot(root: string): string {
  return join(root, ".omcp", "snapshots");
}

/** 快照时间戳：`YYYYMMDD-HHmmss`，字典序 = 时间序。 */
export function snapshotStamp(date = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function shouldSkip(rel: string, name: string, isDir: boolean): boolean {
  if (isDir && SNAPSHOT_SKIP_DIRS.has(name)) return true;
  if (name.startsWith(".") && name !== ".omcp") return true;
  for (const prefix of SKIP_PREFIXES) {
    if (rel === prefix || rel.startsWith(`${prefix}/`)) return true;
  }
  // .omcp 里只放状态文件，递归到第 2 层就够（.omcp/*.json）
  if (rel.startsWith(".omcp/") && rel.split("/").length > 2) return true;
  return false;
}

interface WalkHit {
  path: string;
  bytes: number;
  abs: string;
}

function walk(root: string, relDir: string, depth: number, out: WalkHit[]): void {
  if (out.length >= SNAPSHOT_MAX_FILES) return;
  const absDir = relDir ? join(root, relDir) : root;
  let dirents;
  try {
    dirents = readdirSync(absDir, { withFileTypes: true });
  } catch {
    return;
  }
  dirents.sort((a, b) => a.name.localeCompare(b.name));

  for (const d of dirents) {
    if (out.length >= SNAPSHOT_MAX_FILES) return;
    const rel = relDir ? `${relDir}/${d.name}` : d.name;
    if (shouldSkip(rel, d.name, d.isDirectory())) continue;

    if (d.isDirectory()) {
      if (depth + 1 > SNAPSHOT_MAX_DEPTH) continue;
      walk(root, rel, depth + 1, out);
      continue;
    }
    if (!d.isFile()) continue;
    let bytes = 0;
    try {
      bytes = statSync(join(root, rel)).size;
    } catch {
      continue;
    }
    out.push({ path: rel, bytes, abs: join(root, rel) });
  }
}

export function hashFile(file: string): string {
  const buf = readFileSync(file);
  return createHash("sha256").update(buf).digest("hex");
}

interface Manifest {
  version: 1;
  ts: string;
  label?: string;
  createdAt: string;
  entries: SnapshotEntry[];
}

function manifestPath(root: string, ts: string): string {
  return join(snapshotsRoot(root), ts, "manifest.json");
}

function readManifest(root: string, ts: string): Manifest | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(manifestPath(root, ts), "utf8"));
    if (!raw || typeof raw !== "object") return null;
    const m = raw as Manifest;
    if (!Array.isArray(m.entries)) return null;
    return m;
  } catch {
    return null;
  }
}

function summarize(root: string, ts: string, prev: Manifest | null): SnapshotSummary | null {
  const m = readManifest(root, ts);
  if (!m) return null;
  const prevMap = new Map((prev?.entries ?? []).map((e) => [e.path, e.hash]));
  const curMap = new Map(m.entries.map((e) => [e.path, e.hash]));
  let added = 0;
  let changed = 0;
  for (const [path, hash] of curMap) {
    const old = prevMap.get(path);
    if (old === undefined) added += 1;
    else if (old !== hash) changed += 1;
  }
  let removed = 0;
  for (const path of prevMap.keys()) if (!curMap.has(path)) removed += 1;

  return {
    ts,
    ...(m.label ? { label: m.label } : {}),
    createdAt: m.createdAt,
    files: m.entries.length,
    bytes: m.entries.reduce((sum, e) => sum + e.bytes, 0),
    added,
    changed,
    removed,
    unstored: m.entries.filter((e) => !e.stored).length,
  };
}

/** 新建一份快照。返回摘要（与上一份比对的 added/changed/removed）。 */
export function createSnapshot(root: string, label?: string): SnapshotCreateResult {
  const hits: WalkHit[] = [];
  walk(root, "", 0, hits);

  const ts = snapshotStamp();
  let dir = join(snapshotsRoot(root), ts);
  // 同一秒内连续两次（脚本里很常见）：往后推到下一个空闲秒，而不是报错
  let bump = 0;
  while (existsSync(dir) && bump < 120) {
    bump += 1;
    dir = join(snapshotsRoot(root), snapshotStamp(new Date(Date.now() + bump * 1000)));
  }
  if (existsSync(dir)) return { ok: false, error: "快照目录创建失败：同名目录一直存在" };
  const stamp = dir.slice(snapshotsRoot(root).length + 1);

  const entries: SnapshotEntry[] = [];
  let storedBytes = 0;
  try {
    mkdirSync(join(dir, "files"), { recursive: true });
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  for (const hit of hits) {
    let hash = "";
    try {
      hash = hashFile(hit.abs);
    } catch {
      continue;
    }
    const canStore = hit.bytes <= SNAPSHOT_MAX_FILE_BYTES && storedBytes + hit.bytes <= SNAPSHOT_MAX_TOTAL_BYTES;
    if (canStore) {
      const dest = join(dir, "files", hit.path);
      try {
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(hit.abs, dest);
        storedBytes += hit.bytes;
      } catch {
        // 拷不动就降级成只记哈希
        entries.push({ path: hit.path, bytes: hit.bytes, hash, stored: false });
        continue;
      }
    }
    entries.push({ path: hit.path, bytes: hit.bytes, hash, stored: canStore });
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));

  // 上一份用于算差异
  const prevTs = listSnapshots(root).snapshots[0]?.ts;
  const manifest: Manifest = {
    version: 1,
    ts: stamp,
    ...(label?.trim() ? { label: label.trim().slice(0, 120) } : {}),
    createdAt: new Date().toISOString(),
    entries,
  };

  try {
    writeFileSync(manifestPath(root, stamp), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  const summary = summarize(root, stamp, prevTs ? readManifest(root, prevTs) : null);
  return summary ? { ok: true, summary } : { ok: false, error: "写完后读不回快照清单" };
}

/** 列出快照，新的在前；差异按它与上一份（时间上更早的那份）比对。 */
export function listSnapshots(root: string): SnapshotListResult {
  const base = snapshotsRoot(root);
  if (!existsSync(base)) return { snapshots: [] };
  let names: string[];
  try {
    names = readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{8}-\d{6}$/.test(d.name))
      .map((d) => d.name)
      .sort()
      .reverse();
  } catch (err) {
    return { snapshots: [], error: (err as Error).message };
  }

  const snapshots: SnapshotSummary[] = [];
  for (const [i, ts] of names.entries()) {
    const older = names[i + 1];
    const summary = summarize(root, ts, older ? readManifest(root, older) : null);
    if (summary) snapshots.push(summary);
  }
  return { snapshots };
}

export function loadSnapshot(root: string, ts: string): Manifest | null {
  if (!/^\d{8}-\d{6}$/.test(ts)) return null;
  return readManifest(root, ts);
}

/**
 * 恢复到一个**新目录**。
 *
 * 目标必须不存在（父目录可以存在）。逐条写，失败的记进 failures，
 * 不因为一个文件失败就丢掉其余文件。
 */
export function restoreSnapshot(root: string, ts: string, targetRaw: string): SnapshotRestoreResult {
  const manifest = loadSnapshot(root, ts);
  if (!manifest) return { ok: false, written: 0, failures: [], error: `找不到快照 ${ts}` };

  const target = resolve(String(targetRaw ?? ""));
  if (!targetRaw || !isAbsolute(targetRaw)) {
    return { ok: false, written: 0, failures: [], error: "恢复目标必须是绝对路径" };
  }
  if (existsSync(target)) {
    return { ok: false, written: 0, failures: [], error: "目标目录已存在；请换一个不存在的新目录" };
  }

  const failures: { path: string; error: string }[] = [];
  let written = 0;
  const sourceDir = join(snapshotsRoot(root), ts, "files");

  for (const entry of manifest.entries) {
    if (!entry.stored) {
      failures.push({ path: entry.path, error: "快照里只记了哈希，没有副本" });
      continue;
    }
    const src = join(sourceDir, entry.path);
    const dest = join(target, entry.path);
    // 双保险：快照清单里的路径不该跑出目标目录
    const relOut = relative(target, resolve(dest));
    if (!relOut || relOut.startsWith("..") || isAbsolute(relOut)) {
      failures.push({ path: entry.path, error: "路径越界" });
      continue;
    }
    try {
      if (!existsSync(src)) {
        failures.push({ path: entry.path, error: "快照副本缺失" });
        continue;
      }
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
      written += 1;
    } catch (err) {
      failures.push({ path: entry.path, error: (err as Error).message });
    }
  }

  return { ok: failures.length === 0, written, failures };
}
