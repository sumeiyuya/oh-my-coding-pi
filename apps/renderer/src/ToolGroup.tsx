import { useEffect, useMemo, useState } from "react";
import {
  foldOutput,
  formatDuration,
  groupSentence,
  mcpToolLabel,
  runningLabel,
  summarizeTools,
  toolCommandLine,
  toolLanguage,
  type ToolItem,
} from "./tool-summary";
import LangBadge from "./LangBadge";
import { extractFigureRefs } from "./figure-refs";
import { loadFigure, type FigureState } from "./figure-load";

/**
 * 一组连续的工具调用（S2）。
 *
 * 借自 DAWN 的 `ToolGroupRow`：
 * - 默认**收起**；运行中强制展开，跑完再交回给用户；
 * - 失败只在组头红字写「N 条失败」，点开才看是哪条；
 * - 总时长缺一段就不显示；
 * - 正在跑的组头显示「正在运行 · <可执行名>」+ 转圈。
 */

export default function ToolGroup({
  tools,
  onOpenFigure,
}: {
  tools: ToolItem[];
  onOpenFigure?: (path: string) => void;
}) {
  const summary = summarizeTools(tools);
  const [open, setOpen] = useState(false);
  const runningId = summary.running?.id ?? null;

  // 运行中展开（看得见进度），跑完一律收起（修改 4）：组头只留条数/失败/耗时
  useEffect(() => {
    setOpen(Boolean(runningId));
  }, [runningId]);

  const running = summary.running;
  const sentence = groupSentence(tools);
  // 整组都是 run_code 且语言一致时才在组头标一个；混合语言不猜
  const groupLang = (() => {
    const first = toolLanguage(tools[0] ?? { name: "", args: "" });
    return first && tools.every((t) => toolLanguage(t) === first) ? first : null;
  })();
  const showElapsed = !running && summary.totalMs !== undefined && summary.totalMs >= 1000;
  // 组头提示：这一组产出了几张图。只抽路径，不读文件
  const figureCount = useMemo(
    () => tools.reduce((n, t) => n + (t.result ? extractFigureRefs(t.result).length : 0), 0),
    [tools],
  );

  return (
    <div className={`tool-group${open ? " open" : ""}${running ? " running" : ""}`}>
      <button
        type="button"
        className="tool-group-head"
        aria-expanded={open}
        onClick={() => {
          if (running) return; // 跑着的时候不允许收起
          setOpen((v) => !v);
        }}
        title={running ? "正在运行，跑完可收起" : open ? "收起这一组" : "展开这一组"}
      >
        <span className="tg-caret" aria-hidden="true">▶</span>
        {running ? (
          <span className="tg-spin" aria-label="运行中" />
        ) : (
          <span className={`tg-mark ${summary.failures ? "bad" : "ok"}`} aria-hidden="true">
            {summary.failures ? "!" : "✓"}
          </span>
        )}
        <span className="tg-say">
          {running ? (
            <>
              正在运行 · <code>{runningLabel(running)}</code>
            </>
          ) : (
            sentence || `调用了 ${summary.count} 次工具`
          )}
        </span>
        {summary.failures > 0 && <span className="tg-fail">· {summary.failures} 条失败</span>}
        {figureCount > 0 && <span className="tg-figures">· {figureCount} 张图</span>}
        {showElapsed && <span className="tg-elapsed">共 {formatDuration(summary.totalMs!)}</span>}
      </button>

      {open && (
        <div className="tool-group-body">
          {tools.map((t) => (
            <ToolRow key={t.id} item={t} onOpenFigure={onOpenFigure} />
          ))}
        </div>
      )}
    </div>
  );
}

function ToolRow({ item, onOpenFigure }: { item: ToolItem; onOpenFigure?: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const ms =
    item.startedAt !== undefined && item.endedAt !== undefined
      ? Math.max(0, item.endedAt - item.startedAt)
      : undefined;
  const folded = foldOutput(item.result, full);
  const canOpen = Boolean(item.result) || item.isError;
  const lang = toolLanguage(item);

  // M1-02：展开时才读图，与 ToolCard 共用同一套缓存与失败口径
  const figures = useMemo(
    () => (open && item.result ? extractFigureRefs(item.result) : []),
    [open, item.result],
  );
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
    <div className={`tool-row${open ? " open" : ""}${item.isError && !item.interrupted ? " failed" : ""}`}>
      <button
        type="button"
        className="tool-row-head"
        aria-expanded={open}
        disabled={!canOpen}
        onClick={() => setOpen((v) => !v)}
        title={canOpen ? (open ? "收起输出" : "查看输出") : "没有输出"}
      >
        <span className="tr-caret" aria-hidden="true">{canOpen ? "▶" : ""}</span>
        <span className={`tg-mark ${item.isError && !item.interrupted ? "bad" : item.done ? "ok" : "wait"}`} aria-hidden="true">
          {item.isError && !item.interrupted ? "!" : item.done ? "✓" : "·"}
        </span>
        {lang && <LangBadge lang={lang} />}
        <span className="tr-tool" title={item.name}>{mcpToolLabel(item.name) ?? item.name}</span>
        <span className="tr-cmd">{toolCommandLine(item)}</span>
        {item.interrupted && <span className="tr-note">已停止</span>}
        {ms !== undefined && <span className="tr-dur">{formatDuration(ms)}</span>}
      </button>
      {open && canOpen && (
        <div className="tool-row-body">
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
          {folded && <pre>{folded.text}</pre>}
          {folded && folded.hidden > 0 && (
            <button type="button" className="tr-more" onClick={() => setFull(true)}>
              还有 {folded.hidden} 行
            </button>
          )}
        </div>
      )}
    </div>
  );
}
