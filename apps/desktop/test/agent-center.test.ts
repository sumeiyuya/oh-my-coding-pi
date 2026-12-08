import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agentId, parseAgent, parseAgentId, serializeAgent } from "../src/main/agent-spec.ts";
import { scanAgentFolder, scanAllAgents, scanBuiltinAgents, toAgentInfo } from "../src/main/agent-index.ts";
import { canRunAgent, isVisibleInMode, selectAgents, toolsForAgent } from "../src/main/agents-for-mode.ts";

/** M6-01～M6-04：子代理协议、多来源、按模式、工具交集。 */

function root(p: string): string {
  return mkdtempSync(join(tmpdir(), `omcp-${p}-`));
}

function writeAgent(file: string, front: string, body = "你是某个子代理。\n"): string {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `---\n${front}\n---\n\n${body}`, "utf8");
  return file;
}

/* ---------------- 协议 ---------------- */

test("解析：四个字段 + 正文", () => {
  const spec = parseAgent(
    "---\nname: code-reviewer\ndescription: 审 diff\ntools: read, grep\nmodes: developer\n---\n\n你是审查者。\n",
    "code-reviewer",
  );
  assert.deepEqual(spec.errors, []);
  assert.deepEqual(spec.tools, ["read", "grep"]);
  assert.deepEqual(spec.modes, ["developer"]);
  assert.equal(spec.model, "inherit");
  assert.match(spec.prompt, /审查者/);
});

test("校验：缺正文是 error；名称/文件名不符是 error", () => {
  assert.equal(parseAgent("---\nname: a\ndescription: d\n---\n\n", "a").errors.some((e) => e.includes("正文")), true);
  assert.equal(parseAgent("---\nname: b\ndescription: d\n---\n\nx\n", "a").errors.some((e) => e.includes("文件名")), true);
  assert.equal(parseAgent("---\ndescription: d\n---\n\nx\n", "a").errors.some((e) => e.includes("name")), true);
  assert.equal(parseAgent("---\nname: a\ndescription: d\n---\n\nx\n", "a").errors.length, 0);
});

test("model 与 modes 的宽容处理", () => {
  assert.equal(parseAgent("---\nname: a\ndescription: d\nmodel: deepseek/deepseek-flash\n---\n\nx\n", "a").errors.length, 0);
  assert.equal(parseAgent("---\nname: a\ndescription: d\nmodes: nope\n---\n\nx\n", "a").errors.some((e) => e.includes("nope")), true);
  assert.equal(parseAgent("---\nname: a\ndescription: d\n---\n\nx\n", "a").modes.length, 0);
});

test("序列化往返保留未知字段", () => {
  const text = serializeAgent({
    name: "a",
    description: "d",
    tools: ["read"],
    model: "inherit",
    modes: ["developer"],
    prompt: "你是 a。",
    extra: { license: "MIT" },
  });
  const back = parseAgent(text, "a");
  assert.deepEqual(back.errors, []);
  assert.equal(back.extra.license, "MIT");
  assert.deepEqual(back.tools, ["read"]);
});

test("id 编解码", () => {
  assert.equal(agentId("builtin", "x"), "builtin:x");
  assert.deepEqual(parseAgentId("project:a-b"), { source: "project", name: "a-b" });
  assert.equal(parseAgentId("nope:a"), null);
});

/* ---------------- 扫描 ---------------- */

test("内置：模式来自目录，只读", () => {
  const base = root("agents");
  writeAgent(join(base, "research", "lit.md"), "name: lit\ndescription: d");
  writeAgent(join(base, "creative", "copy.md"), "name: copy\ndescription: d");
  const list = scanBuiltinAgents(base);
  assert.equal(list.length, 2);
  assert.ok(list.every((e) => e.readonly));
  assert.deepEqual(list.map((e) => e.modePack).sort(), ["creative", "research"]);
});

test("停用文件与展示路径", () => {
  const ws = root("ws");
  const dir = join(ws, ".omcp", "agents");
  writeAgent(join(dir, "a.md"), "name: a\ndescription: d");
  writeAgent(join(dir, "b.md.disabled"), "name: b\ndescription: d");
  const list = scanAgentFolder(dir, "project", ws);
  assert.equal(list.length, 2);
  assert.equal(list.find((e) => e.name === "a")?.enabled, true);
  assert.equal(list.find((e) => e.name === "b")?.enabled, false);
  assert.equal(list.find((e) => e.name === "a")?.path, ".omcp/agents/a.md");
});

test("同名优先级 project > user > builtin，其余标 shadowed", () => {
  const base = root("b");
  const ws = root("w");
  const user = root("u");
  writeAgent(join(base, "research", "dup.md"), "name: dup\ndescription: 内置");
  writeAgent(join(user, "dup.md"), "name: dup\ndescription: 用户");
  writeAgent(join(ws, ".omcp", "agents", "dup.md"), "name: dup\ndescription: 项目");
  const all = scanAllAgents({
    builtinRoot: base,
    projectDir: join(ws, ".omcp", "agents"),
    userDir: user,
    workspaceRoot: ws,
  });
  const dups = all.filter((e) => e.name === "dup");
  assert.equal(dups.length, 3);
  assert.equal(dups.filter((e) => !e.shadowed)[0]!.source, "project");
  assert.equal(dups.filter((e) => e.shadowed).length, 2);
});

test("toAgentInfo 不泄漏绝对路径", () => {
  const base = root("b");
  writeAgent(join(base, "research", "x.md"), "name: x\ndescription: d");
  const info = toAgentInfo(scanBuiltinAgents(base)[0]!);
  assert.equal("fileAbs" in info, false);
  assert.equal(info.id, "builtin:x");
});

/* ---------------- 按模式 + 工具交集 ---------------- */

function fake(over: Record<string, unknown>) {
  return {
    id: "builtin:x",
    name: "x",
    description: "d",
    path: "builtin:research/x",
    enabled: true,
    errors: [],
    source: "builtin",
    modes: [],
    tools: [],
    model: "inherit",
    readonly: true,
    fileAbs: "/tmp/x.md",
    spec: { name: "x", description: "d", tools: [], model: "inherit", modes: [], prompt: "p", extra: {}, errors: [], warnings: [] },
    ...over,
  } as never;
}

test("按模式过滤：内置包、项目 modes、空 = 全模式", () => {
  const entries = [
    fake({ id: "builtin:r", name: "r", modePack: "research", modes: ["research"] }),
    fake({ id: "builtin:c", name: "c", modePack: "creative", modes: ["creative"] }),
    fake({ id: "project:all", name: "all", source: "project", modes: [], fileAbs: "/tmp/all.md" }),
    fake({ id: "project:dev", name: "dev", source: "project", modes: ["developer"], fileAbs: "/tmp/dev.md" }),
  ];
  assert.deepEqual(selectAgents(entries, { mode: "creative", trustProject: true }).map((e) => e.name), ["all", "c"]);
  assert.deepEqual(selectAgents(entries, { mode: "research", trustProject: true }).map((e) => e.name), ["all", "r"]);
});

test("未信任本项目时不选项目代理", () => {
  const entries = [
    fake({ id: "builtin:r", name: "r", modePack: "research", modes: ["research"] }),
    fake({ id: "project:p", name: "p", source: "project", modes: [], fileAbs: "/tmp/p.md" }),
  ];
  assert.deepEqual(selectAgents(entries, { mode: "research", trustProject: false }).map((e) => e.name), ["r"]);
});

test("校验失败/停用/遮蔽/模式不符都不选", () => {
  const entries = [
    fake({ id: "builtin:ok", name: "ok" }),
    fake({ id: "builtin:bad", name: "bad", errors: ["缺正文"] }),
    fake({ id: "builtin:off", name: "off", enabled: false }),
    fake({ id: "builtin:shadow", name: "shadow", shadowed: true }),
    fake({ id: "builtin:other", name: "other", modes: ["office"] }),
  ];
  assert.deepEqual(selectAgents(entries, { mode: "research", trustProject: true }).map((e) => e.name), ["ok"]);
});

test("工具交集：允许档给声明，非允许档收窄到只读", () => {
  assert.deepEqual(toolsForAgent(["read", "bash", "write"], "allow-all").tools.length, 3);
  const narrow = toolsForAgent(["read", "bash", "write"], "ask-risky");
  assert.deepEqual(narrow.tools, ["read"]);
  assert.deepEqual(narrow.dropped.sort(), ["bash", "write"]);
});

test("工具交集：还要落在父会话激活的工具里", () => {
  const plan = toolsForAgent(["read", "grep"], "allow-all", ["read"]);
  assert.deepEqual(plan.tools, ["read"]);
  assert.deepEqual(plan.dropped, ["grep"]);
});

test("声明为空时默认只读集", () => {
  const plan = toolsForAgent([], "ask-risky");
  assert.deepEqual(plan.tools.sort(), ["find", "glob", "grep", "ls", "read"]);
});

test("父会话连只读工具都没有时不能跑", () => {
  const entry = fake({ tools: ["read"] });
  assert.equal(canRunAgent(entry, "ask-risky", ["bash"]), false);
  assert.equal(canRunAgent(entry, "ask-risky", ["read"]), true);
});

test("isVisibleInMode：空 modes 表示全模式", () => {
  assert.equal(isVisibleInMode(fake({ modes: [] }), "office"), true);
  assert.equal(isVisibleInMode(fake({ modes: ["office"] }), "creative"), false);
});
