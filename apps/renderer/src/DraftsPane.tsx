import { useCallback, useEffect, useMemo, useState } from "react";
import type { Draft, DraftListResult } from "@oh-my-coding-pi/shared";

import { alignSideBySide, countRows, type SideRow } from "./draft-diff";

/**
 * 草稿面板（M4-04 / M4-05）。
 *
 * 左边选草稿，右边看两个变体的并排 diff。
 * 「采用」把当前右侧那版复制到 `results/drafts/<slug>.md`，旧文件自动转 `.bak`。
 *
 * 不做内联编辑：草稿的正文来自模型输出，手工改要回对话里改，
 * 这样版本链始终对得上「哪一次生成」。
 */

function timeOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function DraftsPane({ active }: { active: boolean }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [slug, setSlug] = useState<string | null>(null);
  const [leftV, setLeftV] = useState<number | null>(null);
  const [rightV, setRightV] = useState<number | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = (await window.api.listDrafts()) as DraftListResult;
      setDrafts(res.drafts);
      if (res.error) setError(res.error);
      setSlug((cur) => (cur && res.drafts.some((d) => d.slug === cur) ? cur : (res.drafts[0]?.slug ?? null)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  useEffect(() => {
    const onSaved = () => void load();
    window.addEventListener("omcp:draft-saved", onSaved);
    return () => window.removeEventListener("omcp:draft-saved", onSaved);
  }, [load]);

  const draft = useMemo(() => drafts.find((d) => d.slug === slug) ?? null, [drafts, slug]);

  /** 选中草稿时默认比最后两版（只有一版就自己跟自己）。 */
  useEffect(() => {
    if (!draft || draft.variants.length === 0) {
      setLeftV(null);
      setRightV(null);
      return;
    }
    const versions = draft.variants.map((v) => v.version);
    setRightV(versions[versions.length - 1]!);
    setLeftV(versions.length > 1 ? versions[versions.length - 2]! : versions[0]!);
  }, [draft?.slug, draft?.variants.length]);

  const ensureText = useCallback(
    async (version: number) => {
      if (!draft) return;
      const key = `${draft.slug}#${version}`;
      if (texts[key] !== undefined) return;
      const res = (await window.api.readDraft(draft.slug, version)) as { text: string; error?: string };
      setTexts((cur) => ({ ...cur, [key]: res.error ? `（读不出来：${res.error}）` : res.text }));
    },
    [draft, texts],
  );

  useEffect(() => {
    if (!draft) return;
    if (leftV !== null) void ensureText(leftV);
    if (rightV !== null) void ensureText(rightV);
  }, [draft, leftV, rightV, ensureText]);

  const rows: SideRow[] = useMemo(() => {
    if (!draft || leftV === null || rightV === null) return [];
    const a = texts[`${draft.slug}#${leftV}`] ?? "";
    const b = texts[`${draft.slug}#${rightV}`] ?? "";
    return alignSideBySide(a, b);
  }, [draft, leftV, rightV, texts]);

  const stat = useMemo(() => countRows(rows), [rows]);

  const flash = useCallback((text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? "" : cur)), 3000);
  }, []);

  const adopt = useCallback(async () => {
    if (!draft || rightV === null) return;
    setBusy(true);
    try {
      const res = (await window.api.adoptDraft({ slug: draft.slug, version: rightV })) as {
        ok: boolean;
        path?: string;
        backup?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(res.error ?? "采用失败");
        return;
      }
      flash(`已采用 v${rightV} → ${res.path}${res.backup ? `（旧稿转 ${res.backup}）` : ""}`);
      await load();
    } finally {
      setBusy(false);
    }
  }, [draft, rightV, flash, load]);

  if (!active) return <div className="drafts" />;

  if (drafts.length === 0) {
    return (
      <div className="drafts">
        <div className="drafts-head">
          <span>草稿</span>
          <span className="drafts-spacer" />
          <button type="button" className="drafts-btn" onClick={() => void load()} disabled={loading}>
            {loading ? "读取中…" : "刷新"}
          </button>
        </div>
        {error && <div className="dock-error">{error}</div>}
        <div className="dock-empty">
          <b>还没有草稿</b>
          <p>
            让模型用 <code>omcp:draft</code> 围栏输出一版草稿，对话里会出现「存为变体」按钮；存过的版本都会出现在这里，
            可以并排对比后采用。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="drafts">
      <div className="drafts-head">
        <span>草稿</span>
        <span className="drafts-count">{drafts.length}</span>
        <span className="drafts-spacer" />
        <button type="button" className="drafts-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "读取中…" : "刷新"}
        </button>
      </div>

      <ul className="drafts-list">
        {drafts.map((d) => (
          <li key={d.slug}>
            <button
              type="button"
              className={`drafts-row${d.slug === slug ? " active" : ""}`}
              onClick={() => setSlug(d.slug)}
              title={d.slug}
            >
              <span className="drafts-row-name">{d.title}</span>
              <span className="drafts-meta">{d.variants.length} 版</span>
              <span className="drafts-meta">{timeOf(d.updatedAt)}</span>
            </button>
          </li>
        ))}
      </ul>

      {note && <div className="assets-note">{note}</div>}
      {error && <div className="dock-error">{error}</div>}

      {draft && draft.variants.length > 0 && (
        <>
          <div className="drafts-pick">
            <label>
              左
              <select value={leftV ?? ""} onChange={(e) => setLeftV(Number(e.target.value))}>
                {draft.variants.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                    {v.adopted ? " · 已采用" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              右
              <select value={rightV ?? ""} onChange={(e) => setRightV(Number(e.target.value))}>
                {draft.variants.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                    {v.adopted ? " · 已采用" : ""}
                  </option>
                ))}
              </select>
            </label>
            <span className="drafts-meta">
              +{stat.added} −{stat.removed}
            </span>
            <span className="drafts-spacer" />
            <button type="button" className="drafts-btn primary" onClick={() => void adopt()} disabled={busy || rightV === null}>
              采用 v{rightV ?? "?"}
            </button>
          </div>

          <div className="drafts-diff">
            <div className="drafts-diff-head">
              <span>v{leftV ?? "?"}</span>
              <span>v{rightV ?? "?"}</span>
            </div>
            {rows.map((row, i) => (
              <div className="drafts-diff-row" key={i}>
                <span className={`drafts-cell${row.left ? ` ${row.left.kind}` : " blank"}`}>
                  <span className="drafts-no">{row.left?.no ?? ""}</span>
                  <span className="drafts-line">{row.left?.text ?? ""}</span>
                </span>
                <span className={`drafts-cell${row.right ? ` ${row.right.kind}` : " blank"}`}>
                  <span className="drafts-no">{row.right?.no ?? ""}</span>
                  <span className="drafts-line">{row.right?.text ?? ""}</span>
                </span>
              </div>
            ))}
            {rows.length === 0 && <div className="dock-note">两版内容相同。</div>}
          </div>
        </>
      )}
    </div>
  );
}
