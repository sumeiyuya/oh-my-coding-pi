import type { GitChange, GitCommit } from "@oh-my-coding-pi/shared";

/**
 * 提交 / PR 草稿（M2-08）。
 *
 * 只生成文本，不执行任何 git 写操作、不联网。用户自己复制去用。
 *
 * 口径：
 * - 标题按变更形态推断（全是新增 → feat；全是删除 → chore；混合 → chore）；
 * - 正文按目录分组列文件，不猜每个文件改了什么；
 * - 「验证」一栏留占位，让写的人自己填，不编造测试结果。
 */

export interface CommitDraftInput {
  branch: string | null;
  changes: GitChange[];
  /** 最近几条提交，用来给 PR 描述提供上下文（可选） */
  recent?: GitCommit[];
  /** 已知的测试摘要（可选），例如 "584 通过 · 0 失败" */
  tests?: string | null;
}

export interface CommitDraft {
  subject: string;
  body: string;
  pr: string;
}

const STATE_WORD: Record<string, string> = {
  M: "修改",
  A: "新增",
  D: "删除",
  R: "重命名",
  C: "复制",
  U: "冲突",
  "?": "新增",
  "!": "忽略",
};

function stateOf(c: GitChange): string {
  return c.unstaged !== " " ? c.unstaged : c.staged;
}

function topDir(path: string): string {
  const idx = path.indexOf("/");
  return idx > 0 ? path.slice(0, idx) : "(根目录)";
}

/** 按目录分组，组内按路径排序。 */
export function groupByDir(changes: GitChange[]): Array<{ dir: string; files: GitChange[] }> {
  const map = new Map<string, GitChange[]>();
  for (const c of changes) {
    const dir = topDir(c.path);
    const list = map.get(dir) ?? [];
    list.push(c);
    map.set(dir, list);
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dir, files]) => ({ dir, files: [...files].sort((a, b) => a.path.localeCompare(b.path)) }));
}

/** 标题：按变更形态给一个保守的动词，不假装知道具体改了什么。 */
export function draftSubject(changes: GitChange[]): string {
  if (changes.length === 0) return "chore: 无改动";
  const states = changes.map(stateOf);
  const allAdd = states.every((s) => s === "A" || s === "?");
  const allDel = states.every((s) => s === "D");
  const prefix = allAdd ? "feat" : allDel ? "chore" : "chore";
  const verb = allAdd ? "新增" : allDel ? "删除" : "更新";
  const dirs = new Set(changes.map((c) => topDir(c.path)));
  const scope = dirs.size === 1 ? `(${[...dirs][0]})` : "";
  return `${prefix}${scope}: ${verb} ${changes.length} 个文件`;
}

function changeLines(changes: GitChange[]): string[] {
  const out: string[] = [];
  for (const { dir, files } of groupByDir(changes)) {
    out.push(`### ${dir}`);
    for (const f of files) {
      const word = STATE_WORD[stateOf(f)] ?? "改动";
      out.push(`- ${word} \`${f.from ? `${f.from} → ${f.path}` : f.path}\``);
    }
    out.push("");
  }
  return out;
}

export function buildCommitDraft(input: CommitDraftInput): CommitDraft {
  const subject = draftSubject(input.changes);
  const lines = changeLines(input.changes);

  const body = [
    "## 改动",
    ...(lines.length > 0 ? lines : ["- （没有变更）"]),
    "## 验证",
    input.tests ? `- ${input.tests}` : "- 【待填】",
    "",
  ].join("\n");

  const pr = [
    `## 这个 PR 做了什么`,
    "",
    `分支 \`${input.branch ?? "(未知)"}\`，共 ${input.changes.length} 个文件变更。`,
    "",
    "## 改动清单",
    ...(lines.length > 0 ? lines : ["- （没有变更）"]),
    "## 怎么验证",
    input.tests ? `- ${input.tests}` : "- 【待填】",
    "",
    ...(input.recent && input.recent.length > 0
      ? ["## 相关提交", ...input.recent.slice(0, 5).map((c) => `- \`${c.hash}\` ${c.subject}`), ""]
      : []),
  ].join("\n");

  return { subject, body, pr };
}
