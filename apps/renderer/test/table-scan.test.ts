import test from "node:test";
import assert from "node:assert/strict";
import type { FileEntry } from "@oh-my-coding-pi/shared";

import { depthOf, displayName, isTableName, pickScanStep, sortTables } from "../src/table-scan.ts";

/** 数据源发现（M1-01）：只做目录筛选规则，IPC 循环在组件里。 */

function file(path: string, mtime?: string): FileEntry {
  return { name: path.split("/").pop()!, path, type: "file", size: 10, ...(mtime ? { mtime } : {}) };
}

function dir(path: string, symlink = false): FileEntry {
  return { name: path.split("/").pop()!, path, type: "dir", ...(symlink ? { symlink: true } : {}) };
}

test("只认 csv/tsv，大小写不敏感", () => {
  assert.equal(isTableName("a.csv"), true);
  assert.equal(isTableName("A.TSV"), true);
  assert.equal(isTableName("a.csv.bak"), false);
  assert.equal(isTableName("a.xlsx"), false);
  assert.equal(isTableName("csv"), false);
});

test("深度：根为 0，按 / 计数", () => {
  assert.equal(depthOf(""), 0);
  assert.equal(depthOf("data"), 1);
  assert.equal(depthOf("data/raw"), 2);
  assert.equal(depthOf("/data/raw/"), 2);
});

test("挑文件与目录：表文件收下，目录到上限就不再下探", () => {
  const entries = [dir("data"), dir("analysis"), file("top.csv"), file("notes.md")];
  const step = pickScanStep(entries, "", 2);
  assert.deepEqual(
    step.files.map((f) => f.path),
    ["top.csv"],
  );
  assert.deepEqual(step.dirs, ["data", "analysis"]);

  // 已在第 2 层，再下一层就是 3，超过 maxDepth=2 → 不再列子目录
  const deep = pickScanStep([dir("data/raw/nested")], "data/raw", 2);
  assert.deepEqual(deep.dirs, []);
});

test("符号链接目录不下探", () => {
  const step = pickScanStep([dir("linked", true)], "", 3);
  assert.deepEqual(step.dirs, []);
});

test("排序：修改时间倒序，缺时间的排最后", () => {
  const list = [
    file("a.csv", "2026-01-01T00:00:00Z"),
    file("b.csv", "2026-03-01T00:00:00Z"),
    file("c.csv"),
  ];
  assert.deepEqual(
    sortTables(list).map((f) => f.path),
    ["b.csv", "a.csv", "c.csv"],
  );
});

test("展示名带目录，避免同名文件分不清", () => {
  assert.equal(displayName(file("data/raw/ch4.csv")), "ch4.csv · data/raw");
  assert.equal(displayName(file("ch4.csv")), "ch4.csv");
});
