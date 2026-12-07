import test from "node:test";
import assert from "node:assert/strict";

import { buildCommitDraft, draftSubject, groupByDir } from "../src/commit-draft.ts";
import type { GitChange } from "@oh-my-coding-pi/shared";

/** 提交 / PR 草稿（M2-08）：只生成文本，不执行 git 写操作。 */

const mod = (path: string): GitChange => ({ path, staged: " ", unstaged: "M" });
const add = (path: string): GitChange => ({ path, staged: "?", unstaged: "?" });

test("全是新增 → feat；全是删除 → chore；混合 → chore", () => {
  assert.match(draftSubject([add("a.ts"), add("b.ts")]), /^feat/);
  assert.match(draftSubject([{ path: "x.ts", staged: "D", unstaged: " " }]), /^chore/);
  assert.match(draftSubject([add("a.ts"), mod("b.ts")]), /^chore/);
});

test("同一顶层目录时带 scope", () => {
  assert.equal(draftSubject([mod("apps/a.ts"), mod("apps/b.ts")]), "chore(apps): 更新 2 个文件");
});

test("按目录分组并排序", () => {
  const groups = groupByDir([mod("b/z.ts"), mod("a/y.ts"), mod("b/a.ts")]);
  assert.deepEqual(groups.map((g) => g.dir), ["a", "b"]);
  assert.deepEqual(groups[1]!.files.map((f) => f.path), ["b/a.ts", "b/z.ts"]);
});

test("正文列出文件，验证一栏留占位", () => {
  const draft = buildCommitDraft({ branch: "main", changes: [mod("apps/x.ts")] });
  assert.match(draft.body, /### apps/);
  assert.match(draft.body, /修改 `apps\/x\.ts`/);
  assert.match(draft.body, /【待填】/);
});

test("有测试摘要时写进验证一栏", () => {
  const draft = buildCommitDraft({ branch: "main", changes: [mod("a.ts")], tests: "584 通过" });
  assert.match(draft.body, /584 通过/);
  assert.ok(!draft.body.includes("【待填】"));
});

test("PR 描述带分支、改动清单与相关提交", () => {
  const draft = buildCommitDraft({
    branch: "feat/m2",
    changes: [mod("a.ts")],
    recent: [{ hash: "abc1234", author: "w", date: "2026-12-07", subject: "上一个提交" }],
  });
  assert.match(draft.pr, /feat\/m2/);
  assert.match(draft.pr, /## 改动清单/);
  assert.match(draft.pr, /abc1234/);
});

test("没有变更时也不崩", () => {
  const draft = buildCommitDraft({ branch: null, changes: [] });
  assert.equal(draft.subject, "chore: 无改动");
  assert.match(draft.body, /没有变更/);
});
