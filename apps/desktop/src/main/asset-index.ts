import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { AssetEntry, AssetProblem, AssetsIndex } from "@oh-my-coding-pi/shared";

/**
 * 素材索引（M4-01）。
 *
 * 只做“有哪些素材、多大、什么时候改过”——**不解码图片**。
 * 尺寸与缩略图留给 asset-service（需要 Electron 的 nativeImage），
 * 这样这一层是纯 fs，能在 node --test 里跑。
 *
 * 扫描纪律：
 * 1. 只看约定目录（figures / results / data/processed），不进 .omcp；
 * 2. 深度上限 4 层、条数上限 2000，超了标 truncated 而不是继续爬；
 * 3. 单文件超 64 MB 记 too-large，仍然列出（面板显示降级态），不读内容。
 */

/** 扫描根目录，顺序即面板里的默认分组顺序。 */
export const ASSET_SCAN_DIRS = ["figures", "results", "data/processed"] as const;

/** 这些目录名一律不进。 */
export const ASSET_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".omcp",
  "release",
  "dist",
  "out",
  "build",
  ".venv",
  "venv",
  "__pycache__",
  ".ipynb_checkpoints",
]);

export const ASSET_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg"]);

export const ASSET_MAX_ENTRIES = 2000;
export const ASSET_MAX_FILE_BYTES = 64 * 1024 * 1024;
export const ASSET_MAX_DEPTH = 4;

function indexFile(root: string): string {
  return join(root, ".omcp", "assets", "index.json");
}

/**
 * 把相对路径解析到工作区内。
 * 越界（`..` / 绝对路径）返回 null —— 素材面板不能借此读到工作区外的东西。
 */
export function resolveAssetPath(root: string, relPath: string): { abs: string; rel: string } | null {
  if (typeof relPath !== "string" || !relPath.trim()) return null;
  const raw = relPath.trim().replace(/\\/g, "/");
  if (raw.includes("\0")) return null;
  const abs = resolve(root, raw);
  const out = relative(root, abs);
  if (!out || out.startsWith("..") || isAbsolute(out)) return null;
  return { abs, rel: out.replace(/\\/g, "/") };
}

function problemOf(size: number): AssetProblem | undefined {
  return size > ASSET_MAX_FILE_BYTES ? "too-large" : undefined;
}

interface WalkState {
  entries: AssetEntry[];
  scanned: number;
  skipped: number;
  truncated: boolean;
}

function walk(absDir: string, relDir: string, depth: number, state: WalkState): void {
  if (state.truncated) return;
  let names: string[];
  try {
    names = readdirSync(absDir);
  } catch {
    return;
  }
  names.sort();

  for (const name of names) {
    if (state.entries.length >= ASSET_MAX_ENTRIES) {
      state.truncated = true;
      return;
    }
    if (name.startsWith(".")) {
      state.skipped += 1;
      continue;
    }
    const abs = join(absDir, name);
    const rel = relDir ? `${relDir}/${name}` : name;

    let st;
    try {
      st = statSync(abs);
    } catch {
      state.skipped += 1;
      continue;
    }

    if (st.isDirectory()) {
      if (ASSET_SKIP_DIRS.has(name) || depth + 1 > ASSET_MAX_DEPTH) {
        state.skipped += 1;
        continue;
      }
      walk(abs, rel, depth + 1, state);
      continue;
    }

    state.scanned += 1;
    if (!st.isFile()) continue;
    const ext = extname(name).toLowerCase();
    if (!ASSET_EXTS.has(ext)) continue;

    state.entries.push({
      path: rel,
      name,
      ext: ext.slice(1),
      bytes: st.size,
      mtime: Math.round(st.mtimeMs),
      source: relDir.split("/")[0] ?? "",
      ...(problemOf(st.size) ? { problem: problemOf(st.size) } : {}),
    });
  }
}

/** 上一版索引里的尺寸，按「路径 + 大小 + mtime」对齐，文件一改就作废。 */
function reuseSize(prevPath: string, prev: Map<string, AssetEntry>, entry: AssetEntry): void {
  const old = prev.get(entry.path);
  if (!old || !old.width || !old.height) return;
  if (old.bytes !== entry.bytes || old.mtime !== entry.mtime) return;
  entry.width = old.width;
  entry.height = old.height;
  void prevPath;
}

/**
 * 扫一遍工作区，返回素材索引。
 * `prev` 用来复用上次已知的图片尺寸——只复用大小与 mtime 都没变的条目。
 */
export function scanAssetIndex(root: string, prev?: AssetsIndex | null): AssetsIndex {
  const state: WalkState = { entries: [], scanned: 0, skipped: 0, truncated: false };
  const prevMap = new Map<string, AssetEntry>((prev?.entries ?? []).map((e) => [e.path, e]));

  for (const dir of ASSET_SCAN_DIRS) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    walk(abs, dir, 0, state);
    if (state.truncated) break;
  }

  for (const entry of state.entries) reuseSize(entry.path, prevMap, entry);

  return {
    generatedAt: new Date().toISOString(),
    entries: state.entries,
    scanned: state.scanned,
    skipped: state.skipped,
    truncated: state.truncated,
  };
}

/** 读缓存索引；坏了当没有，不报错。 */
export function readAssetIndexFile(root: string): AssetsIndex | null {
  const file = indexFile(root);
  try {
    if (!existsSync(file)) return null;
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as AssetsIndex;
    if (!Array.isArray(obj.entries)) return null;
    return {
      generatedAt: typeof obj.generatedAt === "string" ? obj.generatedAt : new Date(0).toISOString(),
      entries: normalizeEntries(obj.entries),
      scanned: Number(obj.scanned) || 0,
      skipped: Number(obj.skipped) || 0,
      truncated: obj.truncated === true,
    };
  } catch {
    return null;
  }
}

function normalizeEntries(list: unknown[]): AssetEntry[] {
  const out: AssetEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (typeof o.path !== "string" || !o.path.trim()) continue;
    const ext = typeof o.ext === "string" ? o.ext : "";
    const entry: AssetEntry = {
      path: o.path.trim(),
      name: typeof o.name === "string" ? o.name : (o.path.split("/").pop() ?? ""),
      ext,
      bytes: Number(o.bytes) || 0,
      mtime: Number(o.mtime) || 0,
      source: typeof o.source === "string" ? o.source : "",
    };
    if (Number(o.width) > 0 && Number(o.height) > 0) {
      entry.width = Number(o.width);
      entry.height = Number(o.height);
    }
    if (o.problem === "too-large" || o.problem === "unreadable") entry.problem = o.problem;
    out.push(entry);
    if (out.length >= ASSET_MAX_ENTRIES) break;
  }
  return out;
}

/** 写缓存索引：先 tmp 再 rename；失败不影响本次返回。 */
export function writeAssetIndexFile(root: string, index: AssetsIndex): void {
  const file = indexFile(root);
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(index, null, 2) + "\n", "utf8");
    renameSync(tmp, file);
  } catch {
    // 索引只是缓存，写不进去下次重建
  }
}

/** 缩略图生成后回填尺寸，供下次扫描复用（不落盘，随返回值一起给）。 */
export function rememberSize(index: AssetsIndex, path: string, width: number, height: number): void {
  const hit = index.entries.find((e) => e.path === path);
  if (!hit) return;
  if (width > 0 && height > 0) {
    hit.width = width;
    hit.height = height;
  }
}
