import { useCallback, useEffect, useState } from "react";
import type { GitChange, GitCommit, GitDiffResult, GitStatus } from "@oh-my-coding-pi/shared";

import { buildCommitDraft, type CommitDraft } from "./commit-draft";
import { copyText } from "./clipboard";

import DiffView from "./DiffView";
import { parseUnifiedDiff } from "./unified-diff";

/**
 * 变更面板（M2-02）。
 *
 * 只读：分支、ahead/behind、工作树变更；点一个文件看它的 diff。
 * 所有 git 命令都在主进程的白名单里，这里只负责展示。
 */

const STATE_LABEL: Record<string, string> = {
  M: "改",
  A: "增",
  D: "删",
  R: "改",
  C: "复",
  U: "冲",
  "?": "新",
  "!": "忽",
};

function changeState(c: GitChange): string {
  // 工作区状态优先显示：用户更关心“还没暂存的那部分”
  const y = c.unstaged !== " " ? c.unstaged : c.staged;
  return y === " " ? "M" : y;
}

function stateClass(state: string): string {
  if (state === "D") return "del";
  if (state === "A" || state === "?") return "add";
  if (state === "U") return "conflict";
  return "mod";
}

export default function ChangesPane({ active }: { active: boolean }) {
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<GitChange | null>(null);
  const [diff, setDiff] = useState<GitDiffResult | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);
  // M2-08：草稿只生成文本，不执行任何 git 写操作
  const [draft, setDraft] = useState<CommitDraft | null>(null);
  const [draftTab, setDraftTab] = useState<"commit" | "pr">("commit");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = (await window.api.gitStatus()) as GitStatus | null;
      if (!res) {
        setError("没有打开工作区");
        setStatus(null);
        return;
      }
      setStatus(res);
      if (res.error && !res.isRepo) setError(res.error);
    } catch (err) {
      setError((err as Error).message);
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const open = useCallback(async (change: GitChange) => {
    setSelected(change);
    setDiff(null);
    setDiffBusy(true);
    try {
      const res = (await window.api.gitDiff({ path: change.path })) as GitDiffResult;
      setDiff(res);
    } catch (err) {
      setDiff({ ok: false, patch: "", error: (err as Error).message });
    } finally {
      setDiffBusy(false);
    }
  }, []);

  const makeDraft = useCallback(async () => {
    if (!status?.isRepo) return;
    const recent = (await window.api.gitLog(5).catch(() => [])) as GitCommit[];
    setDraft(buildCommitDraft({ branch: status.branch, changes: status.changes, recent }));
    setCopied("");
  }, [status]);

  const copyDraft = useCallback(async (text: string, what: string) => {
    await copyText(text);
    setCopied(`已复制${what}`);
    setTimeout(() => setCopied(""), 2000);
  }, []);

  if (selected) {
    return (
      <div className="chg">
        <div className="chg-head">
          <button type="button" className="chg-back" onClick={() => setSelected(null)} title="返回变更列表">
            ← 列表
          </button>
          <span className="chg-name" title={selected.path}>
            {selected.from ? `${selected.from} → ${selected.path}` : selected.path}
          </span>
        </div>
        <div className="chg-body">
          {diffBusy && <div className="dock-note">读取 diff…</div>}
          {!diffBusy && diff?.error && <div className="dock-error">{diff.error}</div>}
          {!diffBusy && diff && !diff.error && diff.patch.trim() === "" && (
            <div className="dock-note">这个文件没有可显示的 diff（可能是未跟踪文件或二进制文件）。</div>
          )}
          {!diffBusy && diff && diff.patch.trim() !== "" && (
            <>
              <DiffView files={parseUnifiedDiff(diff.patch)} />
              {diff.truncated && <div className="dock-note">diff 太长，只显示了一部分。</div>}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="chg">
      <div className="chg-head">
        <span className="chg-branch" title={status?.branch ?? ""}>
          {status?.isRepo ? (status.branch ?? "游离 HEAD") : "非 git 仓库"}
        </span>
        {status?.isRepo && (status.ahead > 0 || status.behind > 0) && (
          <span className="chg-sync">
            {status.ahead > 0 && `↑${status.ahead}`}
            {status.behind > 0 && `↓${status.behind}`}
          </span>
        )}
        <span className="chg-spacer" />
        <button
          type="button"
          className="chg-btn"
          onClick={() => void makeDraft()}
          disabled={!status?.isRepo || status.changes.length === 0}
          title="根据当前变更生成提交信息与 PR 描述（只生成文本，不执行）"
        >
          草稿
        </button>
        <button type="button" className="chg-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "读取中…" : "刷新"}
        </button>
      </div>

      {error && <div className="dock-error">{error}</div>}

      {status && !status.isRepo && !error && (
        <div className="dock-empty">
          <b>这个工作区不是 git 仓库</b>
          <p>在项目根执行 git init 之后，这里会显示分支与变更。</p>
        </div>
      )}

      {status?.isRepo && status.changes.length === 0 && (
        <div className="dock-empty">
          <b>工作树干净</b>
          <p>没有未提交的改动。</p>
        </div>
      )}

      {draft && (
        <div className="chg-draft">
          <div className="chg-draft-head">
            <span className="chg-draft-tab">
              <button
                type="button"
                className={draftTab === "commit" ? "on" : ""}
                onClick={() => setDraftTab("commit")}
              >
                提交信息
              </button>
              <button
                type="button"
                className={draftTab === "pr" ? "on" : ""}
                onClick={() => setDraftTab("pr")}
              >
                PR 描述
              </button>
            </span>
            <span className="chg-draft-spacer" />
            {copied && <span className="chg-draft-copied">{copied}</span>}
            <button
              type="button"
              className="chg-btn"
              onClick={() =>
                void copyDraft(
                  draftTab === "commit" ? `${draft.subject}

${draft.body}` : draft.pr,
                  draftTab === "commit" ? "提交信息" : "PR 描述",
                )
              }
            >
              复制
            </button>
            <button type="button" className="chg-btn" onClick={() => setDraft(null)}>
              收起
            </button>
          </div>
          <pre className="chg-draft-body">
            {draftTab === "commit" ? `${draft.subject}

${draft.body}` : draft.pr}
          </pre>
        </div>
      )}

      {status?.isRepo && status.changes.length > 0 && (
        <ul className="chg-list">
          {status.changes.map((c) => {
            const state = changeState(c);
            return (
              <li key={`${c.staged}${c.unstaged}:${c.path}`}>
                <button type="button" className="chg-row" title={c.path} onClick={() => void open(c)}>
                  <span className={`chg-state ${stateClass(state)}`}>{STATE_LABEL[state] ?? state}</span>
                  <span className="chg-path">
                    {c.from ? (
                      <>
                        <span className="chg-from">{c.from}</span> → {c.path}
                      </>
                    ) : (
                      c.path
                    )}
                  </span>
                  {c.staged !== " " && c.unstaged !== " " && <span className="chg-part">部分暂存</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {status?.isRepo && status.changes.length > 0 && (
        <div className="dock-note">
          共 {status.changes.length} 个变更。这里只读，提交与推送请用你的 git 工具。
        </div>
      )}
    </div>
  );
}
