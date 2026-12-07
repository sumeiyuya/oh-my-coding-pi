import test from "node:test";
import assert from "node:assert/strict";

import { docToMarkdown, parseDocCard } from "../src/doc-card.ts";

/** 文档卡协议（M3-01）：校验从严，回落从宽。 */

const good = JSON.stringify({
  title: "第 4 章周报",
  source: "results/tables/ch4_flux.csv",
  date: "2026-12-07",
  sections: [
    { heading: "本周进展", bullets: ["跑完 OLS", "图已出"] },
    { heading: "数据", paragraphs: ["n = 8，R² = 0.935"], table: { headers: ["组", "EC"], rows: [["CK", "0.4"], ["HS", "31.2"]] } },
  ],
});

test("合法文档卡：标题 / 来源 / 小节 / 表格都解析出来", () => {
  const r = parseDocCard(good);
  assert.ok(r.ok);
  assert.equal(r.card.title, "第 4 章周报");
  assert.equal(r.card.source, "results/tables/ch4_flux.csv");
  assert.equal(r.card.date, "2026-12-07");
  assert.equal(r.card.sections.length, 2);
  assert.deepEqual(r.card.sections[0]!.bullets, ["跑完 OLS", "图已出"]);
  assert.deepEqual(r.card.sections[1]!.table?.headers, ["组", "EC"]);
});

test("坏 JSON：返回错误，不抛", () => {
  const r = parseDocCard("{不是 json");
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /不是合法 JSON/);
});

test("缺 title / sections 不是数组 / 全空小节都算不合法", () => {
  assert.equal(parseDocCard(JSON.stringify({ sections: [] })).ok, false);
  assert.equal(parseDocCard(JSON.stringify({ title: "x", sections: "no" })).ok, false);
  assert.equal(parseDocCard(JSON.stringify({ title: "x", sections: [{}] })).ok, false);
});

test("多余字段与非字符串项被忽略，不报错", () => {
  const r = parseDocCard(
    JSON.stringify({
      title: "T",
      extra: 1,
      sections: [{ heading: "H", bullets: ["a", 42, "", "b"] }],
    }),
  );
  assert.ok(r.ok);
  assert.deepEqual(r.card.sections[0]!.bullets, ["a", "b"]);
});

test("docToMarkdown：标题、来源、小节、表格都还原", () => {
  const r = parseDocCard(good);
  assert.ok(r.ok);
  const md = docToMarkdown(r.card);
  assert.match(md, /^# 第 4 章周报/);
  assert.match(md, /来源：results\/tables\/ch4_flux\.csv/);
  assert.match(md, /## 本周进展/);
  assert.match(md, /- 跑完 OLS/);
  assert.match(md, /\| 组 \| EC \|/);
  assert.match(md, /\| CK \| 0\.4 \|/);
});

test("空字符串与空白不算有效内容", () => {
  const r = parseDocCard(JSON.stringify({ title: "   ", sections: [{ heading: "H" }] }));
  assert.equal(r.ok, false);
});
