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
