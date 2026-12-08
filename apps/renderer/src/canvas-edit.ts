import type { CanvasDoc, CanvasLayer } from "@oh-my-coding-pi/shared";

/**
 * 画布的编辑操作（M4-07）。
 *
 * 全部写成「旧文档进、新文档出」的纯函数：
 * 撤销栈就是文档数组，测试也不用碰 DOM。组件只负责把鼠标事件翻译成这些调用。
 */

export const CANVAS_UNDO_STEPS = 30;

/** 粘贴/新建图层的默认尺寸：不改原图比例，先给一个能看见的框。 */
export const DEFAULT_IMAGE_BOX = { width: 360, height: 270 };
export const DEFAULT_TEXT_BOX = { width: 480, height: 80 };

function nextId(doc: CanvasDoc, prefix: string): string {
  let n = 1;
  const used = new Set(doc.layers.map((l) => l.id));
  while (used.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

/** 新图层落在页面可见区域，一层层错开 24 px，避免叠成一坨。 */
function stackOffset(doc: CanvasDoc): { x: number; y: number } {
  const step = 24;
  const count = doc.layers.length % 8;
  return {
    x: Math.round(doc.page.width * 0.08) + count * step,
    y: Math.round(doc.page.height * 0.08) + count * step,
  };
}

export function addImageLayer(
  doc: CanvasDoc,
  path: string,
  natural?: { width: number; height: number },
): { doc: CanvasDoc; layer: CanvasLayer } {
  const at = stackOffset(doc);
  const ratio =
    natural && natural.width > 0 && natural.height > 0 ? natural.height / natural.width : DEFAULT_IMAGE_BOX.height / DEFAULT_IMAGE_BOX.width;
  const width = Math.min(DEFAULT_IMAGE_BOX.width, doc.page.width - at.x - 16);
  const height = Math.round(Math.max(40, width * ratio));
  const layer: CanvasLayer = {
    id: nextId(doc, "img"),
    kind: "image",
    path,
    x: at.x,
    y: at.y,
    width,
    height,
  };
  return { doc: { ...doc, layers: [...doc.layers, layer] }, layer };
}

export function addTextLayer(doc: CanvasDoc, text = "双击编辑文字"): { doc: CanvasDoc; layer: CanvasLayer } {
  const at = stackOffset(doc);
  const width = Math.min(DEFAULT_TEXT_BOX.width, doc.page.width - at.x - 16);
  const layer: CanvasLayer = {
    id: nextId(doc, "txt"),
    kind: "text",
    text,
    x: at.x,
    y: at.y,
    width,
    height: DEFAULT_TEXT_BOX.height,
    fontSize: 20,
    color: "#1f2328",
    align: "left",
  };
  return { doc: { ...doc, layers: [...doc.layers, layer] }, layer };
}

function mapLayer(doc: CanvasDoc, id: string, fn: (layer: CanvasLayer) => CanvasLayer): CanvasDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx < 0) return doc;
  const layers = doc.layers.slice();
  layers[idx] = fn(layers[idx]!);
  return { ...doc, layers };
}

/** 移动：夹在页面边界附近，防止拖到看不见的地方再也点不到。 */
export function moveLayer(doc: CanvasDoc, id: string, x: number, y: number): CanvasDoc {
  const margin = 40;
  return mapLayer(doc, id, (layer) => ({
    ...layer,
    x: Math.round(Math.min(Math.max(x, -layer.width + margin), doc.page.width - margin)),
    y: Math.round(Math.min(Math.max(y, -layer.height + margin), doc.page.height - margin)),
  }));
}

/** 缩放：最小 24 px，不设上限（超过页面也能拖回来）。 */
export function resizeLayer(doc: CanvasDoc, id: string, width: number, height: number): CanvasDoc {
  return mapLayer(doc, id, (layer) => ({
    ...layer,
    width: Math.max(24, Math.round(width)),
    height: Math.max(24, Math.round(height)),
  }));
}

export function updateLayer(doc: CanvasDoc, id: string, patch: Partial<CanvasLayer>): CanvasDoc {
  return mapLayer(doc, id, (layer) => ({ ...layer, ...patch, id: layer.id, kind: layer.kind }));
}

export function removeLayer(doc: CanvasDoc, id: string): CanvasDoc {
  return { ...doc, layers: doc.layers.filter((l) => l.id !== id) };
}

/** 上移一层 = 在数组里往后挪一位（数组尾 = 最上层）。 */
export function raiseLayer(doc: CanvasDoc, id: string): CanvasDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx < 0 || idx === doc.layers.length - 1) return doc;
  const layers = doc.layers.slice();
  const [layer] = layers.splice(idx, 1);
  layers.splice(idx + 1, 0, layer!);
  return { ...doc, layers };
}

export function lowerLayer(doc: CanvasDoc, id: string): CanvasDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx <= 0) return doc;
  const layers = doc.layers.slice();
  const [layer] = layers.splice(idx, 1);
  layers.splice(idx - 1, 0, layer!);
  return { ...doc, layers };
}

export function toFront(doc: CanvasDoc, id: string): CanvasDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx < 0 || idx === doc.layers.length - 1) return doc;
  const layers = doc.layers.slice();
  const [layer] = layers.splice(idx, 1);
  layers.push(layer!);
  return { ...doc, layers };
}

export function toBack(doc: CanvasDoc, id: string): CanvasDoc {
  const idx = doc.layers.findIndex((l) => l.id === id);
  if (idx <= 0) return doc;
  const layers = doc.layers.slice();
  const [layer] = layers.splice(idx, 1);
  layers.unshift(layer!);
  return { ...doc, layers };
}

/** 空画布：页面尺寸默认 A4 竖版 @144 dpi（1200×1697 取整到 1600 方便记）。 */
export function blankCanvas(slug: string, title: string): CanvasDoc {
  return {
    version: 1,
    slug,
    title,
    page: { width: 1200, height: 1600, background: "#ffffff" },
    layers: [],
    updatedAt: new Date().toISOString(),
  };
}

/** 预览缩放：容器宽度 / 页面宽度，夹在 0.1–1 之间；`fit=false` 时按 1:1 显示。 */
export function fitScale(pageWidth: number, containerWidth: number, fit: boolean): number {
  if (!fit || containerWidth <= 0) return 1;
  return Math.min(1, Math.max(0.1, (containerWidth - 24) / pageWidth));
}

/** 撤销栈：压入新状态，超出步数丢最旧的。 */
export function pushHistory(history: CanvasDoc[], doc: CanvasDoc): CanvasDoc[] {
  const next = [...history, doc];
  return next.length > CANVAS_UNDO_STEPS ? next.slice(next.length - CANVAS_UNDO_STEPS) : next;
}
