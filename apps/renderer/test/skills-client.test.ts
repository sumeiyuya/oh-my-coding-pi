import test from "node:test";
import assert from "node:assert/strict";

import { headModes, headValue, splitSkillText, validateDraft, visibleInMode } from "../src/skills-client.ts";

/** M5-07：技能编辑器的拆分与校验（与主进程规则一致）。 */

const sample = "---\nname: a\ndescription: 分组统计\nmodes: research, office\n---\n\n# 正文\n\n1. 做事\n";

test("拆分 frontmatter 与正文", () => {
  const { head, body } = splitSkillText(sample);
  assert.match(head, /name: a/);
  assert.match(body, /^# 正文/);
});

test("没有 frontmatter 时原样返回", () => {
  const { head, body } = splitSkillText("# 只有正文\n");
  assert.equal(head, "");
  assert.match(body, /只有正文/);
});

test("未闭合的 frontmatter 不吞内容", () => {
  const { body } = splitSkillText("---\nname: a\n没有结束");
  assert.match(body, /没有结束/);
});

test("取键与模式列表", () => {
  const { head } = splitSkillText(sample);
  assert.equal(headValue(head, "description"), "分组统计");
  assert.deepEqual(headModes(head), ["research", "office"]);
  assert.deepEqual(headModes(""), []);
});

test("校验：名称/描述/模式", () => {
  assert.equal(validateDraft({ name: "a", description: "写清什么时候用这个技能", modes: [], body: "x" }).errors.length, 0);
  assert.ok(validateDraft({ name: "A", description: "d", modes: [], body: "x" }).errors.length > 0);
  assert.ok(validateDraft({ name: "a", description: "", modes: [], body: "x" }).errors.length > 0);
  assert.ok(validateDraft({ name: "a", description: "d", modes: ["nope"], body: "x" }).errors.length > 0);
  assert.ok(validateDraft({ name: "b", description: "d", modes: [], body: "x" }, "a").errors.some((e) => e.includes("目录名")));
});

test("短描述与空正文只提示", () => {
  const res = validateDraft({ name: "a", description: "统计", modes: [], body: "  " });
  assert.equal(res.errors.length, 0);
  assert.equal(res.warnings.length, 2);
});

test("visibleInMode：停用/遮蔽/校验失败/项目未信任都不可见", () => {
  const base = { modes: [], source: "builtin", enabled: true, errors: [] };
  assert.equal(visibleInMode(base, "research", false), true);
  assert.equal(visibleInMode({ ...base, source: "project" }, "research", false), false);
  assert.equal(visibleInMode({ ...base, source: "project" }, "research", true), true);
  assert.equal(visibleInMode({ ...base, enabled: false }, "research", true), false);
  assert.equal(visibleInMode({ ...base, shadowed: true }, "research", true), false);
  assert.equal(visibleInMode({ ...base, errors: ["x"] }, "research", true), false);
  assert.equal(visibleInMode({ ...base, modes: ["office"] }, "research", true), false);
});
