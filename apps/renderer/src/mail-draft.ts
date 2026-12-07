import type { DocCard } from "@oh-my-coding-pi/shared";

/**
 * 邮件草稿（M3-07）。
 *
 * 只生成文本：`.eml`（RFC 822，正文 base64）与纯 Markdown 两份。
 * **不接 SMTP、不联网、不自动发送**——“外发”是人自己把草稿贴进邮件客户端。
 */

export interface MailDraftInput {
  card: DocCard;
  to?: string;
  from?: string;
  /** 不填就用标题 */
  subject?: string;
  /** 正文前的一句话，可选 */
  intro?: string;
}

export interface MailDraft {
  subject: string;
  eml: string;
  markdown: string;
}

/** 把文档卡压成邮件正文用的 Markdown。 */
function bodyOf(input: MailDraftInput): string {
  const { card } = input;
  const lines: string[] = [];
  if (input.intro?.trim()) lines.push(input.intro.trim(), "");
  if (card.source) lines.push(`数据来源：${card.source}`, "");
  if (card.date) lines.push(`日期：${card.date}`, "");
  for (const s of card.sections) {
    if (s.heading) lines.push(`## ${s.heading}`, "");
    for (const p of s.paragraphs ?? []) lines.push(p, "");
    for (const b of s.bullets ?? []) lines.push(`- ${b}`);
    if (s.bullets?.length) lines.push("");
    if (s.table) {
      lines.push(`| ${s.table.headers.join(" | ")} |`);
      lines.push(`| ${s.table.headers.map(() => "---").join(" | ")} |`);
      for (const row of s.table.rows) {
        lines.push(`| ${s.table.headers.map((_, i) => row[i] ?? "").join(" | ")} |`);
      }
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd();
}

/** 渲染层没有 Node 的 Buffer：用 TextEncoder + btoa 自己转。 */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** 邮件头里的非 ASCII 用 RFC 2047 编码，避免中文标题在某些客户端变乱码。 */
function encodeHeader(value: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${toBase64(value)}?=`;
}

function rfcDate(d: Date): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (n: number) => String(n).padStart(2, "0");
  const offset = -d.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const oh = pad(Math.floor(Math.abs(offset) / 60));
  const om = pad(Math.abs(offset) % 60);
  return `${days[d.getDay()]}, ${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${sign}${oh}${om}`;
}

export function buildMailDraft(input: MailDraftInput): MailDraft {
  const subject = (input.subject ?? input.card.title).trim() || "（无主题）";
  const body = bodyOf(input);
  const boundary = "omcp-mail-boundary";

  const headers = [
    `Date: ${rfcDate(new Date())}`,
    `From: ${input.from?.trim() || "（你的邮箱）"}`,
    `To: ${input.to?.trim() || "（收件人）"}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
  ];

  const encoded = toBase64(body).replace(/(.{76})/g, "$1\n");
  const eml = [
    ...headers,
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encoded,
    `--${boundary}--`,
    "",
  ].join("\r\n");

  return { subject, eml, markdown: `Subject: ${subject}\n\n${body}\n` };
}

/** 草稿文件名：`<标题>.eml`，与导出共用清洗规则。 */
export function mailFileName(subject: string): string {
  const safe = subject
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `${safe || "邮件草稿"}.eml`;
}
