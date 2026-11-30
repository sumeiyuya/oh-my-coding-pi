/**
 * 工具卡 / 工具组共用的读图逻辑（M1-02）。
 *
 * 抽出来是因为真实会话里工具调用几乎总被 `ToolGroup` 包住，
 * 单张 `ToolCard` 反而是少数情况 —— 两处必须用同一套缓存与失败口径。
 */

const cache = new Map<string, string>();

function encodeSvg(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}

/**
 * 读一张图，返回可直接给 `<img>` 的 URL。
 *
 * - 成功进缓存：同一张图出现在多个工具调用里只读一次；
 * - 失败**不缓存**：图可能后产出，下次展开还有机会；
 * - SVG 在读文件层是文本，这里构造成 dataUrl（img 上下文不执行脚本）。
 */
export async function loadFigure(path: string): Promise<string | null> {
  const hit = cache.get(path);
  if (hit) return hit;
  try {
    const res = await window.api.readFile(path);
    let url: string | null = null;
    if (res.kind === "image" && res.dataUrl) url = res.dataUrl;
    else if (res.kind === "text" && /\.svg$/i.test(path)) url = encodeSvg(res.text ?? "");
    if (url) cache.set(path, url);
    return url;
  } catch {
    return null;
  }
}

/** 测试用：清缓存，避免跨用例串味。 */
export function clearFigureCache(): void {
  cache.clear();
}

export interface FigureState {
  path: string;
  name: string;
  url: string | null;
}
