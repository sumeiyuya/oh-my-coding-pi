import { useState } from "react";

import { docToMarkdown, type DocCard } from "./doc-card";
import { buildMailDraft, mailFileName } from "./mail-draft";
import { copyText } from "./clipboard";

/**
 * 文档卡渲染（M3-01）。
 *
 * 只负责显示与复制 Markdown；导出 docx / pdf 在 M3-02 / M3-03 接。
 */
export default function DocCardView({ card }: { card: DocCard }) {
  const [saved, setSaved] = useState("");

  const exportDocx = async () => {
    const res = (await window.api.exportDocx(card)) as { path: string | null; error?: string };
    if (res.path) setSaved(`已导出：${res.path}`);
    else if (res.error) setSaved(`导出失败：${res.error}`);
  };

  const exportMail = async () => {
    const draft = buildMailDraft({ card });
    const res = (await window.api.saveTextFile({
      defaultName: mailFileName(draft.subject),
      content: draft.eml,
      extensions: ["eml"],
    })) as { path: string | null; error?: string };
    if (res.path) setSaved(`已生成邮件草稿：${res.path}`);
    else if (res.error) setSaved(`生成失败：${res.error}`);
  };

  const exportPdf = async () => {
    const res = (await window.api.exportPdf(card)) as { path: string | null; error?: string };
    if (res.path) setSaved(`已导出：${res.path}`);
    else if (res.error) setSaved(`导出失败：${res.error}`);
  };

  return (
    <div className="doc-card">
      <div className="doc-card-head">
        <span className="doc-card-tag">文档</span>
        <b className="doc-card-title">{card.title}</b>
        {card.date && <span className="doc-card-meta">{card.date}</span>}
        <span className="doc-card-spacer" />
        <button type="button" className="doc-card-btn" onClick={() => void copyText(docToMarkdown(card))}>
          复制 Markdown
        </button>
        <button type="button" className="doc-card-btn" onClick={() => void exportDocx()} title="导出为 Word 文档">
          导出 docx
        </button>
        <button type="button" className="doc-card-btn" onClick={() => void exportPdf()} title="导出为 PDF">
          导出 pdf
        </button>
        <button
          type="button"
          className="doc-card-btn"
          onClick={() => void exportMail()}
          title="生成 .eml 草稿（不发送，你自己贴进邮件客户端）"
        >
          邮件草稿
        </button>
      </div>

      {card.source && <div className="doc-card-source">来源：{card.source}</div>}
      {saved && <div className="doc-card-saved">{saved}</div>}

      <div className="doc-card-body">
        {card.sections.map((s, i) => (
          <section className="doc-card-section" key={i}>
            {s.heading && <h3>{s.heading}</h3>}
            {(s.paragraphs ?? []).map((p, j) => (
              <p key={j}>{p}</p>
            ))}
            {s.bullets && s.bullets.length > 0 && (
              <ul>
                {s.bullets.map((b, j) => (
                  <li key={j}>{b}</li>
                ))}
              </ul>
            )}
            {s.table && (
              <div className="doc-card-table-wrap">
                <table className="doc-card-table">
                  <thead>
                    <tr>
                      {s.table.headers.map((h, j) => (
                        <th key={j}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.table.rows.map((row, j) => (
                      <tr key={j}>
                        {s.table!.headers.map((_, k) => (
                          <td key={k}>{row[k] ?? ""}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
