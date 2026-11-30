import test from "node:test";
import assert from "node:assert/strict";

import { parseDelimited } from "../src/delimited.ts";
import { isMissing, quantile, tableStats } from "../src/column-stats.ts";

/** 列统计（M1-01）：口径见 column-stats.ts 顶部注释。 */

function statsOf(csv: string, hasHeader = true) {
  return tableStats(parseDelimited(csv, ","), hasHeader);
}

test("数值列：min/max/mean/median/sd 与样本标准差一致", () => {
  const s = statsOf("a,b,c\n1,x,\n2,y,\n3,z,");
  assert.equal(s.rows, 3);

  const a = s.columns[0]!;
  assert.equal(a.name, "a");
  assert.equal(a.kind, "numeric");
  assert.equal(a.filled, 3);
  assert.equal(a.missing, 0);
  assert.equal(a.unique, 3);
  assert.deepEqual(a.numeric, { min: 1, max: 3, mean: 2, sd: 1, median: 2, q1: 1.5, q3: 2.5 });
});

test("空单元格与 NA/null/NaN 都算缺失，不影响其余数值", () => {
  const s = statsOf("x\n1\nNA\n3\nnull\n\nNaN");
  const x = s.columns[0]!;
  assert.equal(x.total, 6);
  assert.equal(x.filled, 2);
  assert.equal(x.missing, 4);
  assert.equal(x.missingRate, 4 / 6);
  assert.equal(x.kind, "numeric");
  assert.deepEqual(x.numeric, { min: 1, max: 3, mean: 2, sd: Math.SQRT2, median: 2, q1: 1.5, q3: 2.5 });
});

test("混进一个非数值就判文本，并记下混进来几个", () => {
  const s = statsOf("x\n1\nabc\n3");
  const x = s.columns[0]!;
  assert.equal(x.kind, "text");
  assert.equal(x.numeric, null);
  assert.equal(x.offType, 1);
  assert.deepEqual(x.top, [
    { value: "1", count: 1 },
    { value: "abc", count: 1 },
    { value: "3", count: 1 },
  ]);
});

test("全空列判 empty，不产生 NaN 统计", () => {
  const s = statsOf("a,b\n1,\n2,\n");
  const b = s.columns[1]!;
  assert.equal(b.kind, "empty");
  assert.equal(b.filled, 0);
  assert.equal(b.unique, 0);
  assert.equal(b.numeric, null);
  assert.equal(b.missingRate, 1);
});

test("日期列识别，文本频次按数量降序", () => {
  const s = statsOf("d,g\n2024-01-01,A\n2024/01/02,A\n2024-01-03,B");
  const d = s.columns[0]!;
  assert.equal(d.kind, "date");
  const g = s.columns[1]!;
  assert.equal(g.kind, "text");
  assert.deepEqual(g.top, [
    { value: "A", count: 2 },
    { value: "B", count: 1 },
  ]);
});

test("quantile 用 R type 7 线性插值", () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.75), 4);
  assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([1, 2, 3, 4], 0.75), 3.25);
  assert.equal(quantile([7], 0.9), 7);
});

test("单行：sd 为 0，三个分位都等于该值", () => {
  const s = statsOf("x\n2.5");
  const n = s.columns[0]!.numeric!;
  assert.equal(n.sd, 0);
  assert.equal(n.q1, 2.5);
  assert.equal(n.median, 2.5);
  assert.equal(n.q3, 2.5);
});

test("表头为空或重名时回退，不出现两个同名列", () => {
  const s = statsOf(",a,a\n1,2,3");
  assert.deepEqual(
    s.columns.map((c) => c.name),
    ["第 1 列", "a", "a#2"],
  );
});

test("只有表头：rows 为 0，列仍列出但缺失去向为 0", () => {
  const s = statsOf("a,b");
  assert.equal(s.rows, 0);
  assert.equal(s.columns.length, 2);
  assert.equal(s.columns[0]!.kind, "empty");
  assert.equal(s.columns[0]!.missingRate, 0);
});

test("hasHeader=false 时第一行也算数据，列名回退", () => {
  const s = statsOf("1,2\n3,4", false);
  assert.equal(s.rows, 2);
  assert.deepEqual(
    s.columns.map((c) => c.name),
    ["第 1 列", "第 2 列"],
  );
  assert.equal(s.columns[0]!.numeric!.mean, 2);
});

test("截断在 TableStats 上显式暴露", () => {
  const lines = ["x", ...Array.from({ length: 250 }, (_, i) => String(i + 1))];
  const t = parseDelimited(lines.join("\n"), ",");
  const s = tableStats(t);
  assert.equal(s.truncated, true);
  assert.equal(s.rows, 199);
  assert.equal(s.totalRows, 251);
});

test("混合判定：纯文本列不算混合，真混杂才报", () => {
  const pure = statsOf("x\nabc\ndef\nghi").columns[0]!;
  assert.equal(pure.kind, "text");
  assert.equal(pure.offType, 3);
  assert.equal(pure.mixed, false, "全列都不是数字，是纯文本，不该报警");

  const messy = statsOf("x\n1\nabc\n3").columns[0]!;
  assert.equal(messy.mixed, true);

  const num = statsOf("x\n1\n2").columns[0]!;
  assert.equal(num.mixed, false);
});

test("isMissing 大小写与空白不敏感", () => {
  for (const v of ["", " ", "NA", "na", "N/A", " null ", "NaN"]) assert.equal(isMissing(v), true);
  for (const v of ["0", "Inf", "NAN值", "n"]) assert.equal(isMissing(v), false);
});
