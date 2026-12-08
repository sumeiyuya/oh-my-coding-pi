import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { Draft, DraftVariant, DraftListResult, DraftSaveResult, DraftAdoptResult } from "@oh-my-coding-pi/shared";

/**
 * 草稿与变体（M4-03 / M4-05）。
 *
 * 每份草稿一个目录：`.omcp/drafts/<slug>/`，每个变体一个文件 `v<n>.md`，
 * 旁边一份 `meta.json` 记标题、来源与「哪一版被采用过」。
 *
 * 为什么不进数据库：这些是要被 git 看见、能直接打开、能手工删的东西。
 *
 * 三条纪律沿用 task-store：
 * 1. 原子写（tmp → rename）；
 * 2. meta.json 写前留 `.bak`，坏了从备份恢复；
 * 3. 单 slug 最多 20 个变体，超出拒绝而不是悄悄覆盖。
 */

export const DRAFT_MAX_VARIANTS = 20;
export const DRAFT_MAX_TEXT_BYTES = 512 * 1024;

export interface DraftMeta {
  version: 1;
  slug: string;
  title: string;
  updatedAt: string;
  variants: DraftVariant[];
}

/** slug 只保留字母数字、CJK、`-` 与 `_`；其余折成 `-`。空结果回落到 draft。 */
export function slugify(input: string): string {
  const raw = String(input ?? "").trim();
  const cleaned = raw
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const clipped = cleaned.slice(0, 60);
  return clipped || "draft";
}

function draftRoot(root: string): string {
  return join(root, ".omcp", "drafts");
}

function draftDir(root: string, slug: string): string {
  return join(draftRoot(root), slug);
}

function metaPath(root: string, slug: string): string {
  return join(draftDir(root, slug), "meta.json");
}

/** 变体文件名写死成 v<n>.md，读回时按文件名排序，不依赖 meta 的顺序。 */
function variantFile(version: number): string {
  return `v${version}.md`;
}

function emptyMeta(slug: string, title: string): DraftMeta {
  return { version: 1, slug, title, updatedAt: new Date().toISOString(), variants: [] };
}

function atomicWrite(file: string, text: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, "utf8");
  renameSync(tmp, file);
}

function readJson<T>(file: string): T | null {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function normalizeMeta(raw: unknown, slug: string): DraftMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const meta = emptyMeta(slug, typeof o.title === "string" && o.title.trim() ? o.title.trim().slice(0, 200) : slug);
  if (typeof o.updatedAt === "string") meta.updatedAt = o.updatedAt;
  const list = Array.isArray(o.variants) ? o.variants : [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const v = item as Record<string, unknown>;
    const version = Number(v.version);
    if (!Number.isInteger(version) || version < 1) continue;
    const variant: DraftVariant = {
      version,
      title: typeof v.title === "string" ? v.title.slice(0, 200) : meta.title,
      file: variantFile(version),
      bytes: Number(v.bytes) || 0,
      mtime: typeof v.mtime === "string" ? v.mtime : meta.updatedAt,
    };
    if (typeof v.source === "string" && v.source.trim()) variant.source = v.source.trim().slice(0, 120);
    if (v.adopted === true) variant.adopted = true;
    meta.variants.push(variant);
  }
  meta.variants.sort((a, b) => a.version - b.version);
  return meta;
}

/** 目录里实际存在的 v*.md；目录不在或读不了时给空表。 */
function variantFiles(root: string, slug: string): string[] {
  try {
    return readdirSync(draftDir(root, slug)).filter((n) => /^v\d+\.md$/.test(n));
  } catch {
    return [];
  }
}

/**
 * 用磁盘上的变体文件校正 meta。
 *
 * meta 丢了一半（或整份是空壳）时，文件才是真相——补登记缺的版本，不删已有的登记
 * （登记过的版本即便文件被手工删掉，也留一条痕迹让人知道曾经有过）。
 */
function reconcileWithFiles(root: string, meta: DraftMeta): DraftMeta {
  const known = new Set(meta.variants.map((v) => v.version));
  let added = false;
  for (const name of variantFiles(root, meta.slug)) {
    const version = Number(name.slice(1, -3));
    if (!Number.isInteger(version) || version < 1 || known.has(version)) continue;
    let bytes = 0;
    let mtime = meta.updatedAt;
    try {
      const st = statSync(join(draftDir(root, meta.slug), name));
      bytes = st.size;
      mtime = new Date(Math.round(st.mtimeMs)).toISOString();
    } catch {
      // 只剩文件名也能列出
    }
    meta.variants.push({ version, title: meta.title, file: name, bytes, mtime });
    known.add(version);
    added = true;
  }
  if (added) meta.variants.sort((a, b) => a.version - b.version);
  return meta;
}

/** 读 meta；主文件坏了从 .bak 恢复；文件系统里存在但 meta 丢了时，按 v*.md 重建。 */
export function loadDraftMeta(root: string, slug: string): DraftMeta | null {
  const file = metaPath(root, slug);
  const main = normalizeMeta(readJson(file), slug);
  if (main) return reconcileWithFiles(root, main);

  const backup = normalizeMeta(readJson(`${file}.bak`), slug);
  if (backup) {
    const fixed = reconcileWithFiles(root, backup);
    try {
      atomicWrite(file, JSON.stringify(fixed, null, 2) + "\n");
    } catch {
      // 写不回去也不影响这次读取
    }
    return fixed;
  }

  // 兜底：目录在、变体文件在，只是 meta 没了 —— 按文件重建，不丢内容
  const names = variantFiles(root, slug);
  if (names.length === 0) return null;
  const meta = emptyMeta(slug, slug);
  for (const name of names) {
    const version = Number(name.slice(1, -3));
    let bytes = 0;
    let mtime = meta.updatedAt;
    try {
      const st = statSync(join(draftDir(root, slug), name));
      bytes = st.size;
      mtime = new Date(Math.round(st.mtimeMs)).toISOString();
    } catch {
      // 只剩文件名也能列出
    }
    meta.variants.push({ version, title: slug, file: name, bytes, mtime });
  }
  meta.variants.sort((a, b) => a.version - b.version);
  return meta;
}

export function listDrafts(root: string): DraftListResult {
  const base = draftRoot(root);
  if (!existsSync(base)) return { drafts: [] };
  let names: string[] = [];
  try {
    names = readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch (err) {
    return { drafts: [], error: (err as Error).message };
  }
  const drafts: Draft[] = [];
  for (const slug of names) {
    const meta = loadDraftMeta(root, slug);
    if (!meta) continue;
    drafts.push({ slug: meta.slug, title: meta.title, variants: meta.variants, updatedAt: meta.updatedAt });
  }
  drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { drafts };
}

/**
 * 存一版草稿。
 * slug 缺省时从标题推；已有 slug 就接着往下编号，**绝不覆盖**旧版本。
 */
export function saveDraft(
  root: string,
  input: { slug?: string; title?: string; text: string; source?: string },
): DraftSaveResult {
  const text = typeof input.text === "string" ? input.text : "";
  if (!text.trim()) return { ok: false, error: "草稿内容为空" };
  if (Buffer.byteLength(text, "utf8") > DRAFT_MAX_TEXT_BYTES) {
    return { ok: false, error: "草稿超过 512 KB，请拆成多份" };
  }

  const slug = slugify(input.slug?.trim() || input.title?.trim() || "draft");
  const meta = loadDraftMeta(root, slug) ?? emptyMeta(slug, (input.title ?? slug).trim().slice(0, 200));
  if (meta.variants.length >= DRAFT_MAX_VARIANTS) {
    return { ok: false, error: `「${slug}」已有 ${DRAFT_MAX_VARIANTS} 个变体，先采用或清理再存` };
  }

  const version = meta.variants.reduce((max, v) => Math.max(max, v.version), 0) + 1;
  const dir = draftDir(root, slug);
  const file = join(dir, variantFile(version));
  try {
    mkdirSync(dir, { recursive: true });
    atomicWrite(file, text);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  const st = statSync(file);
  const variant: DraftVariant = {
    version,
    title: (input.title ?? meta.title).trim().slice(0, 200) || slug,
    file: variantFile(version),
    bytes: st.size,
    mtime: new Date(Math.round(st.mtimeMs)).toISOString(),
  };
  if (input.source && input.source.trim()) variant.source = input.source.trim().slice(0, 120);

  meta.variants.push(variant);
  meta.updatedAt = new Date().toISOString();
  if (input.title && input.title.trim()) meta.title = input.title.trim().slice(0, 200);

  const metaFile = metaPath(root, slug);
  try {
    if (existsSync(metaFile)) copyFileSync(metaFile, `${metaFile}.bak`);
    atomicWrite(metaFile, JSON.stringify(meta, null, 2) + "\n");
  } catch (err) {
    // 正文已经写进去了；meta 失败只影响列表，不让这一版算失败
    return { ok: true, slug, version, error: `元信息写入失败：${(err as Error).message}` };
  }

  return { ok: true, slug, version };
}

/** 读一版正文（并列 diff 用）。 */
export function readDraft(
  root: string,
  slug: string,
  version: number,
): { slug: string; version: number; text: string; error?: string } {
  const safeSlug = slugify(slug);
  if (!Number.isInteger(version) || version < 1) {
    return { slug: safeSlug, version, text: "", error: "版本号不合法" };
  }
  const dir = draftDir(root, safeSlug);
  const candidates = [join(dir, variantFile(version)), join(dir, `v${version}.markdown`)];
  for (const file of candidates) {
    try {
      if (!existsSync(file)) continue;
      return { slug: safeSlug, version, text: readFileSync(file, "utf8") };
    } catch (err) {
      return { slug: safeSlug, version, text: "", error: (err as Error).message };
    }
  }
  return { slug: safeSlug, version, text: "", error: `找不到 v${version}.md` };
}

/**
 * 采用一版草稿：复制到 `results/drafts/<slug>.md`。
 *
 * 目标已存在时先改名成 `.bak`（`<name>.md.bak`），再写新的——
 * 不删任何人的旧稿，也不静默覆盖。
 */
export function adoptDraft(root: string, input: { slug: string; version: number }): DraftAdoptResult {
  const slug = slugify(input.slug);
  const read = readDraft(root, slug, input.version);
  if (read.error) return { ok: false, error: read.error };

  const dir = join(root, "results", "drafts");
  const target = join(dir, `${slug}.md`);
  let backup: string | undefined;
  try {
    mkdirSync(dir, { recursive: true });
    if (existsSync(target)) {
      backup = `${target}.bak`;
      copyFileSync(target, backup);
    }
    atomicWrite(target, read.text);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  // 标记「已采用」，列表里能看出哪一版上过盘
  const meta = loadDraftMeta(root, slug);
  if (meta) {
    for (const v of meta.variants) v.adopted = v.version === input.version;
    meta.updatedAt = new Date().toISOString();
    const metaFile = metaPath(root, slug);
    try {
      if (existsSync(metaFile)) copyFileSync(metaFile, `${metaFile}.bak`);
      atomicWrite(metaFile, JSON.stringify(meta, null, 2) + "\n");
    } catch {
      // 采用本身已成功，标记失败不影响结论
    }
  }

  return { ok: true, path: `results/drafts/${basename(target)}`, ...(backup ? { backup: `results/drafts/${basename(backup)}` } : {}) };
}
