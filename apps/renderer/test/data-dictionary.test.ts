import test from "node:test";
import assert from "node:assert/strict";

import { parseDelimited } from "../src/delimited.ts";
import { tableStats } from "../src/column-stats.ts";
import { buildDictionary, dictionaryFileName } from "../src/data-dictionary.ts";

/** 数据字典导出（M1-08）：只把面板已算好的统计写成 Markdown。 */

function dictOf(csv: string, source = "data/raw/ch4.csv", at = new Date("2026-12-02T10:05:00")) {
  const stats = tableStats(parseDelimited(csv, ","));
  return buildDictionary(stats, { source, exportedAt: at });
}

test("表头与规模行来自 stats，不是重新读文件", () => {
  const md = dictOf("a,b\n1,x\n2,y\n3,z");
  assert.match(md, /^# 数据字典：ch4\.csv/);
  assert.match(md, /来源：`data\/raw\/ch4\.csv`/);
  assert.match(md, /规模：3 行 × 2 列/);
  assert.match(md, /导出时间：2026-12-02 10:05/);
});

test("数值列给范围与中心，单位列留空", () => {
  const md = dictOf("ec\n0.4\n31.2\n15.8");
  const row = md.split("\n").find((l) => l.startsWith("| ec "));
  assert.ok(row, "应该有 ec 这一行");
  assert.match(row!, /\| 数值 \| — \|/);
  assert.match(row!, /0\.4 ~ 31\.2/);
  assert.match(row!, /中位数/);
});

test("文本列给前三个高频值", () => {
  const md = dictOf("g\nA\nA\nB\nC");
  const row = md.split("\n").find((l) => l.startsWith("| g "));
  assert.ok(row);
  assert.match(row!, /A×2/);
});

test("全空列写「整列没有值」", () => {
  const md = dictOf("a,b\n1,\n2,");
  const row = md.split("\n").find((l) => l.startsWith("| b "));
  assert.ok(row);
  assert.match(row!, /整列没有值/);
  assert.match(row!, /全空/);
});

test("截断时在统计范围里写明", () => {
  const lines = ["x", ...Array.from({ length: 250 }, (_, i) => String(i + 1))];
  const md = dictOf(lines.join("\n"));
  assert.match(md, /已截断/);
});

test("单元格里的竖线与换行不会破坏表格", () => {
  const md = dictOf('x\n"a|b"\n"c\nd"');
  const row = md.split("\n").find((l) => l.startsWith("| x "));
  assert.ok(row);
  assert.ok(row!.includes("a\\|b"), `竖线应被转义：${row}`);
});

test("文件名：扩展名换成 .dict.md", () => {
  assert.equal(dictionaryFileName("data/raw/ch4.csv"), "ch4.dict.md");
  assert.equal(dictionaryFileName("results/tables/a.tsv"), "a.dict.md");
  assert.equal(dictionaryFileName("noext"), "noext.dict.md");
});
