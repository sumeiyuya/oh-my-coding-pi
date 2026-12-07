/**
 * 图注模板（M1-07）。
 *
 * 这里只生成“请模型写图注”的那段要求，不生成图注本身——
 * 图注要基于图里的实际内容，模板没法替模型看图。
 *
 * 原则：
 * - 中英双语，中文在前；
 * - 已知信息（图路径 / n / 模型 / R² / p）能填就填，填不了写【待填】；
 * - 明确禁止编数字：宁可留空，也不要让模型补一个看起来合理的数。
 */

export interface CaptionInput {
  /** 工作区相对路径，来自工具结果里的图片引用 */
  figurePath?: string | null;
  n?: number | null;
  model?: string | null;
  r2?: number | null;
  p?: number | null;
}

export const CAPTION_PLACEHOLDER = "【待填】";

function fmtP(p: number): string {
  return p < 0.001 ? "p<0.001" : `p=${String(Number(p.toFixed(3)))}`;
}

/** 已知条件的单行摘要；一个都没有时返回【待填】。 */
export function captionFacts(input: CaptionInput): string {
  const parts: string[] = [];
  if (input.n != null) parts.push(`n = ${input.n}`);
  if (input.model) parts.push(`模型：${input.model}`);
  if (input.r2 != null) parts.push(`R² = ${String(Number(input.r2.toFixed(3)))}`);
  if (input.p != null) parts.push(fmtP(input.p));
  return parts.length > 0 ? parts.join("；") : CAPTION_PLACEHOLDER;
}

export function buildCaptionPrompt(input: CaptionInput): string {
  const figure = input.figurePath?.trim() || CAPTION_PLACEHOLDER;
  const facts = captionFacts(input);
  return [
    "请为这张图写中英双语图注。只用图里能看到的内容和下面给出的信息；",
    "缺的信息写【待填】，不要编造数字。",
    "",
    `图：${figure}`,
    `已知：${facts}`,
    "",
    "要求：",
    "- 中文图注：先一句话说清图展示了什么，再补样本量、方法、关键统计量；不超过 80 字。",
    "- English caption: one sentence on what the figure shows, then n, method and key statistics; ≤ 40 words.",
    "- 中文在前、英文在后，各占一段。",
  ].join("\n");
}
