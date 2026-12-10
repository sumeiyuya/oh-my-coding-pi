import { unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserWindow } from "electron";
import type { CanvasDoc, CanvasLayer } from "@oh-my-coding-pi/shared";

/**
 * 画布导出（M4-08）。
 *
 * 关键约束：**预览与导出必须是同一份 HTML**，否则「预览好看、导出走形」永远说不清。
 * 所以这里只提供 `canvasHtml()`，渲染层预览与导出都从它出；差别只在外层容器尺寸。
 *
 * PNG 走隐藏窗口的 `capturePage()`，PDF 走 `printToPDF()` + `@page size`（preferCSSPageSize）。
 * 中文用系统字体（Microsoft YaHei），不内嵌字体 —— word 里那套字体子集化不做。
 */

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function alignOf(layer: CanvasLayer): string {
  return layer.align === "center" ? "center" : layer.align === "right" ? "right" : "left";
}

function layerHtml(layer: CanvasLayer, images: Map<string, string>): string {
  const box = [
    "position:absolute",
    `left:${layer.x}px`,
    `top:${layer.y}px`,
    `width:${layer.width}px`,
    `height:${layer.height}px`,
  ].join(";");

  if (layer.kind === "image") {
    const src = layer.path ? images.get(layer.path) : undefined;
    if (!src) {
      // 图丢了也要给个占位，而不是整页空白——导出的人得知道缺了哪张
      return `<div style="${box};display:flex;align-items:center;justify-content:center;border:1px dashed #c0c4cc;color:#9aa0a6;font-size:12px;box-sizing:border-box">缺图：${escapeHtml(layer.path ?? "")}</div>`;
    }
    const opacity = layer.opacity === undefined ? 1 : layer.opacity;
    return `<img src="${src}" alt="" style="${box};object-fit:contain;opacity:${opacity};display:block" />`;
  }

  const text = escapeHtml(layer.text ?? "");
  const style = [
    box,
    "box-sizing:border-box",
    "overflow:hidden",
    `font-size:${layer.fontSize ?? 18}px`,
    `line-height:1.45`,
    `color:${layer.color ?? "#1f2328"}`,
    `text-align:${alignOf(layer)}`,
    "white-space:pre-wrap",
    "word-break:break-word",
  ].join(";");
  return `<div style="${style}">${text}</div>`;
}

/**
 * 生成画布 HTML。`images` 是「工作区相对路径 → dataUrl」。
 * `forExport` 为 true 时去掉选中框与滚动容器，导出器直接吃这一份。
 */
export function canvasHtml(doc: CanvasDoc, images: Map<string, string>, forExport = true): string {
  const layers = doc.layers.map((l) => layerHtml(l, images)).join("\n");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<title>${escapeHtml(doc.title)}</title>
<style>
  @page { size: ${doc.page.width}px ${doc.page.height}px; margin: 0; }
  html, body { margin: 0; padding: 0; background: ${doc.page.background}; }
  body { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif; }
  #page {
    position: relative;
    width: ${doc.page.width}px;
    height: ${doc.page.height}px;
    background: ${doc.page.background};
    overflow: hidden;
  }
  ${forExport ? "" : "#page { outline: 1px solid #d0d7de; }"}
</style></head>
<body><div id="page">${layers}</div></body></html>`;
}

/**
 * 隐藏窗口复用（实测坑）。
 *
 * 在这版 Electron 上，**破坏一个 offscreen 窗口后再建第二个会 ERR_FAILED**：
 * 同一会话先导 PNG 再导 PDF 时，第二次必然失败。
 * 所以只建一次、一直复用，换页只改内容尺寸。
 */
let exportWindow: BrowserWindow | null = null;

/** 同一个窗口复用（见下方注释：反复建 offscreen 窗口会 ERR_FAILED）。 */
function hiddenWindow(width: number, height: number): BrowserWindow {
  /*
   * 先建小窗、再 setContentSize 到目标尺寸——**不能直接按目标尺寸构造**：
   * 实测构造时传 1600 DIP 高会被工作区（1019 DIP）钳住，于是截图少了 581 px，
   * 旧代码再把它拉伸回 1600，图就被竖向拉长。setContentSize 不受这个限制。
   */
  if (!exportWindow || exportWindow.isDestroyed()) {
    exportWindow = new BrowserWindow({
      show: false,
      width: 200,
      height: 200,
      useContentSize: true,
      frame: false,
      webPreferences: { javascript: false, offscreen: true, sandbox: true },
    });
    exportWindow.on("closed", () => {
      exportWindow = null;
    });
  }
  exportWindow.setContentSize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  return exportWindow;
}

/** 测试与退出清理用：主动关掉复用窗口。 */
export function closeExportWindow(): void {
  if (exportWindow && !exportWindow.isDestroyed()) exportWindow.destroy();
  exportWindow = null;
}

/**
 * 把 HTML 落到临时文件再 loadFile。
 *
 * 不用 data: URL：新版 Chromium 对顶层 data: 导航有限制（实测 ERR_FAILED），
 * 而且带数据图的画布很容易超过 data URL 的实用上限。
 */
async function loadHtml(win: BrowserWindow, html: string): Promise<void> {
  const file = join(tmpdir(), `omcp-canvas-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`);
  writeFileSync(file, html, "utf8");
  try {
    await win.loadFile(file);
  } finally {
    try {
      unlinkSync(file);
    } catch {
      // 删不掉只是留个临时文件，不影响导出
    }
  }
  // 给字体一点时间；等不到也继续，宁可慢一点也不要卡死
  await Promise.race([
    win.webContents.executeJavaScript("document.fonts.ready.then(() => true)").catch(() => true),
    new Promise((r) => setTimeout(r, 1500)),
  ]).catch(() => undefined);
}

/** 导出 PNG：像素尺寸 = 画布声明尺寸；若系统缩放导致 capture 尺寸不符，按比例重采样并回报 scaled。 */
export async function canvasToPng(
  doc: CanvasDoc,
  images: Map<string, string>,
): Promise<{ buffer: Buffer; width: number; height: number; scaled: boolean }> {
  const win = hiddenWindow(doc.page.width, doc.page.height);
  try {
    await loadHtml(win, canvasHtml(doc, images));
    // 按声明的矩形截：整窗截图会多出 1 px（窗口边框取整），直接给 rect 则精确
    const shot = await win.webContents.capturePage({
      x: 0,
      y: 0,
      width: doc.page.width,
      height: doc.page.height,
    });
    if (process.env.OMCP_DEBUG_EXPORT === "1") {
      const sz = shot.getSize();
      console.log(`[canvas] page=${doc.page.width}x${doc.page.height} capture=${sz.width}x${sz.height}`);
    }
    let img = shot;
    let scaled = false;
    const size = img.getSize();
    if (size.width !== doc.page.width || size.height !== doc.page.height) {
      // 兜底：缩放因子没按预期生效时宁可重采样，也不要导出错尺寸
      img = img.resize({ width: doc.page.width, height: doc.page.height, quality: "best" });
      scaled = true;
    }
    return { buffer: img.toPNG(), width: doc.page.width, height: doc.page.height, scaled };
  } catch (err) {
    // 一次失败就把窗口丢掉，下次重新建，避免带着坏状态继续用
    closeExportWindow();
    throw err;
  }
}

/** 导出 PDF：一页，尺寸与画布一致（CSS @page + preferCSSPageSize）。 */
export async function canvasToPdf(doc: CanvasDoc, images: Map<string, string>): Promise<Buffer> {
  const win = hiddenWindow(doc.page.width, doc.page.height);
  try {
    await loadHtml(win, canvasHtml(doc, images));
    return await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
  } catch (err) {
    closeExportWindow();
    throw err;
  }
}
