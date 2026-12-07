/**
 * `omcp:doc` 文档卡协议（M3-01）。
 *
 * 模型用围栏代码块输出文档时，界面渲染成可导出的卡片：
 *
 * ```omcp:doc
 * { "title": "周报", "source": "results/tables/a.csv",
 *   "sections": [{ "heading": "本周", "bullets": ["…"] }] }
 * ```
 *
 * 校验从严、回落从宽：结构不对就返回错误，由界面把**原文**当代码块显示——
 * 宁可难看，也不要吞掉模型写的内容。
 */

import type { DocCard, DocSection, DocTable } from "@oh-my-coding-pi/shared";

export type { DocCard, DocSection, DocTable };

export type DocParse = { ok: true; card: DocCard } | { ok: false; error: string };

function strings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  return out.length > 0 ? out : undefined;
}

function table(value: unknown): DocTable | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const headers = strings(raw.headers);
  if (!headers) return undefined;
  const rowsRaw = Array.isArray(raw.rows) ? raw.rows : [];
  const rows = rowsRaw
    .filter((r): r is unknown[] => Array.isArray(r))
    .map((r) => r.map((cell) => (typeof cell === "string" ? cell : String(cell ?? ""))));
  return { headers, rows };
}

function section(value: unknown): DocSection | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const out: DocSection = {};
  if (typeof raw.heading === "string" && raw.heading.trim()) out.heading = raw.heading.trim();
  const paragraphs = strings(raw.paragraphs);
  if (paragraphs) out.paragraphs = paragraphs;
  const bullets = strings(raw.bullets);
  if (bullets) out.bullets = bullets;
  const t = table(raw.table);
  if (t) out.table = t;
  // 四个字段全空的 section 没有意义，丢掉
  return Object.keys(out).length > 0 ? out : null;
}

export function parseDocCard(raw: string): DocParse {
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, error: "文档卡是空的" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `不是合法 JSON：${(err as Error).message}` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "文档卡必须是 JSON 对象" };
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.title !== "string" || !obj.title.trim()) {
    return { ok: false, error: "缺少 title" };
  }
  if (!Array.isArray(obj.sections)) {
    return { ok: false, error: "sections 必须是数组" };
  }

  const sections = obj.sections.map(section).filter((s): s is DocSection => s !== null);
  if (sections.length === 0) {
    return { ok: false, error: "sections 里没有可用的小节" };
  }

  const card: DocCard = { title: obj.title.trim(), sections };
  if (typeof obj.source === "string" && obj.source.trim()) card.source = obj.source.trim();
  if (typeof obj.date === "string" && obj.date.trim()) card.date = obj.date.trim();
  return { ok: true, card };
}

/** 导出用：把卡片还原成 Markdown（docx / pdf 都从这份中间结构渲染）。 */
export function docToMarkdown(card: DocCard): string {
  const lines: string[] = [`# ${card.title}`, ""];
  if (card.source) lines.push(`来源：${card.source}`, "");
  if (card.date) lines.push(`日期：${card.date}`, "");

  for (const s of card.sections) {
    if (s.heading) lines.push(`## ${s.heading}`, "");
    for (const p of s.paragraphs ?? []) lines.push(p, "");
    for (const b of s.bullets ?? []) lines.push(`- ${b}`);
    if (s.bullets && s.bullets.length > 0) lines.push("");
    if (s.table) {
      lines.push(`| ${s.table.headers.join(" | ")} |`);
      lines.push(`| ${s.table.headers.map(() => "---").join(" | ")} |`);
      for (const row of s.table.rows) {
        lines.push(`| ${s.table.headers.map((_, i) => row[i] ?? "").join(" | ")} |`);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}
