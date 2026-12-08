#!/usr/bin/env node
/**
 * M6 子代理中心验收（G6-1～G6-6 的自动化部分）。
 *
 * 三层证据：
 *   1. 名册：12 个内置全部合法、三来源优先级、按模式过滤；
 *   2. 工具交集：父档位与父工具集如何裁掉写类工具；
 *   3. 运行时：递归守卫（depth>0 不注册工具）与审计回报端点（真的起服务、真的 POST）。
 *
 * 用法：node scripts/m6-acceptance.mjs
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { listAgents, agentsForMode } from "../apps/desktop/src/main/agents.ts";
import { scanAllAgents } from "../apps/desktop/src/main/agent-index.ts";
import { toolsForAgent } from "../apps/desktop/src/main/agents-for-mode.ts";
import { SubagentGate, startSubagentGateServer } from "../apps/desktop/src/main/subagent-gate.ts";
import subagentExt from "../packages/subagent-ext/src/index.ts";

const builtinRoot = "apps/desktop/resources/builtin-agents";
const results = [];
const check = (id, name, pass, detail) => {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}${detail ? " — " + detail : ""}`);
};

const root = mkdtempSync(join(tmpdir(), "omcp-m6-"));
const ctx = { workspaceRoot: root, builtinRoot, userDir: join(root, "user-agents"), permissionMode: "ask-risky" };

/* ---------------- G6-6：12 个内置 ---------------- */
const builtins = listAgents(ctx).filter((a) => a.source === "builtin");
check("G6-6a", "内置子代理 12 个", builtins.length === 12, `${builtins.length} 个`);
check(
  "G6-6b",
  "全部通过校验",
  builtins.every((a) => a.errors.length === 0),
  builtins.filter((a) => a.errors.length).map((a) => a.name).join(",") || "无错误",
);
const byMode = {};
for (const a of builtins) byMode[a.modes[0]] = (byMode[a.modes[0]] ?? 0) + 1;
check(
  "G6-6c",
  "模式分布 3/3/3/3",
  byMode.research === 3 && byMode.developer === 3 && byMode.office === 3 && byMode.creative === 3,
  JSON.stringify(byMode),
);

/* ---------------- G6-2：按模式 ---------------- */
const creative = agentsForMode(ctx, "creative", true).names;
check(
  "G6-2a",
  "创作模式只派得出 creative 三个",
  creative.length === 3 && creative.every((n) => ["copy-variants", "layout-critic", "caption-polisher"].includes(n)),
  creative.join(", "),
);
const research = agentsForMode(ctx, "research", false).names;
check("G6-2b", "科研模式三个且不含开发子代理", research.length === 3 && !research.includes("code-reviewer"), research.join(", "));

/* 项目级：全模式 + 限定模式 + 未信任 */
mkdirSync(join(root, ".omcp", "agents"), { recursive: true });
writeFileSync(
  join(root, ".omcp", "agents", "project-all.md"),
  "---\nname: project-all\ndescription: 全模式项目子代理\n---\n\n你是项目级子代理。\n",
  "utf8",
);
writeFileSync(
  join(root, ".omcp", "agents", "project-dev.md"),
  "---\nname: project-dev\ndescription: 只在开发模式\nmodes: developer\n---\n\n你是开发子代理。\n",
  "utf8",
);
const withProject = agentsForMode(ctx, "research", true).names;
check(
  "G6-2c",
  "项目级全模式进科研，限定模式的不进",
  withProject.includes("project-all") && !withProject.includes("project-dev"),
  withProject.filter((n) => n.startsWith("project")).join(", ") || "（无）",
);
check("G6-2d", "未信任本项目时项目子代理不加载", !agentsForMode(ctx, "research", false).names.some((n) => n.startsWith("project")), "");

/* ---------------- G6-1：来源与遮蔽 ---------------- */
writeFileSync(
  join(root, ".omcp", "agents", "code-reviewer.md"),
  "---\nname: code-reviewer\ndescription: 项目覆盖同名内置\n---\n\n你是项目版审查者。\n",
  "utf8",
);
const shadowed = scanAllAgents({
  builtinRoot,
  projectDir: join(root, ".omcp", "agents"),
  userDir: join(root, "user-agents"),
  workspaceRoot: root,
}).filter((a) => a.name === "code-reviewer");
check(
  "G6-1a",
  "同名时项目胜出、内置被标遮蔽",
  shadowed.length === 2 && shadowed.filter((a) => a.shadowed).length === 1 && shadowed.find((a) => !a.shadowed).source === "project",
  shadowed.map((a) => `${a.source}${a.shadowed ? "(被覆盖)" : ""}`).join(" + "),
);

/* ---------------- G6-3：工具交集 ---------------- */
const allowAll = toolsForAgent(["read", "bash", "write"], "allow-all");
const ask = toolsForAgent(["read", "bash", "write"], "ask-risky");
check("G6-3a", "完全访问档按声明给工具", allowAll.tools.length === 3 && allowAll.dropped.length === 0, allowAll.tools.join(","));
check("G6-3b", "自动拦截档只给只读", ask.tools.join(",") === "read" && ask.dropped.sort().join(",") === "bash,write", `tools=${ask.tools.join(",")} dropped=${ask.dropped.join(",")}`);
const narrowed = toolsForAgent(["read", "grep"], "allow-all", ["read"]);
check("G6-3c", "还要落在父会话激活的工具里", narrowed.tools.join(",") === "read" && narrowed.dropped.join(",") === "grep", "");

/* ---------------- G6-4：递归守卫 ---------------- */
const calls = [];
const fakeApi = { registerTool: (def) => calls.push(def?.name ?? "?") };
process.env.OMCP_PLUGINS = JSON.stringify(["subagent"]);
process.env.OMCP_SUBAGENT_DEPTH = "1";
subagentExt(fakeApi);
check("G6-4a", "depth=1 时不注册 subagent（子代理不能再派）", calls.length === 0, `registered=${calls.join(",") || "无"}`);
process.env.OMCP_SUBAGENT_DEPTH = "0";
subagentExt(fakeApi);
check("G6-4b", "depth=0 时正常注册", calls.includes("subagent"), `registered=${calls.join(",")}`);

/* ---------------- G6-5：审计回报端点 ---------------- */
const recorded = [];
const gate = new SubagentGate({ capacity: 1 });
const server = await startSubagentGateServer(gate, {
  onRecord: (key, record) => recorded.push({ key, record }),
});
const post = async (path, body) => {
  const res = await fetch(`${server.url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${server.token}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};
const lease = await post("/subagent/lease", { key: "slot-1" });
const denied = await post("/subagent/lease", { key: "slot-2", timeoutMs: 50 });
const rec = await post("/subagent/record", {
  key: "slot-1",
  agent: "code-reviewer",
  taskChars: 120,
  ok: true,
  ms: 4200,
  turns: 3,
  cost: 0.0123,
  dropped: ["bash"],
  resultChars: 900,
});
await post("/subagent/release", { key: "slot-1" });
server.close();

check("G6-5a", "并发闸：第一个给号，第二个超时拒绝", lease.status === 200 && denied.status === 429, `lease=${lease.status} denied=${denied.status}`);
check("G6-5b", "运行记录被端点收下", rec.status === 200 && recorded.length === 1, `recorded=${recorded.length}`);
const r = recorded[0]?.record;
check(
  "G6-5c",
  "记录字段齐全",
  r?.agent === "code-reviewer" && r.ms === 4200 && r.turns === 3 && r.cost > 0 && r.dropped[0] === "bash" && r.ok === true && recorded[0].key === "slot-1",
  JSON.stringify({ agent: r?.agent, ms: r?.ms, turns: r?.turns, dropped: r?.dropped }),
);

/* ---------------- 汇总 ---------------- */
const failed = results.filter((x) => !x.pass);
const report = { at: new Date().toISOString(), fixture: root, checks: results, pass: failed.length === 0 };
mkdirSync("results/reports", { recursive: true });
writeFileSync("results/reports/m6-acceptance.json", JSON.stringify(report, null, 2) + "\n");
console.log(`\n${report.pass ? "全部通过" : `${failed.length} 项失败`}：results/reports/m6-acceptance.json`);
process.exit(report.pass ? 0 : 1);
