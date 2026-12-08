import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AssetEntry, AssetsIndex } from "@oh-my-coding-pi/shared";

import { copyText } from "./clipboard";

/**
 * 素材面板（M4-02）。
 *
 * 网格列出 figures/ / results/ / data/processed/ 下的图片，点一张看详情，
 * 再选择「插入画布」或「复制路径」。
 *
 * 缩略图只在滚动进入视口前后才请求（每批 24 张），避免一次挂 300 个 img 把主进程打满；
 * too-large / 读不了的条目照样列出，只是显示降级态——素材「存在」本身也是信息。
 */

const PAGE = 24;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function sourceLabel(source: string): string {
  if (source === "figures") return "图表";
  if (source === "results") return "结果";
  if (source === "data") return "数据";
  return source || "其他";
}

export default function AssetsPane({
  active,
  onInsertImage,
}: {
  active: boolean;
  /** 插入到画布；由 App 转交给画布面板 */
  onInsertImage?: (path: string) => void;
}) {
  const [index, setIndex] = useState<AssetsIndex | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  /** 目录筛选；null = 全部 */
  const [source, setSource] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<AssetEntry | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [shown, setShown] = useState(PAGE);
  const [note, setNote] = useState("");
  const pending = useRef<Set<string>>(new Set());

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError("");
    try {
      const res = (await window.api.listAssets(force)) as AssetsIndex;
      setIndex(res);
      if (res.error) setError(res.error);
    } catch (err) {
      setError((err as Error).message);
      setIndex(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load(false);
  }, [active, load]);

  useEffect(() => {
    setShown(PAGE);
  }, [source, query]);

  const sources = useMemo(() => {
    const set = new Set<string>();
    for (const e of index?.entries ?? []) set.add(e.source);
    return [...set];
  }, [index]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (index?.entries ?? []).filter((e) => {
      if (source && e.source !== source) return false;
      if (q && !e.name.toLowerCase().includes(q) && !e.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [index, source, query]);

  const visible = list.slice(0, shown);

  /** 拉缩略图：同一批只请求一次，失败记进 failed 不再重试。 */
  useEffect(() => {
    if (!active) return;
    const todo = visible.filter((e) => !thumbs[e.path] && !failed[e.path] && !pending.current.has(e.path));
    if (todo.length === 0) return;
    let cancelled = false;
    for (const entry of todo) {
      pending.current.add(entry.path);
      void window.api
        .assetThumb(entry.path, 320)
        .then((raw) => {
          if (cancelled) return;
          const res = raw as { dataUrl: string | null; error?: string };
          if (res.dataUrl) setThumbs((cur) => ({ ...cur, [entry.path]: res.dataUrl as string }));
          else setFailed((cur) => ({ ...cur, [entry.path]: res.error ?? "读不了这张图" }));
        })
        .catch((err: Error) => {
          if (!cancelled) setFailed((cur) => ({ ...cur, [entry.path]: err.message }));
        })
        .finally(() => {
          pending.current.delete(entry.path);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [active, visible, thumbs, failed]);

  const flash = useCallback((text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? "" : cur)), 2500);
  }, []);

  const copyPath = useCallback(
    async (entry: AssetEntry) => {
      await copyText(entry.path);
      flash(`已复制：${entry.path}`);
    },
    [flash],
  );

  if (!active) return <div className="assets" />;

  return (
    <div className="assets">
      <div className="assets-head">
        <span>素材</span>
        <span className="assets-count">{list.length}</span>
        <span className="assets-spacer" />
        <button type="button" className="assets-btn" onClick={() => void load(true)} disabled={loading}>
          {loading ? "扫描中…" : "刷新"}
        </button>
      </div>

      <div className="assets-filters">
        <button
          type="button"
          className={`assets-chip${source === null ? " active" : ""}`}
          onClick={() => setSource(null)}
        >
          全部
        </button>
        {sources.map((s) => (
          <button
            key={s}
            type="button"
            className={`assets-chip${source === s ? " active" : ""}`}
            onClick={() => setSource(source === s ? null : s)}
          >
            {sourceLabel(s)}
          </button>
        ))}
        <input
          className="assets-search"
          value={query}
          placeholder="筛选文件名"
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
      </div>

      {note && <div className="assets-note">{note}</div>}
      {error && <div className="dock-error">{error}</div>}

      {!loading && list.length === 0 && !error && (
        <div className="dock-empty">
          <b>还没有素材</b>
          <p>figures/、results/、data/processed/ 下出现图片后，这里会自动列出来（png / jpg / webp / gif / bmp / svg）。</p>
        </div>
      )}

      <div className="assets-grid">
        {visible.map((entry) => {
          const url = thumbs[entry.path];
          const why = failed[entry.path];
          return (
            <button
              key={entry.path}
              type="button"
              className={`assets-card${picked?.path === entry.path ? " active" : ""}`}
              title={entry.path}
              onClick={() => setPicked(entry)}
              onDoubleClick={() => onInsertImage?.(entry.path)}
            >
              <span className="assets-thumb">
                {url ? (
                  <img src={url} alt={entry.name} loading="lazy" />
                ) : (
                  <span className={`assets-ph${why ? " bad" : ""}`} title={why ?? "加载中"}>
                    {entry.ext.toUpperCase()}
                  </span>
                )}
              </span>
              <span className="assets-name">{entry.name}</span>
              <span className="assets-meta">
                {entry.width && entry.height ? `${entry.width}×${entry.height}` : formatSize(entry.bytes)}
              </span>
            </button>
          );
        })}
      </div>

      {shown < list.length && (
        <button type="button" className="assets-more" onClick={() => setShown((n) => n + PAGE * 2)}>
          再显示 {Math.min(PAGE * 2, list.length - shown)} 张（共 {list.length}）
        </button>
      )}

      {picked && (
        <div className="assets-detail">
          <div className="assets-detail-head">
            <span className="assets-detail-name" title={picked.path}>
              {picked.name}
            </span>
            <button type="button" className="assets-btn" onClick={() => setPicked(null)} aria-label="关闭">
              ×
            </button>
          </div>
          <div className="assets-detail-meta">
            {sourceLabel(picked.source)} · {picked.ext.toUpperCase()} · {formatSize(picked.bytes)}
            {picked.width && picked.height ? ` · ${picked.width}×${picked.height}` : ""}
            {picked.problem === "too-large" ? " · 超过素材上限" : ""}
          </div>
          <div className="assets-detail-path" title={picked.path}>
            {picked.path}
          </div>
          <div className="assets-detail-actions">
            <button type="button" className="assets-btn primary" onClick={() => onInsertImage?.(picked.path)}>
              插入画布
            </button>
            <button type="button" className="assets-btn" onClick={() => void copyPath(picked)}>
              复制路径
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
