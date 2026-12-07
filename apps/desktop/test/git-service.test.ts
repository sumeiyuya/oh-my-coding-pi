import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  gitStatus,
  isAllowedGitSubcommand,
  parseStatusPorcelain,
  summarizeChanges,
} from "../src/main/git-service.ts";

/** 只读 git（M2-01）：白名单 + porcelain 解析。 */

test("白名单只放读命令，写命令一律拒绝", () => {
  for (const ok of ["status", "diff", "log", "rev-parse", "branch", "show", "ls-files"]) {
    assert.equal(isAllowedGitSubcommand(ok), true, ok);
  }
  for (const bad of ["add", "commit", "push", "checkout", "reset", "clean", "config", ""]) {
    assert.equal(isAllowedGitSubcommand(bad), false, bad);
  }
});

test("porcelain：普通变更、未跟踪、ahead/behind", () => {
  const raw = ["## main...origin/main [ahead 1, behind 2]", " M src/a.ts", "?? new.txt", "A  staged.ts", ""].join("\0");
  const st = parseStatusPorcelain(raw);
  assert.equal(st.branch, "main");
  assert.equal(st.upstream, "origin/main");
  assert.equal(st.ahead, 1);
  assert.equal(st.behind, 2);
  assert.deepEqual(
    st.changes.map((c) => [c.path, c.staged, c.unstaged]),
    [
      ["src/a.ts", " ", "M"],
      ["new.txt", "?", "?"],
      ["staged.ts", "A", " "],
    ],
  );
});

test("porcelain：重命名带原路径，且不把原路径当成第二条变更", () => {
  const raw = ["## main", "R  new.ts", "old.ts", ""].join("\0");
  const st = parseStatusPorcelain(raw);
  assert.equal(st.changes.length, 1);
  assert.equal(st.changes[0]!.path, "new.ts");
  assert.equal(st.changes[0]!.from, "old.ts");
  assert.equal(st.upstream, null);
});

test("porcelain：没有提交、游离 HEAD", () => {
  assert.equal(parseStatusPorcelain("## No commits yet on main\0").branch, "main");
  assert.equal(parseStatusPorcelain("## HEAD (no branch)\0").branch, null);
});

test("汇总口径：暂存/未暂存/未跟踪分开数", () => {
  const st = parseStatusPorcelain(["## main", "MM a.ts", " M b.ts", "?? c.txt", ""].join("\0"));
  assert.deepEqual(summarizeChanges(st.changes), { total: 3, staged: 1, unstaged: 2, untracked: 1 });
});

test("真实仓库：git init 后能读出未跟踪文件", async () => {
  const root = mkdtempSync(join(tmpdir(), "omcp-git-"));
  execFileSync("git", ["init"], { cwd: root, stdio: "ignore" });
  writeFileSync(join(root, "a.txt"), "x", "utf8");

  const st = await gitStatus(root);
  assert.equal(st.isRepo, true);
  assert.ok(st.changes.some((c) => c.path === "a.txt" && c.staged === "?"));
});

test("非 git 目录：返回 isRepo=false，不报错", async () => {
  const root = mkdtempSync(join(tmpdir(), "omcp-nogit-"));
  const st = await gitStatus(root);
  assert.equal(st.isRepo, false);
  assert.deepEqual(st.changes, []);
});
