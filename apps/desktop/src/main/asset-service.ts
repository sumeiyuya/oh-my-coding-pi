import { statSync } from "node:fs";
import { readFileSync } from "node:fs";
import { nativeImage } from "electron";
import type { AssetDataResult, AssetThumbResult } from "@oh-my-coding-pi/shared";

import { ASSET_MAX_FILE_BYTES, resolveAssetPath } from "./asset-index.ts";

/**
 * 素材解码（M4-01）。这一层才需要 Electron：nativeImage 负责读尺寸与缩放。
 *
 * 三条口径：
 * 1. **缩略图是拷贝不是原图**：长边缩到 maxSide，界面网格不会因为 30 张 8 MB 的图卡住；
 * 2. **失败返回 error 字段**，不抛异常——一张坏图不该让整个面板白屏；
 * 3. **缓存按大小 + mtime 失效**：文件被重新生成后，下次打开就是新图。
 */

export const THUMB_DEFAULT_SIDE = 320;
const THUMB_CACHE_MAX = 160;

interface CachedThumb {
  dataUrl: string | null;
  width?: number;
  height?: number;
  error?: string;
}

const thumbCache = new Map<string, CachedThumb>();

function cacheKey(abs: string, size: number, mtime: number, maxSide: number): string {
  return `${abs}|${size}|${mtime}|${maxSide}`;
}

function touchCache(key: string, value: CachedThumb): void {
  thumbCache.delete(key);
  thumbCache.set(key, value);
  while (thumbCache.size > THUMB_CACHE_MAX) {
    const oldest = thumbCache.keys().next().value;
    if (oldest === undefined) break;
    thumbCache.delete(oldest);
  }
}

/** 测试与「刷新」用：清掉全部缩略图缓存。 */
export function clearAssetCache(): void {
  thumbCache.clear();
}

function svgDataUrl(abs: string): { dataUrl: string; width?: number; height?: number } {
  const text = readFileSync(abs, "utf8");
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(text, "utf8").toString("base64")}`;
  const w = /<svg[^>]*\bwidth=["']?([\d.]+)/i.exec(text);
  const h = /<svg[^>]*\bheight=["']?([\d.]+)/i.exec(text);
  const out: { dataUrl: string; width?: number; height?: number } = { dataUrl };
  if (w && h) {
    const width = Math.round(Number(w[1]));
    const height = Math.round(Number(h[1]));
    if (width > 0 && height > 0) {
      out.width = width;
      out.height = height;
    }
  }
  return out;
}

/** 读一张图的元信息与（可选）解码后的 nativeImage；读不了返回 error。 */
function loadImage(abs: string, rel: string): { img: Electron.NativeImage; width: number; height: number } | { error: string } {
  let size = 0;
  try {
    size = statSync(abs).size;
  } catch {
    return { error: "读不到这个文件" };
  }
  if (size > ASSET_MAX_FILE_BYTES) {
    return { error: `文件 ${Math.round(size / 1024 / 1024)} MB，超过素材上限` };
  }
  let img: Electron.NativeImage;
  try {
    img = nativeImage.createFromPath(abs);
  } catch (err) {
    return { error: (err as Error).message || "解码失败" };
  }
  if (img.isEmpty()) return { error: `读不了这张图：${rel}` };
  const { width, height } = img.getSize();
  if (!width || !height) return { error: "图片尺寸为 0" };
  return { img, width, height };
}

/** 缩略图：长边 ≤ maxSide，PNG 编码，带缓存。 */
export function assetThumb(root: string, relPath: string, maxSide = THUMB_DEFAULT_SIDE): AssetThumbResult {
  const target = resolveAssetPath(root, relPath);
  if (!target) return { path: "", dataUrl: null, error: "路径不在工作区内" };

  let size = 0;
  let mtime = 0;
  try {
    const st = statSync(target.abs);
    size = st.size;
    mtime = Math.round(st.mtimeMs);
  } catch {
    return { path: target.rel, dataUrl: null, error: "读不到这个文件" };
  }

  if (size > ASSET_MAX_FILE_BYTES) {
    return { path: target.rel, dataUrl: null, error: "文件超过素材上限，只能记录路径" };
  }

  const side = Math.min(Math.max(Math.round(maxSide) || THUMB_DEFAULT_SIDE, 48), 1024);
  const key = cacheKey(target.abs, size, mtime, side);
  const hit = thumbCache.get(key);
  if (hit) return { path: target.rel, ...hit };

  if (/\.svg$/i.test(target.rel)) {
    try {
      const svg = svgDataUrl(target.abs);
      const value: CachedThumb = { dataUrl: svg.dataUrl, ...(svg.width ? { width: svg.width } : {}), ...(svg.height ? { height: svg.height } : {}) };
      touchCache(key, value);
      return { path: target.rel, ...value };
    } catch (err) {
      return { path: target.rel, dataUrl: null, error: (err as Error).message };
    }
  }

  const loaded = loadImage(target.abs, target.rel);
  if ("error" in loaded) return { path: target.rel, dataUrl: null, error: loaded.error };

  const scale = side / Math.max(loaded.width, loaded.height);
  const thumb =
    scale < 1
      ? loaded.img.resize({
          width: Math.max(1, Math.round(loaded.width * scale)),
          height: Math.max(1, Math.round(loaded.height * scale)),
          quality: "good",
        })
      : loaded.img;

  try {
    const value: CachedThumb = {
      dataUrl: `data:image/png;base64,${thumb.toPNG().toString("base64")}`,
      width: loaded.width,
      height: loaded.height,
    };
    touchCache(key, value);
    return { path: target.rel, ...value };
  } catch (err) {
    return { path: target.rel, dataUrl: null, error: (err as Error).message };
  }
}

/** 原图 dataUrl（画布插入与预览用）；尺寸一并返回，省一次探测。 */
export function assetData(root: string, relPath: string): AssetDataResult {
  const target = resolveAssetPath(root, relPath);
  if (!target) return { path: "", dataUrl: null, bytes: 0, error: "路径不在工作区内" };

  let bytes = 0;
  try {
    bytes = statSync(target.abs).size;
  } catch {
    return { path: target.rel, dataUrl: null, bytes: 0, error: "读不到这个文件" };
  }
  if (bytes > ASSET_MAX_FILE_BYTES) {
    return { path: target.rel, dataUrl: null, bytes, error: "文件超过素材上限" };
  }

  if (/\.svg$/i.test(target.rel)) {
    try {
      const svg = svgDataUrl(target.abs);
      return {
        path: target.rel,
        dataUrl: svg.dataUrl,
        bytes,
        ...(svg.width ? { width: svg.width } : {}),
        ...(svg.height ? { height: svg.height } : {}),
      };
    } catch (err) {
      return { path: target.rel, dataUrl: null, bytes, error: (err as Error).message };
    }
  }

  const loaded = loadImage(target.abs, target.rel);
  if ("error" in loaded) return { path: target.rel, dataUrl: null, bytes, error: loaded.error };

  try {
    const ext = target.rel.split(".").pop()?.toLowerCase() ?? "png";
    const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png";
    const raw = readFileSync(target.abs);
    return {
      path: target.rel,
      dataUrl: `data:${mime};base64,${raw.toString("base64")}`,
      bytes,
      width: loaded.width,
      height: loaded.height,
    };
  } catch (err) {
    return { path: target.rel, dataUrl: null, bytes, error: (err as Error).message };
  }
}
