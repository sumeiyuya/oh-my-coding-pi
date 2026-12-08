import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasDoc, CanvasLayer, CanvasListResult, CanvasSummary } from "@oh-my-coding-pi/shared";

import {
  addImageLayer,
  addTextLayer,
  blankCanvas,
  fitScale,
  lowerLayer,
  moveLayer,
  pushHistory,
  raiseLayer,
  removeLayer,
  resizeLayer,
  toBack,
  toFront,
  updateLayer,
} from "./canvas-edit";
import { loadFigure } from "./figure-load";

/**
 * 画布面板（M4-07）。
 *
 * 一页拼版：拖图片和文字块，调位置、大小、层级，导出 PNG / PDF。
 * 预览用的 DOM 结构与导出用的 HTML 是同一套几何（绝对定位 + px），所以「看到的」就是「导出的」。
 *
 * 三条交互纪律：
 * 1. 拖拽走 pointer 事件，位置换算除以显示缩放，页面坐标始终是 px；
 * 2. 每次改动先进撤销栈（最多 30 步），再写文档；
 * 3. 改动后 900 ms 自动存 `.omcp/canvas/<slug>.json`，也可以手动保存。
 */

const AUTOSAVE_MS = 900;

function signature(doc: CanvasDoc): string {
  return JSON.stringify({ ...doc, updatedAt: "" });
}

function sameDoc(a: CanvasDoc | null, b: CanvasDoc | null): boolean {
  if (!a || !b) return a === b;
  return signature(a) === signature(b);
}

export default function CanvasPane({
  active,
  insertPath,
  onNotice,
}: {
  active: boolean;
  /** 素材面板点「插入画布」时带上路径与自增序号 */
  insertPath?: { path: string; nonce: number } | null;
  onNotice?: (text: string) => void;
}) {
  const [list, setList] = useState<CanvasSummary[]>([]);
  const [doc, setDoc] = useState<CanvasDoc | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<CanvasDoc[]>([]);
  const [future, setFuture] = useState<CanvasDoc[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [fit, setFit] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const savedRef = useRef<string>("");
  const dragRef = useRef<{
    id: string;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    baseW: number;
    baseH: number;
    snapshot: CanvasDoc;
  } | null>(null);

  const flash = useCallback(
    (text: string) => {
      setNote(text);
      onNotice?.(text);
      setTimeout(() => setNote((cur) => (cur === text ? "" : cur)), 2600);
    },
    [onNotice],
  );

  /* ---------------- 载入 ---------------- */

  const loadList = useCallback(async () => {
    const res = (await window.api.listCanvas()) as CanvasListResult;
    setList(res.canvases);
    if (res.error) setError(res.error);
    return res.canvases;
  }, []);

  const openCanvas = useCallback(async (slug: string) => {
    setError("");
    const res = (await window.api.loadCanvas(slug)) as { doc: CanvasDoc | null; error?: string };
    if (!res.doc) {
      setError(res.error ?? "读不出这份画布");
      return;
    }
    setDoc(res.doc);
    setSelectedId(null);
    setHistory([]);
    setFuture([]);
    savedRef.current = signature(res.doc);
    setDirty(false);
  }, []);

  useEffect(() => {
    if (!active) return;
    void (async () => {
      const canvases = await loadList();
      if (canvases.length > 0) void openCanvas(canvases[0]!.slug);
    })();
  }, [active, loadList, openCanvas]);

  /* ---------------- 图片解码 ---------------- */

  useEffect(() => {
    if (!doc) return;
    const paths = [...new Set(doc.layers.filter((l) => l.kind === "image" && l.path).map((l) => l.path!))];
    const missing = paths.filter((p) => !(p in images));
    if (missing.length === 0) return;
    let cancelled = false;
    void (async () => {
      const found: Record<string, string> = {};
      for (const path of missing) {
        const res = (await window.api.assetData(path)) as {
          dataUrl: string | null;
          width?: number;
          height?: number;
        };
        if (!cancelled && res.dataUrl) found[path] = res.dataUrl;
      }
      if (!cancelled && Object.keys(found).length > 0) setImages((cur) => ({ ...cur, ...found }));
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, images]);

  /* ---------------- 改文档：统一入口（进撤销栈） ---------------- */

  const apply = useCallback(
    (next: CanvasDoc | null, opts?: { history?: boolean }) => {
      setDoc((cur) => {
        if (!cur || !next) return next;
        if (sameDoc(cur, next)) return cur;
        if (opts?.history !== false) {
          setHistory((h) => pushHistory(h, cur));
          setFuture([]);
        }
        setDirty(signature(next) !== savedRef.current);
        return next;
      });
    },
    [],
  );

  /* ---------------- 自动保存 ---------------- */

  useEffect(() => {
    if (!doc || !dirty) return;
    const timer = setTimeout(() => {
      void (async () => {
        const res = (await window.api.saveCanvas(doc)) as { ok: boolean; error?: string };
        if (res.ok) {
          savedRef.current = signature(doc);
          setDirty(false);
          void loadList();
        } else {
          setError(res.error ?? "保存失败");
        }
      })();
    }, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [doc, dirty, loadList]);

  /* ---------------- 新建 / 插入图片 ---------------- */

  const createCanvas = useCallback(async () => {
    const stamp = new Date();
    const slug = `canvas-${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, "0")}${String(stamp.getDate()).padStart(2, "0")}-${String(stamp.getHours()).padStart(2, "0")}${String(stamp.getMinutes()).padStart(2, "0")}${String(stamp.getSeconds()).padStart(2, "0")}`;
    const fresh = blankCanvas(slug, `画布 ${slug.slice(-6)}`);
    const res = (await window.api.saveCanvas(fresh)) as { ok: boolean; error?: string };
    if (!res.ok) {
      setError(res.error ?? "新建失败");
      return;
    }
    await loadList();
    await openCanvas(slug);
    flash("已新建画布");
  }, [loadList, openCanvas, flash]);

  useEffect(() => {
    if (!active || !insertPath?.path) return;
    void (async () => {
      if (!doc) {
        await createCanvas();
        return;
      }
      const meta = (await window.api.assetData(insertPath.path)) as {
        width?: number;
        height?: number;
      };
      const added = addImageLayer(doc, insertPath.path, {
        width: meta.width ?? 0,
        height: meta.height ?? 0,
      });
      apply(added.doc);
      setSelectedId(added.layer.id);
      flash(`已插入 ${insertPath.path.split("/").pop()}`);
    })();
    // 只在 nonce 变化时触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertPath?.nonce]);

  /* ---------------- 尺寸 ---------------- */

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setWidth(Math.round(entry.contentRect.width));
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [active, doc]);

  const scale = useMemo(() => (doc ? (fit ? fitScale(doc.page.width, width, true) : zoom) : 1), [doc, fit, width, zoom]);

  /* ---------------- 拖动 / 缩放 ---------------- */

  const onLayerPointerDown = useCallback(
    (e: React.PointerEvent, layer: CanvasLayer, mode: "move" | "resize") => {
      if (!doc) return;
      e.preventDefault();
      e.stopPropagation();
      setSelectedId(layer.id);
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      dragRef.current = {
        id: layer.id,
        mode,
        startX: e.clientX,
        startY: e.clientY,
        baseX: layer.x,
        baseY: layer.y,
        baseW: layer.width,
        baseH: layer.height,
        snapshot: doc,
      };
    },
    [doc],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || !doc) return;
      const dx = (e.clientX - drag.startX) / scale;
      const dy = (e.clientY - drag.startY) / scale;
      if (drag.mode === "move") {
        setDoc((cur) => (cur ? moveLayer(cur, drag.id, drag.baseX + dx, drag.baseY + dy) : cur));
      } else {
        setDoc((cur) => (cur ? resizeLayer(cur, drag.id, drag.baseW + dx, drag.baseH + dy) : cur));
      }
    },
    [doc, scale],
  );

  const endDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    // 整段拖动算一步撤销：起点快照进栈，终点保留
    setDoc((cur) => {
      if (!cur || sameDoc(cur, drag.snapshot)) return cur;
      setHistory((h) => pushHistory(h, drag.snapshot));
      setFuture([]);
      setDirty(signature(cur) !== savedRef.current);
      return cur;
    });
  }, []);

  /* ---------------- 键盘 ---------------- */

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (!doc) return;
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          setFuture((f) => {
            if (f.length === 0) return f;
            const last = f[f.length - 1]!;
            setHistory((h) => pushHistory(h, doc));
            setDoc(last);
            setDirty(signature(last) !== savedRef.current);
            return f.slice(0, -1);
          });
        } else {
          setHistory((h) => {
            if (h.length === 0) return h;
            const prev = h[h.length - 1]!;
            setFuture((f) => [...f, doc]);
            setDoc(prev);
            setDirty(signature(prev) !== savedRef.current);
            return h.slice(0, -1);
          });
        }
        return;
      }

      if (!selectedId) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        apply(removeLayer(doc, selectedId));
        setSelectedId(null);
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const nudge = (dx: number, dy: number) => {
        const layer = doc.layers.find((l) => l.id === selectedId);
        if (!layer) return;
        e.preventDefault();
        apply(moveLayer(doc, selectedId, layer.x + dx, layer.y + dy));
      };
      if (e.key === "ArrowLeft") nudge(-step, 0);
      if (e.key === "ArrowRight") nudge(step, 0);
      if (e.key === "ArrowUp") nudge(0, -step);
      if (e.key === "ArrowDown") nudge(0, step);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, doc, selectedId, apply]);

  /* ---------------- 导出 ---------------- */

  const exportAs = useCallback(
    async (kind: "png" | "pdf") => {
      if (!doc) return;
      setBusy(true);
      setError("");
      try {
        const res = (kind === "png"
          ? await window.api.exportCanvasPng(doc)
          : await window.api.exportCanvasPdf(doc)) as {
          path: string | null;
          error?: string;
          width?: number;
          height?: number;
          scaled?: boolean;
        };
        if (res.error) setError(res.error);
        else if (res.path) {
          const size = kind === "png" && res.width ? `（${res.width}×${res.height}${res.scaled ? "，已按比例重采样" : ""}）` : "";
          flash(`已导出 ${kind.toUpperCase()}${size}`);
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [doc, flash],
  );

  const selected = doc?.layers.find((l) => l.id === selectedId) ?? null;

  if (!active) return <div className="canvas" />;

  if (!doc) {
    return (
      <div className="canvas">
        <div className="canvas-head">
          <span>画布</span>
          <span className="canvas-spacer" />
          <button type="button" className="canvas-btn" onClick={() => void createCanvas()}>
            新建画布
          </button>
        </div>
        {error && <div className="dock-error">{error}</div>}
        {list.length > 0 && (
          <ul className="canvas-list">
            {list.map((c) => (
              <li key={c.slug}>
                <button type="button" className="canvas-row" onClick={() => void openCanvas(c.slug)}>
                  <span className="canvas-row-name">{c.title}</span>
                  <span className="canvas-meta">
                    {c.page.width}×{c.page.height} · {c.layers} 层
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.length === 0 && (
          <div className="dock-empty">
            <b>还没有画布</b>
            <p>拼版画布：拖图片与文字块，导出 PNG / PDF。先点上方「新建画布」。</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="canvas" onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
      <div className="canvas-head">
        <select
          className="canvas-select"
          value={doc.slug}
          onChange={(e) => void openCanvas(e.target.value)}
          title="切换画布"
        >
          {list.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.title}
            </option>
          ))}
          {!list.some((c) => c.slug === doc.slug) && <option value={doc.slug}>{doc.title}</option>}
        </select>
        <button type="button" className="canvas-btn" onClick={() => void createCanvas()}>
          新建
        </button>
        <span className="canvas-spacer" />
        <button type="button" className="canvas-btn" onClick={() => setFit((v) => !v)} title="适应宽度 / 100%">
          {fit ? `${Math.round(scale * 100)}%` : "1:1"}
        </button>
        <button type="button" className="canvas-btn" onClick={() => void exportAs("png")} disabled={busy}>
          PNG
        </button>
        <button type="button" className="canvas-btn" onClick={() => void exportAs("pdf")} disabled={busy}>
          PDF
        </button>
      </div>

      <div className="canvas-tools">
        <button
          type="button"
          className="canvas-btn"
          onClick={() => {
            const added = addTextLayer(doc);
            apply(added.doc);
            setSelectedId(added.layer.id);
          }}
        >
          + 文字
        </button>
        <button
          type="button"
          className="canvas-btn"
          disabled={!selected}
          onClick={() => selected && apply(raiseLayer(doc, selected.id))}
          title="上移一层"
        >
          ↑层
        </button>
        <button
          type="button"
          className="canvas-btn"
          disabled={!selected}
          onClick={() => selected && apply(lowerLayer(doc, selected.id))}
          title="下移一层"
        >
          ↓层
        </button>
        <button type="button" className="canvas-btn" disabled={!selected} onClick={() => selected && apply(toFront(doc, selected.id))}>
          置顶
        </button>
        <button type="button" className="canvas-btn" disabled={!selected} onClick={() => selected && apply(toBack(doc, selected.id))}>
          置底
        </button>
        <button
          type="button"
          className="canvas-btn"
          disabled={!selected}
          onClick={() => {
            if (!selected) return;
            apply(removeLayer(doc, selected.id));
            setSelectedId(null);
          }}
        >
          删除
        </button>
        <span className="canvas-spacer" />
        <span className={`canvas-state${dirty ? " dirty" : ""}`}>{dirty ? "未保存" : "已保存"}</span>
      </div>

      {note && <div className="assets-note">{note}</div>}
      {error && <div className="dock-error">{error}</div>}

      <div className="canvas-host" ref={hostRef}>
        <div
          className="canvas-page"
          ref={pageRef}
          style={{
            width: doc.page.width * scale,
            height: doc.page.height * scale,
            background: doc.page.background,
          }}
          onPointerDown={() => setSelectedId(null)}
        >
          <div
            className="canvas-stage"
            style={{ width: doc.page.width, height: doc.page.height, transform: `scale(${scale})` }}
          >
            {doc.layers.map((layer) => {
              const box: React.CSSProperties = {
                left: layer.x,
                top: layer.y,
                width: layer.width,
                height: layer.height,
              };
              const activeLayer = layer.id === selectedId;
              if (layer.kind === "image") {
                const url = layer.path ? images[layer.path] : undefined;
                return (
                  <div
                    key={layer.id}
                    className={`canvas-layer${activeLayer ? " active" : ""}`}
                    style={{ ...box, opacity: layer.opacity ?? 1 }}
                    onPointerDown={(e) => onLayerPointerDown(e, layer, "move")}
                  >
                    {url ? (
                      <img src={url} alt="" draggable={false} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
                    ) : (
                      <span className="canvas-missing">缺图：{layer.path}</span>
                    )}
                    {activeLayer && (
                      <span
                        className="canvas-handle"
                        onPointerDown={(e) => onLayerPointerDown(e, layer, "resize")}
                        title="拖动缩放"
                      />
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={layer.id}
                  className={`canvas-layer text${activeLayer ? " active" : ""}`}
                  style={{
                    ...box,
                    fontSize: layer.fontSize ?? 18,
                    color: layer.color ?? "#1f2328",
                    textAlign: layer.align ?? "left",
                  }}
                  onPointerDown={(e) => onLayerPointerDown(e, layer, "move")}
                >
                  <span className="canvas-text">{layer.text}</span>
                  {activeLayer && (
                    <span className="canvas-handle" onPointerDown={(e) => onLayerPointerDown(e, layer, "resize")} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {selected ? (
        <div className="canvas-inspect">
          <div className="canvas-inspect-row">
            <span className="canvas-inspect-id">{selected.id}</span>
            <span className="canvas-inspect-num">
              x {Math.round(selected.x)} · y {Math.round(selected.y)} · {Math.round(selected.width)}×{Math.round(selected.height)}
            </span>
            <button
              type="button"
              className="canvas-btn"
              onClick={() => apply(updateLayer(doc, selected.id, { x: 24, y: 24 }))}
              title="回到左上角"
            >
              归位
            </button>
          </div>
          {selected.kind === "text" && (
            <textarea
              className="canvas-text-editor"
              value={selected.text ?? ""}
              onChange={(e) => apply(updateLayer(doc, selected.id, { text: e.target.value }))}
              rows={3}
              spellCheck={false}
            />
          )}
          {selected.kind === "text" && (
            <div className="canvas-inspect-row">
              <label>
                字号
                <input
                  type="number"
                  value={selected.fontSize ?? 18}
                  min={6}
                  max={200}
                  onChange={(e) =>
                    apply(updateLayer(doc, selected.id, { fontSize: Number(e.target.value) || 18 }))
                  }
                />
              </label>
              <label>
                颜色
                <input
                  type="color"
                  value={selected.color ?? "#1f2328"}
                  onChange={(e) => apply(updateLayer(doc, selected.id, { color: e.target.value }))}
                />
              </label>
              <label>
                对齐
                <select
                  value={selected.align ?? "left"}
                  onChange={(e) =>
                    apply(updateLayer(doc, selected.id, { align: e.target.value as "left" | "center" | "right" }))
                  }
                >
                  <option value="left">左</option>
                  <option value="center">中</option>
                  <option value="right">右</option>
                </select>
              </label>
            </div>
          )}
        </div>
      ) : (
        <div className="canvas-hint">
          拖图块移动 · 右下角缩放 · Delete 删除 · Ctrl+Z 撤销 · 双击素材面板里的图可直接插入
        </div>
      )}
    </div>
  );
}
