import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { formatModes, parseModes, parseSkill, serializeSkill, skillId, parseSkillId } from "../src/main/skill-spec.ts";
import { scanAllSkills, scanBuiltinSkills, scanSkillFolder, toSkillInfo } from "../src/main/skill-index.ts";
import { loadSkillState, saveSkillState, withEnabled } from "../src/main/skill-state.ts";
import { isVisibleInMode, selectSkills, sameSkillSet, skillDirs } from "../src/main/skills-for-mode.ts";

/** M5-01/02/03/04：协议、扫描、启用状态、按模式选技能。 */

function root(prefix: string): string {
  return mkdtempSync(join(tmpdir(), `omcp-${prefix}-`));
}

function writeSkill(dir: string, frontmatter: string, body = "# 正文\n\n1. 做点什么\n"): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\n${frontmatter}\n---\n\n${body}`, "utf8");
  return dir;
}

/* ---------------- 协议 ---------------- */

test("frontmatter 解析：三个字段 + 正文", () => {
  const spec = parseSkill(
    "---\nname: desc-stats\ndescription: 分组描述统计\nmodes: research, office\n---\n\n# 标题\n",
    "desc-stats",
  );
  assert.deepEqual(spec.errors, []);
  assert.equal(spec.name, "desc-stats");
  assert.deepEqual(spec.modes, ["research", "office"]);
  assert.match(spec.body, /# 标题/);
});

test("modes 缺省 = 全模式；非法模式记 error", () => {
  assert.deepEqual(parseSkill("---\nname: a\ndescription: d\n---\n", "a").modes, []);
  const bad = parseSkill("---\nname: a\ndescription: d\nmodes: research, nope\n---\n", "a");
  assert.equal(bad.errors.some((e) => e.includes("nope")), true);
});

test("modes 支持方括号与各种分隔", () => {
  assert.deepEqual(parseModes("[research, office]").modes, ["research", "office"]);
  assert.deepEqual(parseModes("research;office").modes, ["research", "office"]);
  assert.deepEqual(parseModes("").modes, []);
  assert.equal(formatModes(["research", "office"]), "research, office");
});

test("校验：缺 name / 缺 description / 名称与目录不符 / 过长", () => {
  assert.equal(parseSkill("---\ndescription: d\n---\n", "a").errors.some((e) => e.includes("name")), true);
  assert.equal(parseSkill("---\nname: a\n---\n", "a").errors.some((e) => e.includes("description")), true);
  assert.equal(parseSkill("---\nname: b\ndescription: d\n---\n", "a").errors.some((e) => e.includes("目录名")), true);
  assert.equal(
    parseSkill(`---\nname: a\ndescription: ${"x".repeat(1100)}\n---\n`, "a").errors.some((e) => e.includes("1024")),
    true,
  );
  assert.equal(parseSkill("---\nname: A\ndescription: d\n---\n", "A").errors.some((e) => e.includes("小写")), true);
});

test("空正文只给 warning，不算错", () => {
  const spec = parseSkill("---\nname: a\ndescription: d\n---\n\n", "a");
  assert.deepEqual(spec.errors, []);
  assert.equal(spec.warnings.length, 1);
});

test("序列化保留未知字段，往返不丢", () => {
  const text = serializeSkill({
    name: "a",
    description: "d",
    modes: ["research"],
    extra: { license: "MIT" },
    body: "# 正文",
  });
  const back = parseSkill(text, "a");
  assert.deepEqual(back.errors, []);
  assert.equal(back.extra.license, "MIT");
  assert.match(back.body, /# 正文/);
});

test("id 编解码", () => {
  assert.equal(skillId("builtin", "x"), "builtin:x");
  assert.deepEqual(parseSkillId("project:a-b"), { source: "project", name: "a-b" });
  assert.equal(parseSkillId("nope:a"), null);
  assert.equal(parseSkillId("builtin:"), null);
});

/* ---------------- 扫描 ---------------- */

test("内置包：模式来自目录，只读", () => {
  const builtin = root("builtin");
  writeSkill(join(builtin, "research", "desc-stats"), "name: desc-stats\ndescription: d");
  writeSkill(join(builtin, "creative", "figure-layout"), "name: figure-layout\ndescription: d");
  const list = scanBuiltinSkills(builtin);
  assert.deepEqual(list.map((e) => `${e.source}:${e.modePack}:${e.name}`).sort(), [
    "builtin:creative:figure-layout",
    "builtin:research:desc-stats",
  ]);
  assert.ok(list.every((e) => e.readonly === true));
});

test("项目级与用户级：启用文件与展示路径", () => {
  const ws = root("ws");
  const project = join(ws, ".agents", "skills");
  writeSkill(join(project, "p1"), "name: p1\ndescription: d");
  const disabledDir = join(project, "p2");
  mkdirSync(disabledDir, { recursive: true });
  writeFileSync(join(disabledDir, "SKILL.md.disabled"), "---\nname: p2\ndescription: d\n---\n", "utf8");

  const entries = scanSkillFolder(project, "project", ws);
  assert.equal(entries.length, 2);
  const p1 = entries.find((e) => e.name === "p1")!;
  const p2 = entries.find((e) => e.name === "p2")!;
  assert.equal(p1.enabled, true);
  assert.equal(p2.enabled, false);
  assert.equal(p1.path, ".agents/skills/p1/SKILL.md");
  assert.equal(p2.path, ".agents/skills/p2/SKILL.md.disabled");
});

test("同名优先级 project > user > builtin，其余标 shadowed", () => {
  const builtin = root("builtin");
  const ws = root("ws");
  const user = root("user");
  writeSkill(join(builtin, "research", "dup"), "name: dup\ndescription: 内置");
  writeSkill(join(user, "dup"), "name: dup\ndescription: 用户");
  writeSkill(join(ws, ".agents", "skills", "dup"), "name: dup\ndescription: 项目");
  writeSkill(join(builtin, "research", "only"), "name: only\ndescription: 只有内置");

  const all = scanAllSkills({
    builtinRoot: builtin,
    projectRoot: join(ws, ".agents", "skills"),
    workspaceRoot: ws,
    userRoot: user,
  });
  const dups = all.filter((e) => e.name === "dup");
  assert.equal(dups.length, 3);
  const winner = dups.find((e) => !e.shadowed)!;
  assert.equal(winner.source, "project");
  assert.equal(dups.filter((e) => e.shadowed).length, 2);
});

test("toSkillInfo 不泄漏绝对路径", () => {
  const builtin = root("b");
  writeSkill(join(builtin, "research", "x"), "name: x\ndescription: d");
  const info = toSkillInfo(scanBuiltinSkills(builtin)[0]!);
  assert.equal("dirAbs" in info, false);
  assert.equal("fileAbs" in info, false);
  assert.equal(info.id, "builtin:x");
  assert.deepEqual(info.modes, ["research"]);
});

/* ---------------- 状态 ---------------- */

test("状态：只记停用，原子写，坏文件当空表", () => {
  const dir = root("ud");
  const empty = loadSkillState(dir);
  assert.deepEqual(empty.disabled, []);
  saveSkillState(dir, withEnabled(empty, "builtin:x", false));
  assert.deepEqual(loadSkillState(dir).disabled, ["builtin:x"]);
  saveSkillState(dir, withEnabled(loadSkillState(dir), "builtin:x", true));
  assert.deepEqual(loadSkillState(dir).disabled, []);

  writeFileSync(join(dir, "skills-state.json"), "{坏", "utf8");
  assert.deepEqual(loadSkillState(dir).disabled, []);
});

test("停用状态作用到扫描结果", () => {
  const builtin = root("b");
  writeSkill(join(builtin, "research", "x"), "name: x\ndescription: d");
  const disabled = new Set(["builtin:x"]);
  const list = scanBuiltinSkills(builtin, (id) => !disabled.has(id));
  assert.equal(list[0]!.enabled, false);
});

/* ---------------- 按模式选 ---------------- */

function fakeEntry(over: Record<string, unknown>) {
  return {
    id: "builtin:x",
    name: "x",
    description: "d",
    path: "builtin:research/x",
    enabled: true,
    errors: [],
    source: "builtin",
    modes: [],
    readonly: true,
    dirAbs: "/tmp/x",
    fileAbs: "/tmp/x/SKILL.md",
    spec: { name: "x", description: "d", modes: [], extra: {}, body: "", errors: [], warnings: [] },
    ...over,
  } as never;
}

test("按模式过滤：内置包 mode、项目 modes、空 = 全模式", () => {
  const entries = [
    fakeEntry({ id: "builtin:r", name: "r", modePack: "research", modes: ["research"] }),
    fakeEntry({ id: "builtin:c", name: "c", modePack: "creative", modes: ["creative"] }),
    fakeEntry({ id: "project:all", name: "all", source: "project", modes: [], dirAbs: "/tmp/all" }),
    fakeEntry({ id: "project:dev", name: "dev", source: "project", modes: ["developer"], dirAbs: "/tmp/dev" }),
  ];
  const creative = selectSkills(entries as never, { mode: "creative", trustProject: true });
  assert.deepEqual(creative.map((e) => e.name), ["all", "c"]);
  const research = selectSkills(entries as never, { mode: "research", trustProject: true });
  assert.deepEqual(research.map((e) => e.name), ["all", "r"]);
});

test("未信任项目时项目技能一律不加载", () => {
  const entries = [
    fakeEntry({ id: "builtin:r", name: "r", modePack: "research", modes: ["research"] }),
    fakeEntry({ id: "project:p", name: "p", source: "project", modes: [], dirAbs: "/tmp/p" }),
  ];
  const list = selectSkills(entries as never, { mode: "research", trustProject: false });
  assert.deepEqual(list.map((e) => e.name), ["r"]);
});

test("校验失败的、停用的、被遮蔽的都不选", () => {
  const entries = [
    fakeEntry({ id: "builtin:ok", name: "ok" }),
    fakeEntry({ id: "builtin:bad", name: "bad", errors: ["缺 description"] }),
    fakeEntry({ id: "builtin:off", name: "off", enabled: false }),
    fakeEntry({ id: "builtin:shadow", name: "shadow", shadowed: true }),
  ];
  assert.deepEqual(selectSkills(entries as never, { mode: "research", trustProject: true }).map((e) => e.name), ["ok"]);
});

test("技能集比较与目录输出", () => {
  const a = [fakeEntry({ id: "a", dirAbs: "/d/a" })];
  const b = [fakeEntry({ id: "a", dirAbs: "/d/a" })];
  const c = [fakeEntry({ id: "b", dirAbs: "/d/b" })];
  assert.equal(sameSkillSet(a as never, b as never), true);
  assert.equal(sameSkillSet(a as never, c as never), false);
  assert.deepEqual(skillDirs(a as never), ["/d/a"]);
});

test("isVisibleInMode：空 modes 表示全模式", () => {
  assert.equal(isVisibleInMode(fakeEntry({ modes: [] }) as never, "office"), true);
  assert.equal(isVisibleInMode(fakeEntry({ modes: ["office"] }) as never, "office"), true);
  assert.equal(isVisibleInMode(fakeEntry({ modes: ["office"] }) as never, "creative"), false);
});
