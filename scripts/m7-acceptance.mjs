#!/usr/bin/env node
/**
 * M7 贯通验收（G7 的自动化部分）。
 *
 * 验的是「接力包是不是一份能让人接着干的东西」：
 *   1. 四个目标模式都能生成，且各自带对了「下一步」；
 *   2. 包里只有路径、复现信息与统计摘要，**没有复制任何产物**；
 *   3. 非法输入（同模式、绝对路径、空目标）一个字都不写；
 *   4. 新会话权限按目标模式默认（读 MODE_PERMISSION，与实际拦截同一份表）。
 *
 * 用法：node scripts/m7-acceptance.mjs
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { normalizeHandoff, renderHandoff } from "../apps/desktop/src/main/handoff.ts";
import { createHandoffFile, listHandoffs, readHandoffFile } from "../apps/desktop/src/main/handoff-store.ts";
import { MODE_PERMISSION } from "../packages/shared/src/modes.ts";

const results = [];
const check = (id, name, pass, detail) => {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}${detail ? " — " + detail : ""}`);
};

const root = mkdtempSync(join(tmpdir(), "omcp-m7-"));
mkdirSync(join(root, "results", "tables"), { recursive: true });
mkdirSync(join(root, "figures"), { recursive: true });
const table = join(root, "results", "tables", "ch4_flux.csv");
const figure = join(root, "figures", "fig4.png");
writeFileSync(table, "plot,flux\nA,1.2\nB,1.8\n", "utf8");
writeFileSync(figure, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const before = { table: sha(table), figure: sha(figure), tableMtime: statSync(table).mtimeMs };

const artifacts = [
  { path: "results/tables/ch4_flux.csv", kind: "table", repro: { model: "opencode-go/deepseek", policy: "ask-risky", kernel: "python" } },
  { path: "figures/fig4.png", kind: "figure" },
];
const base = {
  goal: "把第四章的通量表封成可重跑脚本",
  fromMode: "research",
  toMode: "developer",
  artifacts,
  stats: { n: 8, r2: 0.935, p: 0.001, model: "opencode-go/deepseek" },
  sourceSession: "C:\\work\\sessions\\2026-12-08T08-00-00Z_abc.jsonl",
};

/* ---------------- G7-1 四个方向都能生成，且指引对得上 ---------------- */
const guidance = {
  developer: ["可重跑脚本", "analysis/scripts/"],
  office: ["报告", "results/reports/"],
  creative: ["拼版", "figures/"],
  research: ["核对产物的口径", "results/tables/"],
};
for (const [target, needles] of Object.entries(guidance)) {
  const res = normalizeHandoff({ ...base, toMode: target === "research" ? "research" : target, fromMode: target === "research" ? "developer" : "research" });
  if (!res.ok) {
    check(`G7-1-${target}`, `${target} 方向能生成`, false, res.error);
    continue;
  }
  const { markdown } = renderHandoff(res.value);
  check(
    `G7-1-${target}`,
    `${target} 方向带上对应的「下一步」`,
    needles.every((n) => markdown.includes(n)),
    needles.join(" + "),
  );
}

/* ---------------- G7-1b 指引随产物类型变化 ---------------- */
const onlyTable = renderHandoff(
  normalizeHandoff({ ...base, toMode: "developer", artifacts: [{ path: "results/tables/ch4_flux.csv", kind: "table" }] }).value,
).markdown;
const onlyFigure = renderHandoff(
  normalizeHandoff({ ...base, toMode: "developer", artifacts: [{ path: "figures/fig4.png", kind: "figure" }] }).value,
).markdown;
check("G7-1b", "开发方向：有表提表头、有图提重建", /表头|列名/.test(onlyTable) && /重建这些图/.test(onlyFigure), "");

const officeFig = renderHandoff(
  normalizeHandoff({ ...base, toMode: "office", artifacts: [{ path: "figures/fig4.png", kind: "figure" }] }).value,
).markdown;
const officeTable = renderHandoff(
  normalizeHandoff({ ...base, toMode: "office", artifacts: [{ path: "results/tables/ch4_flux.csv", kind: "table" }] }).value,
).markdown;
check("G7-1c", "办公方向：图引用路径、表做三线表", /引用已有路径/.test(officeFig) && /三线表/.test(officeTable), "");

/* ---------------- G7-2 包内容：路径 + 复现 + 统计 + 约束 ---------------- */
const norm = normalizeHandoff(base);
const rendered = norm.ok ? renderHandoff(norm.value) : { markdown: "", prompt: "" };
check("G7-2a", "包里有工作区相对路径", rendered.markdown.includes("results/tables/ch4_flux.csv") && rendered.markdown.includes("figures/fig4.png"));
check("G7-2b", "包里有复现信息", /模型：opencode-go\/deepseek/.test(rendered.markdown) && /权限：ask-risky/.test(rendered.markdown) && /内核：python/.test(rendered.markdown));
check("G7-2c", "包里有统计摘要", /n = 8/.test(rendered.markdown) && /R² = 0\.935/.test(rendered.markdown) && /p = 0\.001/.test(rendered.markdown));
check("G7-2d", "包里有三条约束", ["不要重新跑上游分析", "不要复制或移动", "先说明再动手"].every((s) => rendered.markdown.includes(s)));
check("G7-2e", "首条消息更短、且带目标与产物", rendered.prompt.includes("【接力·开发】") && rendered.prompt.includes("results/tables/ch4_flux.csv") && rendered.prompt.length < rendered.markdown.length);

/* ---------------- G7-3 落盘：只多一个包，产物一字节没动 ---------------- */
if (norm.ok) {
  const written = createHandoffFile(root, norm.value);
  check("G7-3a", "包写进 .omcp/handoffs/", written.ok && /^\.omcp\/handoffs\/\d{8}-\d{6}-research-to-developer\.md$/.test(written.path), written.path ?? written.error);
}
check("G7-3b", "产物文件哈希未变", sha(table) === before.table && sha(figure) === before.figure);
check("G7-3c", "产物目录没多出副本", readdirSync(join(root, "results", "tables")).length === 1 && readdirSync(join(root, "figures")).length === 1);
check("G7-3d", "列表能读回目标与产物数", (() => {
  const list = listHandoffs(root);
  return list.length === 1 && list[0].goal === base.goal && list[0].artifacts === 2;
})());
check("G7-3e", "读文件能拿到正文", (readHandoffFile(root, listHandoffs(root)[0]?.file ?? "") ?? "").includes("接力：科研 → 开发"));

/* ---------------- G7-4 非法输入零写入 ---------------- */
const filesBefore = readdirSync(join(root, ".omcp", "handoffs")).length;
const bad = [
  ["同模式", { ...base, toMode: "research" }],
  ["空目标", { ...base, goal: "   " }],
  ["绝对路径", { ...base, artifacts: [{ path: "C:/secret.csv", kind: "table" }] }],
  ["越界路径", { ...base, artifacts: [{ path: "../x.csv", kind: "table" }] }],
  ["未知模式", { ...base, toMode: "nope" }],
];
let rejected = 0;
for (const [, input] of bad) if (!normalizeHandoff(input).ok) rejected += 1;
const filesAfter = readdirSync(join(root, ".omcp", "handoffs")).length;
check("G7-4", "五种非法输入全被拒、且没写文件", rejected === bad.length && filesAfter === filesBefore, `拒绝 ${rejected}/${bad.length}`);

/* ---------------- G7-5 权限按目标模式默认 ---------------- */
const expect = { research: "deny-risky", developer: "ask-risky", office: "deny-risky", creative: "deny-risky" };
check(
  "G7-5",
  "四个模式的默认权限档与设计一致",
  Object.entries(expect).every(([m, v]) => MODE_PERMISSION[m] === v),
  Object.entries(MODE_PERMISSION).map(([m, v]) => `${m}=${v}`).join(" "),
);

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r.pass);
const report = { at: new Date().toISOString(), fixture: root, checks: results, pass: failed.length === 0 };
mkdirSync("results/reports", { recursive: true });
writeFileSync("results/reports/m7-acceptance.json", JSON.stringify(report, null, 2) + "\n");
console.log(`\n${report.pass ? "全部通过" : `${failed.length} 项失败`}：results/reports/m7-acceptance.json`);
process.exit(report.pass ? 0 : 1);
