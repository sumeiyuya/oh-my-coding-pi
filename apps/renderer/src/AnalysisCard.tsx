import { useState } from "react";

import type { AnalysisSummary } from "./analysis-summary";

/**
 * 会话级分析摘要卡（M1-03）。
 *
 * 只显示从最近一次 `run_code` 抄来的数：模型、样本量、R²、p。
 * 默认收起——它占的是会话最顶部的位置，不该一进来就吃掉半屏；
 * 展开看到的是 `evidence` 里那几行原文，用来核对摘要没有抄错。
 */

function fmtR2(v: number): string {
  return String(Number(v.toFixed(3)));
}

function fmtP(v: number): string {
  if (v < 0.001) return "p<0.001";
  return `p=${String(Number(v.toFixed(3)))}`;
}

export default function AnalysisCard({ summary }: { summary: AnalysisSummary }) {
  const [open, setOpen] = useState(false);

  const facts: string[] = [];
  if (summary.n !== null) facts.push(`n=${summary.n}`);
  if (summary.r2 !== null) facts.push(`R²=${fmtR2(summary.r2)}`);
  if (summary.p !== null) facts.push(fmtP(summary.p));

  return (
    <div className={`analysis-card${open ? " open" : ""}`}>
      <button
        type="button"
        className="analysis-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={open ? "收起依据" : "展开依据（输出原文）"}
      >
        <span className="analysis-tag">本次分析</span>
        {summary.model && <b>{summary.model}</b>}
        {facts.map((f) => (
          <span key={f} className="analysis-fact">
            {f}
          </span>
        ))}
        {!summary.model && facts.length === 0 && <span className="analysis-fact">只有代码，没有统计量</span>}
        <span className="analysis-more">{open ? "收起" : "依据"}</span>
      </button>
      {open && summary.evidence.length > 0 && (
        <ul className="analysis-evidence">
          {summary.evidence.map((line, i) => (
            <li key={i}>
              <code>{line}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
