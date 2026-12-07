import { memo, useEffect, useMemo, useState } from "react";
import { foldOutput, formatDuration, mcpToolLabel, toolCommandLine, toolLanguage } from "./tool-summary";
import { extractFigureRefs } from "./figure-refs";
import { loadFigure, type FigureState } from "./figure-load";
import LangBadge from "./LangBadge";

/**
 * 单个工具调用卡片（不成组时用它）。
 *
 * 与成组时的行保持同一套说法：工具名 + 一行命令 + 耗时；输出默认只显示前 8 行，
 * 并写明"还有 N 行"——不靠省略号暗示。
 *
 * M1-02：右栏在输出文本上方显示本次产出的图（最多 3 张）。
 * 只认工作区内的路径（见 figure-refs.ts），读失败就写「图片已不存在」，不静默丢掉。
 */

function ToolCardView({
  name,
  args,
  done,
  result,
  startedAt,
  endedAt,
  isError,
  interrupted,
  onOpenFigure,
}: {
  name: string;
  args: string;
  done: boolean;
  result?: string;
  startedAt?: number;
  endedAt?: number;
  isError?: boolean;
  interrupted?: boolean;
  /** 点缩略图 → 在产物面板里打开（M1-04） */
  onOpenFigure?: (path: string) => void;
}) {
  // 单条报错默认展开：只有一个工具时，把它藏起来等于把唯一的线索藏起来
  const [open, setOpen] = useState(Boolean(isError) && !interrupted);
  const [full, setFull] = useState(false);
  const ms =
    startedAt !== undefined && endedAt !== undefined ? Math.max(0, endedAt - startedAt) : undefined;
  const failed = Boolean(isError) && !interrupted;
  const folded = foldOutput(result, full);
  const lang = toolLanguage({ name, args });
  const displayName = mcpToolLabel(name) ?? name;

  // 双栏左侧显示完整参数：是 JSON 就缩进，不是就原样
  const code = (() => {
    if (!args) return "";
    try {
      const parsed: unknown = JSON.parse(args);
      if (parsed && typeof parsed === "object") return JSON.stringify(parsed, null, 2);
    } catch {
      // 非 JSON：保持原文
    }
    return args;
  })();

  const figures = useMemo(
    () => (open && result ? extractFigureRefs(result) : []),
    [open, result],
  );
  // useMemo 每次返回新数组，用拼好的路径串当 effect 依赖
  const figureKey = figures.map((f) => f.path).join("|");
  const [loaded, setLoaded] = useState<FigureState[]>([]);

  useEffect(() => {
    if (!figureKey) {
      setLoaded([]);
      return;
    }
    let cancelled = false;
    const refs = figureKey.split("|").map((path) => ({ path, name: path.split("/").pop() ?? path }));
    void (async () => {
      const next = await Promise.all(
        refs.map(async (ref) => ({ ...ref, url: await loadFigure(ref.path) })),
      );
      if (!cancelled) setLoaded(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [figureKey]);

  return (
    <div className={`msg tool-card ${done ? "done" : "running"}${failed ? " failed" : ""}`}>
      <button
        type="button"
        className="tool-card-head"
        onClick={() => setOpen((v) => !v)}
        disabled={!result}
        title={result ? (open ? "收起输出" : "展开输出") : "暂无输出"}
        aria-expanded={open}
      >
        <span className="dot" data-done={done} data-error={failed ? "1" : undefined} />
        {lang && <LangBadge lang={lang} />}
        <code title={name}>{displayName}</code>
        <span className="args">{toolCommandLine({ name, args })}</span>
        {interrupted && <span className="tr-note">已停止</span>}
        {ms !== undefined && <span className="tr-dur">{formatDuration(ms)}</span>}
        {result && <span className="tool-toggle">{open ? "收起" : "输出"}</span>}
      </button>
      {open && (
        <div className="tool-body">
          <pre className="tool-code">{code || toolCommandLine({ name, args }) || "（无参数）"}</pre>
          <div className="tool-out">
            {loaded.length > 0 && (
              <div className="tool-figures">
                {loaded.map((f) => (
                  <figure key={f.path} className="tool-figure">
                    <figcaption title={f.path}>{f.name}</figcaption>
                    {f.url ? (
                      onOpenFigure ? (
                        <button
                          type="button"
                          className="tool-figure-btn"
                          title={`在产物里打开 ${f.path}`}
                          onClick={() => onOpenFigure(f.path)}
                        >
                          <img src={f.url} alt={f.name} loading="lazy" />
                        </button>
                      ) : (
                        <img src={f.url} alt={f.name} loading="lazy" />
                      )
                    ) : (
                      <div className="tool-figure-miss">图片已不存在</div>
                    )}
                  </figure>
                ))}
              </div>
            )}
            {folded ? (
              <>
                <pre className="tool-result">{folded.text}</pre>
                {folded.hidden > 0 && (
                  <button type="button" className="tr-more" onClick={() => setFull(true)}>
                    还有 {folded.hidden} 行
                  </button>
                )}
              </>
            ) : (
              <span className="tool-empty">{done ? "没有输出" : "运行中…"}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** 参数与结果不变就不重渲染：流式期间旧工具卡片不参与每帧协调。 */
export default memo(ToolCardView);
