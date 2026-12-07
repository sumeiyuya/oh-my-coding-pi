import { useMemo, useState } from "react";
import type { ToolItem } from "./tool-summary";
import { foldOutput, formatDuration, mcpToolLabel, toolCommandLine, toolLanguage } from "./tool-summary";
import { parseTestSummary, summarizeTests } from "./test-summary";
import { splitRefs } from "./file-refs";
import LangBadge from "./LangBadge";

/**
 * 运行日志面板（M2-05）。
 *
 * 只读列出本次会话的工具调用，最新在上；顶部把最近一次能解析的测试结果单独提出来。
 * 数据来自会话消息，不另开事件源——笔记本仍然只有一份。
 */
export default function LogPane({
  active,
  tools,
  onOpenFile,
}: {
  active: boolean;
  tools: ToolItem[];
  /** 点 `path:line` 时跳过去（M2-06） */
  onOpenFile?: (path: string, line: number) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [onlyFailed, setOnlyFailed] = useState(false);

  // 最近的测试摘要：从后往前找第一条能解析的输出
  const test = useMemo(() => {
    if (!active) return null;
    for (let i = tools.length - 1; i >= 0; i--) {
      const result = tools[i]?.result;
      if (!result) continue;
      const summary = parseTestSummary(result);
      if (summary) return summary;
    }
    return null;
  }, [active, tools]);

  const shown = useMemo(() => {
    const list = onlyFailed ? tools.filter((t) => t.isError && !t.interrupted) : tools;
    return [...list].reverse();
  }, [tools, onlyFailed]);

  return (
    <div className="log">
      <div className="log-head">
        <span>运行日志</span>
        <span className="log-count">{tools.length}</span>
        <span className="log-spacer" />
        <button
          type="button"
          className={`log-btn ${onlyFailed ? "on" : ""}`}
          onClick={() => setOnlyFailed((v) => !v)}
        >
          只看失败
        </button>
      </div>

      {test && (
        <div className={`log-test ${test.failed > 0 ? "bad" : "ok"}`}>
          <span className="log-test-fw">{test.framework}</span>
          <span className="log-test-say">{summarizeTests(test)}</span>
          {test.durationMs != null && (
            <span className="log-test-dur">{formatDuration(test.durationMs)}</span>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="dock-empty">
          <b>{onlyFailed ? "没有失败的调用" : "这个会话还没有工具调用"}</b>
          <p>跑过代码或命令之后，这里会按时间倒序列出来。</p>
        </div>
      ) : (
        <ul className="log-list">
          {shown.map((t) => {
            const open = openId === t.id;
            const lang = toolLanguage(t);
            const folded = open ? foldOutput(t.result, false) : null;
            const ms =
              t.startedAt !== undefined && t.endedAt !== undefined
                ? Math.max(0, t.endedAt - t.startedAt)
                : undefined;
            return (
              <li key={t.id} className="log-item">
                <button
                  type="button"
                  className={`log-row${open ? " open" : ""}${t.isError && !t.interrupted ? " bad" : ""}`}
                  onClick={() => setOpenId(open ? null : t.id)}
                  disabled={!t.result}
                  title={t.result ? (open ? "收起输出" : "查看输出") : "没有输出"}
                >
                  <span className={`log-dot${t.done ? " done" : ""}`} data-error={t.isError ? "1" : undefined} />
                  {lang && <LangBadge lang={lang} />}
                  <span className="log-tool">{mcpToolLabel(t.name) ?? t.name}</span>
                  <span className="log-cmd">{toolCommandLine(t)}</span>
                  {ms !== undefined && <span className="log-dur">{formatDuration(ms)}</span>}
                </button>
                {open && folded && (
                  <div className="log-out">
                    <div className="log-out-body">
                      {folded.text.split("\n").map((line, i) => (
                        <div className="log-line" key={i}>
                          {splitRefs(line).map((seg, j) =>
                            seg.ref ? (
                              <button
                                key={j}
                                type="button"
                                className="log-ref"
                                title={`打开 ${seg.ref.path}:${seg.ref.line}`}
                                onClick={() => onOpenFile?.(seg.ref!.path, seg.ref!.line)}
                              >
                                {seg.text}
                              </button>
                            ) : (
                              <span key={j}>{seg.text}</span>
                            ),
                          )}
                        </div>
                      ))}
                    </div>
                    {folded.hidden > 0 && (
                      <div className="dock-note">还有 {folded.hidden} 行没显示</div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
