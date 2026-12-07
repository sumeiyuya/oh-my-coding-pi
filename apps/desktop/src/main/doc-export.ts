import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { DocCard } from "@oh-my-coding-pi/shared";

/**
 * 文档卡 → docx（M3-02）。
 *
 * 只做结构映射：标题 / 小节 / 段落 / 列表 / 表格。
 * 内容与 `docToMarkdown` 同源（都来自同一份 `DocCard`），避免“预览一套、导出一套”。
 */

function titleParagraph(text: string): Paragraph {
  return new Paragraph({ text, heading: HeadingLevel.TITLE, spacing: { after: 160 } });
}

function metaParagraph(label: string, value: string): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text: `${label}：${value}`, italics: true, size: 18, color: "666666" })],
    spacing: { after: 60 },
  });
}

function docTable(table: DocCard["sections"][number]["table"]): Table {
  const headers = table?.headers ?? [];
  const rows = table?.rows ?? [];
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          shading: { fill: "F2F2F2" },
          children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })],
        }),
    ),
  });
  const bodyRows = rows.map(
    (row) =>
      new TableRow({
        children: headers.map(
          (_, i) => new TableCell({ children: [new Paragraph({ text: row[i] ?? "" })] }),
        ),
      }),
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

export async function docCardToDocx(card: DocCard): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [titleParagraph(card.title)];
  if (card.source) children.push(metaParagraph("来源", card.source));
  if (card.date) children.push(metaParagraph("日期", card.date));

  for (const section of card.sections) {
    if (section.heading) {
      children.push(new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_1 }));
    }
    for (const p of section.paragraphs ?? []) {
      children.push(new Paragraph({ text: p, spacing: { after: 100 } }));
    }
    for (const b of section.bullets ?? []) {
      children.push(new Paragraph({ text: b, bullet: { level: 0 } }));
    }
    if (section.table) children.push(docTable(section.table));
  }

  const doc = new Document({
    creator: "oh my coding pi",
    title: card.title,
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}

/** 导出文件名：标题里的非法字符换掉，长度截断，保证在 Windows 上能落地。 */
export function docxFileName(title: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `${safe || "文档"}.docx`;
}

/* ---------------------------------------------------------------- PDF（M3-03） */

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 文档卡 → 用于 printToPDF 的 HTML。
 *
 * 几条刻意的选择：
 * - 中文字体栈写死系统字体（雅黑 / 等线），不引 web font，离线也能排；
 * - `@page` 给 A4 与 18mm 页边距；表格与整节设 `break-inside: avoid`，避免一页断一半；
 * - 不带任何脚本（调用方还会关掉 javascript），只做静态排版。
 */
export function docCardToHtml(card: DocCard): string {
  const parts: string[] = [];
  parts.push(`<h1>${esc(card.title)}</h1>`);
  if (card.source || card.date) {
    const meta = [card.source ? `来源：${esc(card.source)}` : "", card.date ? `日期：${esc(card.date)}` : ""]
      .filter(Boolean)
      .join("　　");
    parts.push(`<p class="meta">${meta}</p>`);
  }

  for (const s of card.sections) {
    parts.push(`<section>`);
    if (s.heading) parts.push(`<h2>${esc(s.heading)}</h2>`);
    for (const p of s.paragraphs ?? []) parts.push(`<p>${esc(p)}</p>`);
    if (s.bullets && s.bullets.length > 0) {
      parts.push(`<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`);
    }
    if (s.table) {
      const head = s.table.headers.map((h) => `<th>${esc(h)}</th>`).join("");
      const body = s.table.rows
        .map((row) => `<tr>${s.table!.headers.map((_, i) => `<td>${esc(row[i] ?? "")}</td>`).join("")}</tr>`)
        .join("");
      parts.push(`<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
    }
    parts.push(`</section>`);
  }

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(card.title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "Microsoft YaHei", "Segoe UI", "SimSun", system-ui, sans-serif;
    font-size: 11pt;
    line-height: 1.7;
    color: #1f2937;
  }
  h1 { font-size: 20pt; margin: 0 0 6mm; line-height: 1.35; }
  h2 { font-size: 13pt; margin: 6mm 0 2mm; break-after: avoid; }
  p { margin: 0 0 2.5mm; }
  .meta { color: #6b7280; font-size: 9.5pt; margin-bottom: 6mm; }
  section { break-inside: avoid; }
  ul { margin: 0 0 2.5mm; padding-left: 6mm; }
  li { margin: 0 0 1mm; }
  table { width: 100%; border-collapse: collapse; margin: 2mm 0 4mm; font-size: 10pt; }
  th, td { border: 0.6pt solid #cbd5e1; padding: 1.6mm 2.4mm; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  thead { display: table-header-group; }
</style></head>
<body>${parts.join("\n")}</body></html>`;
}

/** 导出文件名：与 docx 共用一套清洗规则。 */
export function pdfFileName(title: string): string {
  return docxFileName(title).replace(/\.docx$/, ".pdf");
}
