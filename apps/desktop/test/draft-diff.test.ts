import test from "node:test";
import assert from "node:assert/strict";

import { alignSideBySide, countRows, splitLines } from "../../renderer/src/draft-diff.ts";

/** 草稿并列对比（M4-04）：LCS 对齐、增删计数、退化分支。 */

test("完全相同时每行左右并列", () => {
  const rows = alignSideBySide("甲\n乙\n", "甲\n乙\n");
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.left?.kind === "same" && r.right?.kind === "same"));
});

test("改一行：旧行在左标 del，新行在右标 add", () => {
  const rows = alignSideBySide("甲\n乙\n丙", "甲\n乙改\n丙");
  assert.deepEqual(countRows(rows), { same: 2, added: 1, removed: 1 });
  const changed = rows.filter((r) => r.left?.kind === "del" || r.right?.kind === "add");
  assert.equal(changed.length, 2);
});

test("新增两行", () => {
  const rows = alignSideBySide("甲\n丙", "甲\n乙一\n乙二\n丙");
  assert.deepEqual(countRows(rows), { same: 2, added: 2, removed: 0 });
});

test("删除一行", () => {
  const rows = alignSideBySide("甲\n乙\n丙", "甲\n丙");
  assert.deepEqual(countRows(rows), { same: 2, added: 0, removed: 1 });
});

test("行号连续且各自独立", () => {
  const rows = alignSideBySide("a\nb", "a\nx\nb");
  const rightNos = rows.filter((r) => r.right).map((r) => r.right!.no);
  assert.deepEqual(rightNos, [1, 2, 3]);
});

test("空文本不造空行", () => {
  assert.deepEqual(splitLines(""), []);
  // 只有换行的文本 = 一个空行（和 git 的看法一致）
  assert.deepEqual(splitLines("\n"), [""]);
  assert.deepEqual(splitLines("a\n"), ["a"]);
  assert.deepEqual(alignSideBySide("", "a"), [{ right: { no: 1, text: "a", kind: "add" } }]);
});

test("CRLF 归一", () => {
  assert.deepEqual(splitLines("a\r\nb\r\n"), ["a", "b"]);
});
