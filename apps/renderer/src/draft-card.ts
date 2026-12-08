/**
 * `omcp:draft` 草稿协议（M4-04）。
 *
 * 模型用围栏输出一版草稿：
 *
 * ```omcp:draft
 * { "title": "引言", "slug": "intro", "text": "第一段…", "source": "结果 3.2" }
 * ```
 *
 * 落到 `.omcp/drafts/<slug>/v<n>.md`，同一 slug 再出就是新变体。
 * 解析从严、回落从宽：结构不对就把原文当代码块显示，绝不吞内容。
 */

import type { DraftSaveResult } from "@oh-my-coding-pi/shared";

export interface DraftCardDraft {
  title: string;
  slug?: string;
  text: string;
  source?: string;
}

export type DraftParse = { ok: true; draft: DraftCardDraft } | { ok: false; error: string };

export function parseDraftCard(raw: string): DraftParse {
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, error: "草稿卡是空的" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `不是合法 JSON：${(err as Error).message}` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "草稿卡必须是 JSON 对象" };
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.title !== "string" || !obj.title.trim()) return { ok: false, error: "缺少 title" };
  if (typeof obj.text !== "string" || !obj.text.trim()) return { ok: false, error: "缺少 text" };

  const draft: DraftCardDraft = { title: obj.title.trim().slice(0, 200), text: obj.text };
  if (typeof obj.slug === "string" && obj.slug.trim()) draft.slug = obj.slug.trim().slice(0, 60);
  if (typeof obj.source === "string" && obj.source.trim()) draft.source = obj.source.trim().slice(0, 120);
  return { ok: true, draft };
}

/** 存草稿的统一入口；渲染层与预览都走它，失败时把错误原样返回。 */
export async function saveDraftCard(draft: DraftCardDraft): Promise<DraftSaveResult> {
  const res = (await window.api.saveDraft({
    slug: draft.slug,
    title: draft.title,
    text: draft.text,
    source: draft.source,
  })) as DraftSaveResult;
  return res;
}

/** 存好后通知草稿面板刷新（同一页面内跨组件）。 */
export function announceDraftSaved(slug: string): void {
  window.dispatchEvent(new CustomEvent("omcp:draft-saved", { detail: { slug } }));
}
