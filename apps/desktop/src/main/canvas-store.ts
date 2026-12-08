import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CanvasDoc, CanvasLayer, CanvasListResult, CanvasLoadResult } from "@oh-my-coding-pi/shared";

/**
 * 画布文档（M4-06）。
 *
 * 一份画布 = `.omcp/canvas/<slug>.json`。结构选「图层数组 + 页面尺寸」，
 * 因为 v1 只做拼版：每层就是一张图或一段文字，位置大小用 px 写死，
 * 页面像素尺寸与导出 PNG 的像素尺寸 1:1 —— 不做缩放换算，就没有几何误差。
 *
 * 校验口径：**坏的图层丢掉，好的留下**。整份报废只会让人两手空空，
 * 而画布本来就是一层层堆出来的。
 */

export const CANVAS_MAX_LAYERS = 200;
export const CANVAS_MIN_SIDE = 200;
export const CANVAS_MAX_SIDE = 8000;
export const CANVAS_TEXT_MAX = 5000;

function canvasRoot(root: string): string {
  return join(root, ".omcp", "canvas");
}

export function canvasPath(root: string, slug: string): string {
  return join(canvasRoot(root), `${slug}.json`);
}

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(n, lo), hi);
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value);
}

function normalizeLayer(raw: unknown, index: number): CanvasLayer | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const kind = o.kind === "image" || o.kind === "text" ? o.kind : null;
  if (!kind) return null;

  const id = typeof o.id === "string" && o.id.trim() ? o.id.trim().slice(0, 64) : `layer-${index + 1}`;
  const width = clamp(num(o.width, kind === "image" ? 320 : 240), 1, CANVAS_MAX_SIDE);
  const height = clamp(num(o.height, kind === "image" ? 240 : 60), 1, CANVAS_MAX_SIDE);
  const layer: CanvasLayer = {
    id,
    kind,
    x: clamp(num(o.x, 24), -CANVAS_MAX_SIDE, CANVAS_MAX_SIDE),
    y: clamp(num(o.y, 24), -CANVAS_MAX_SIDE, CANVAS_MAX_SIDE),
    width,
    height,
  };

  if (kind === "image") {
    if (typeof o.path !== "string" || !o.path.trim()) return null;
    layer.path = o.path.trim().replace(/\\/g, "/").slice(0, 400);
    const opacity = num(o.opacity, 1);
    if (opacity < 1) layer.opacity = clamp(opacity, 0, 1);
  } else {
    if (typeof o.text !== "string") return null;
    layer.text = o.text.slice(0, CANVAS_TEXT_MAX);
    layer.fontSize = clamp(num(o.fontSize, 18), 6, 200);
    layer.color = isHexColor(o.color) ? o.color : "#1f2328";
    layer.align = o.align === "center" || o.align === "right" ? o.align : "left";
  }

  return layer;
}

/** 把任意输入校正成一份合法画布；页面尺寸与图层都夹在安全范围内。 */
export function normalizeCanvasDoc(raw: unknown, slugFallback: string): CanvasDoc {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pageRaw = (o.page && typeof o.page === "object" ? o.page : {}) as Record<string, unknown>;
  const slug = typeof o.slug === "string" && o.slug.trim() ? o.slug.trim().slice(0, 60) : slugFallback;

  const list = Array.isArray(o.layers) ? o.layers : [];
  const layers: CanvasLayer[] = [];
  for (const [i, item] of list.entries()) {
    if (layers.length >= CANVAS_MAX_LAYERS) break;
    const layer = normalizeLayer(item, i);
    if (layer) layers.push(layer);
  }

  return {
    version: 1,
    slug,
    title: typeof o.title === "string" && o.title.trim() ? o.title.trim().slice(0, 200) : slug,
    page: {
      width: Math.round(clamp(num(pageRaw.width, 1200), CANVAS_MIN_SIDE, CANVAS_MAX_SIDE)),
      height: Math.round(clamp(num(pageRaw.height, 1600), CANVAS_MIN_SIDE, CANVAS_MAX_SIDE)),
      background: isHexColor(pageRaw.background) ? pageRaw.background : "#ffffff",
    },
    layers,
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : new Date().toISOString(),
  };
}

export function loadCanvas(root: string, slug: string): CanvasLoadResult {
  const file = canvasPath(root, slug);
  try {
    if (!existsSync(file)) return { doc: null, error: `没有这份画布：${slug}` };
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    return { doc: normalizeCanvasDoc(raw, slug) };
  } catch (err) {
    return { doc: null, error: (err as Error).message };
  }
}

export function saveCanvas(root: string, doc: CanvasDoc): { ok: boolean; error?: string } {
  const clean = normalizeCanvasDoc(doc, "canvas");
  const file = canvasPath(root, clean.slug);
  try {
    mkdirSync(canvasRoot(root), { recursive: true });
    if (existsSync(file)) {
      try {
        copyFileSync(file, `${file}.bak`);
      } catch {
        // 备份失败不阻塞主写
      }
    }
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify({ ...clean, updatedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
    renameSync(tmp, file);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export function listCanvas(root: string): CanvasListResult {
  const base = canvasRoot(root);
  if (!existsSync(base)) return { canvases: [] };
  let names: string[] = [];
  try {
    names = readdirSync(base).filter((n) => n.endsWith(".json"));
  } catch (err) {
    return { canvases: [], error: (err as Error).message };
  }

  const canvases = [];
  for (const name of names) {
    const slug = name.slice(0, -5);
    const res = loadCanvas(root, slug);
    if (!res.doc) continue;
    canvases.push({
      slug: res.doc.slug,
      title: res.doc.title,
      layers: res.doc.layers.length,
      page: { width: res.doc.page.width, height: res.doc.page.height },
      updatedAt: res.doc.updatedAt,
    });
  }
  canvases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { canvases };
}
