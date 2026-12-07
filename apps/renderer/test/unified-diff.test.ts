import test from "node:test";
import assert from "node:assert/strict";

import { diffTitle, parseUnifiedDiff, summarizeDiff } from "../src/unified-diff.ts";

/** unified diff 解析（M2-03）：10 个真实形态的样本。 */

test("样本 1：单文件单 hunk，行号与增删正确", () => {
  const patch = `diff --git a/docs/a.md b/docs/a.md
index f34a2ab..c472ed7 100644
--- a/docs/a.md
+++ b/docs/a.md
@@ -85,3 +85,4 @@ 上下文说明
 原有第一行
+新增的一行
 原有第二行
`;
  const files = parseUnifiedDiff(patch);
  assert.equal(files.length, 1);
  const f = files[0]!;
  assert.equal(f.oldPath, "docs/a.md");
  assert.equal(f.newPath, "docs/a.md");
  assert.equal(f.added, 1);
  assert.equal(f.removed, 0);
  const hunk = f.hunks[0]!;
  assert.equal(hunk.oldStart, 85);
  assert.equal(hunk.newStart, 85);
  assert.deepEqual(
    hunk.lines.map((l) => [l.kind, l.oldLine, l.newLine]),
    [
      ["ctx", 85, 85],
      ["add", null, 86],
      ["ctx", 86, 87],
    ],
  );
});

test("样本 2：删除行只推进旧行号", () => {
  const patch = `diff --git a/x.ts b/x.ts
--- a/x.ts
+++ b/x.ts
@@ -10,3 +10,2 @@
 keep
-remove me
 keep2
`;
  const hunk = parseUnifiedDiff(patch)[0]!.hunks[0]!;
  assert.deepEqual(
    hunk.lines.map((l) => [l.kind, l.oldLine, l.newLine]),
    [
      ["ctx", 10, 10],
      ["del", 11, null],
      ["ctx", 12, 11],
    ],
  );
  assert.equal(parseUnifiedDiff(patch)[0]!.removed, 1);
});

test("样本 3：多文件", () => {
  const patch = `diff --git a/a.txt b/a.txt
--- a/a.txt
+++ b/a.txt
@@ -1,1 +1,1 @@
-old
+new
diff --git a/b.txt b/b.txt
--- a/b.txt
+++ b/b.txt
@@ -1,1 +1,1 @@
-x
+y
`;
  const files = parseUnifiedDiff(patch);
  assert.equal(files.length, 2);
  assert.deepEqual(summarizeDiff(files), { files: 2, added: 2, removed: 2 });
});

test("样本 4：新增文件（--- /dev/null）", () => {
  const patch = `diff --git a/new.ts b/new.ts
new file mode 100644
--- /dev/null
+++ b/new.ts
@@ -0,0 +1,2 @@
+line1
+line2
`;
  const f = parseUnifiedDiff(patch)[0]!;
  assert.equal(f.oldPath, "");
  assert.equal(f.newPath, "new.ts");
  assert.equal(f.added, 2);
  assert.equal(diffTitle(f), "new.ts");
});

test("样本 5：删除文件（+++ /dev/null）", () => {
  const patch = `diff --git a/gone.ts b/gone.ts
deleted file mode 100644
--- a/gone.ts
+++ /dev/null
@@ -1,1 +0,0 @@
-bye
`;
  const f = parseUnifiedDiff(patch)[0]!;
  assert.equal(f.oldPath, "gone.ts");
  assert.equal(f.newPath, "");
  assert.equal(diffTitle(f), "gone.ts");
  assert.equal(f.removed, 1);
});

test("样本 6：二进制文件不解析 hunk", () => {
  const patch = `diff --git a/public/a.bcmap b/public/a.bcmap
new file mode 100644
index 0000000..1234567
Binary files /dev/null and b/public/a.bcmap differ
`;
  const f = parseUnifiedDiff(patch)[0]!;
  assert.equal(f.binary, true);
  assert.equal(f.hunks.length, 0);
  assert.equal(f.newPath, "public/a.bcmap");
});

test("样本 7：重命名（相似度 + rename from/to）", () => {
  const patch = `diff --git a/old.ts b/new.ts
similarity index 96%
rename from old.ts
rename to new.ts
--- a/old.ts
+++ b/new.ts
@@ -1,1 +1,1 @@
-a
+b
`;
  const f = parseUnifiedDiff(patch)[0]!;
  assert.equal(f.oldPath, "old.ts");
  assert.equal(f.newPath, "new.ts");
  assert.equal(f.added, 1);
});

test("样本 8：多 hunk 的行号各自独立", () => {
  const patch = `diff --git a/m.ts b/m.ts
--- a/m.ts
+++ b/m.ts
@@ -1,1 +1,1 @@
-a
+b
@@ -100,1 +100,1 @@
-c
+d
`;
  const f = parseUnifiedDiff(patch)[0]!;
  assert.equal(f.hunks.length, 2);
  assert.equal(f.hunks[1]!.oldStart, 100);
  // 第一个 hunk 是删除行：只有旧行号
  assert.equal(f.hunks[1]!.lines[0]!.kind, "del");
  assert.equal(f.hunks[1]!.lines[0]!.oldLine, 100);
  assert.equal(f.hunks[1]!.lines[0]!.newLine, null);
  // 紧接着的新增行：只有新行号，且从 100 起
  assert.equal(f.hunks[1]!.lines[1]!.newLine, 100);
});

test("样本 9：没有结尾换行（\\ No newline at end of file）", () => {
  const patch = `diff --git a/n.txt b/n.txt
--- a/n.txt
+++ b/n.txt
@@ -1,1 +1,1 @@
-old
\\ No newline at end of file
+new
\\ No newline at end of file
`;
  const f = parseUnifiedDiff(patch)[0]!;
  const kinds = f.hunks[0]!.lines.map((l) => l.kind);
  assert.deepEqual(kinds, ["del", "note", "add", "note"]);
  assert.equal(f.hunks[0]!.lines[1]!.oldLine, null);
});

test("样本 10：空 patch 与非 diff 文本都返回空数组", () => {
  assert.deepEqual(parseUnifiedDiff(""), []);
  assert.deepEqual(parseUnifiedDiff("这只是一段普通文本\n没有 diff 头"), []);
});
