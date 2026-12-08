import { useState } from "react";

import { announceDraftSaved, saveDraftCard, type DraftCardDraft } from "./draft-card";

/**
 * 草稿卡（M4-04）。
 *
 * 模型输出的草稿先给一段预览，人点「存为变体」才落盘 ——
 * 自动落盘会让每次重写都多一个版本，变体列表很快就没法看了。
 */

function excerpt(text: string, max = 320): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

export default function DraftCardView({ draft }: { draft: DraftCardDraft }) {
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState("");
  const [version, setVersion] = useState<number | null>(null);

  const save = async () => {
    setState("saving");
    setError("");
    try {
      const res = await saveDraftCard(draft);
      if (!res.ok) {
        setError(res.error ?? "保存失败");
        setState("idle");
        return;
      }
      setVersion(res.version ?? null);
      setState("done");
      if (res.slug) announceDraftSaved(res.slug);
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  };

  return (
    <section className="draftcard">
      <header className="draftcard-head">
        <span className="draftcard-kind">草稿</span>
        <span className="draftcard-title" title={draft.title}>
          {draft.title}
        </span>
        {draft.slug && <span className="draftcard-slug">{draft.slug}</span>}
        <span className="draftcard-spacer" />
        <button
          type="button"
          className="draftcard-btn"
          onClick={() => void save()}
          disabled={state === "saving" || state === "done"}
        >
          {state === "done" ? `已存为 v${version ?? "?"}` : state === "saving" ? "保存中…" : "存为变体"}
        </button>
      </header>
      {draft.source && <div className="draftcard-source">来源：{draft.source}</div>}
      <p className="draftcard-text">{excerpt(draft.text)}</p>
      {error && <div className="draftcard-error">{error}</div>}
    </section>
  );
}
