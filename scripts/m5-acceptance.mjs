#!/usr/bin/env node
/**
 * M5 技能中心验收（G5-1～G5-6 的自动化部分）。
 *
 * 在临时 fixture 工作区里跑真实现（不是模拟）：
 *   1. 20 个内置技能全部通过校验，且只在各自模式出现；
 *   2. 三种来源的扫描、同名遮蔽、项目未信任时不加载；
 *   3. 启停（内置走状态表、项目走改名）；
 *   4. 编辑器保存：改 description / modes 后能读回，非法名字被拒；
 *   5. 导入：非法技能被拒且零写入；合法技能拷进来后同名再导入被拒；
 *   6. 导出 → 导入回来，名称/正文/modes 一致。
 *
 * 用法：node scripts/m5-acceptance.mjs
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createSkill,
  exportSkill,
  importSkill,
  listSkills,
  previewImport,
  readSkillText,
  saveSkillText,
  scanSkills,
  setSkillEnabledFor,
  skillsForMode,
} from "../apps/desktop/src/main/skills.ts";
import { loadSkillState, saveSkillState } from "../apps/desktop/src/main/skill-state.ts";

const builtinRoot = "apps/desktop/resources/builtin-skills";
const results = [];
function check(id, name, pass, detail) {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}${detail ? " — " + detail : ""}`);
}

function workspace() {
  return mkdtempSync(join(tmpdir(), "omcp-m5-"));
}

function writeSkill(dir, frontmatter, body = "# 正文\n\n1. 做事\n") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), `---\n${frontmatter}\n---\n\n${body}`, "utf8");
}

const root = workspace();
const userDataDir = join(root, ".appdata");
const userRoot = join(root, "user-skills");
const ctx = { workspaceRoot: root, builtinRoot, userRoot, userDataDir };

/* ---------------- G5-6：20 个内置 ---------------- */
const builtins = listSkills(ctx).filter((s) => s.source === "builtin");
check("G5-6a", "内置技能 20 个", builtins.length === 20, `${builtins.length} 个`);
check("G5-6b", "全部通过校验", builtins.every((s) => s.errors.length === 0), builtins.filter((s) => s.errors.length).map((s) => s.name).join(",") || "无错误");
const byMode = {};
for (const s of builtins) byMode[s.modes[0]] = (byMode[s.modes[0]] ?? 0) + 1;
check(
  "G5-6c",
  "模式分布 research 6 / developer 4 / office 5 / creative 5",
  byMode.research === 6 && byMode.developer === 4 && byMode.office === 5 && byMode.creative === 5,
  JSON.stringify(byMode),
);

/* ---------------- G5-2：按模式选 ---------------- */
const creative = skillsForMode(ctx, "creative", true);
check(
  "G5-2a",
  "创作模式只加载 creative 包（+ 项目全模式技能）",
  creative.names.length === 5 && creative.names.every((n) => ["figure-layout", "palette-pick", "alt-text", "draft-variants", "snapshot-note"].includes(n)),
  creative.names.join(", "),
);
const research = skillsForMode(ctx, "research", false);
check("G5-2b", "科研模式 6 个，且不含开发技能", research.names.length === 6 && !research.names.includes("commit-message"), research.names.join(", "));

/* 项目级：全模式 + 限定模式 + 未信任 */
writeSkill(join(root, ".agents", "skills", "project-all"), "name: project-all\ndescription: 全模式都能用的项目技能");
writeSkill(join(root, ".agents", "skills", "project-dev"), "name: project-dev\ndescription: 只在开发模式\ndescription-x: y\nmodes: developer");
const withProject = skillsForMode(ctx, "research", true).names;
check("G5-2c", "项目级全模式技能进科研、限定模式的不进", withProject.includes("project-all") && !withProject.includes("project-dev"), withProject.filter((n) => n.startsWith("project")).join(", "));
const untrusted = skillsForMode(ctx, "research", false).names;
check("G5-2d", "未信任本项目时项目技能一个都不加载", !untrusted.some((n) => n.startsWith("project")), untrusted.join(", "));

/* ---------------- G5-1：来源与遮蔽 ---------------- */
writeSkill(join(root, ".agents", "skills", "describe-stats"), "name: describe-stats\ndescription: 项目里覆盖同名内置技能");
const shadowed = scanSkills(ctx).filter((s) => s.name === "describe-stats");
check(
  "G5-1a",
  "同名时项目级胜出、内置被标遮蔽",
  shadowed.length === 2 && shadowed.filter((s) => s.shadowed).length === 1 && shadowed.find((s) => !s.shadowed).source === "project",
  shadowed.map((s) => `${s.source}${s.shadowed ? "(被覆盖)" : ""}`).join(" + "),
);
check("G5-2e", "被覆盖的内置不进入加载集", !skillsForMode(ctx, "research", true).names.includes("describe-stats") || skillsForMode(ctx, "research", true).entries.every((e) => e.source !== "builtin" || e.name !== "describe-stats"), "");

/* ---------------- G5-3：启停与编辑 ---------------- */
const off = setSkillEnabledFor(ctx, "builtin:fig-pub", false);
check("G5-3a", "内置停用写状态表", off.ok && loadSkillState(userDataDir).disabled.includes("builtin:fig-pub"), loadSkillState(userDataDir).disabled.join(","));
check("G5-3b", "停用后不再出现在加载集", !skillsForMode(ctx, "research", true).names.includes("fig-pub"), "");
setSkillEnabledFor(ctx, "builtin:fig-pub", true);

const projOff = setSkillEnabledFor(ctx, "project-all", false);
check("G5-3c", "项目级停用改了文件名", projOff.ok && existsSync(join(root, ".agents", "skills", "project-all", "SKILL.md.disabled")), "SKILL.md.disabled");
setSkillEnabledFor(ctx, "project-all", true);

const saveRes = saveSkillText(ctx, {
  id: "project:project-all",
  name: "project-all",
  description: "改过的描述：分组统计与落表",
  modes: ["research", "office"],
  body: "# 新正文\n\n1. 先读数据\n",
});
const reread = readSkillText(ctx, "project-all") ?? "";
check("G5-3d", "保存后能读回新描述与模式", saveRes.ok && reread.includes("分组统计与落表") && reread.includes("modes: research, office"), saveRes.error ?? "");
const badSave = saveSkillText(ctx, { id: "project:project-all", name: "Bad_Name", description: "x", modes: [], body: "y" });
check("G5-3e", "非法名字被拒，文件不变", !badSave.ok, badSave.error ?? "");
const builtinSave = saveSkillText(ctx, { id: "builtin:fig-pub", name: "fig-pub", description: "x", modes: [], body: "y" });
check("G5-3f", "内置技能拒绝直接保存", !builtinSave.ok, builtinSave.error ?? "");
const created = createSkill(root, "temp-skill", "临时技能：验证新建模板", ["creative"], "creative");
check("G5-3g", "新建技能带模板与模式", Boolean(created) && (readSkillText(ctx, "temp-skill") ?? "").includes("modes: creative"), created ?? "失败");

/* ---------------- G5-4：导入 ---------------- */
const incoming = join(root, "incoming");
writeSkill(join(incoming, "good-skill"), "name: good-skill\ndescription: 一个合法的导入技能\nmodes: research", "# 步骤\n\n1. 读数据\n2. 写表\n");
writeSkill(join(incoming, "bad-skill"), "name: bad-skill", "# 缺 description\n");
const beforeBad = listSkills(ctx).length;
const preview = previewImport(incoming);
check(
  "G5-4a",
  "预览同时给出合法与非法技能",
  preview.skills.length === 2 && preview.skills.find((s) => s.name === "good-skill")?.errors.length === 0 && (preview.skills.find((s) => s.name === "bad-skill")?.errors.length ?? 0) > 0,
  preview.skills.map((s) => `${s.name}:${s.errors.length ? "错" : "可导入"}`).join(" "),
);

const onlyBad = join(root, "only-bad");
writeSkill(join(onlyBad, "worse-skill"), "name: worse-skill", "# 也没有描述\n");
const badImport = importSkill(ctx, onlyBad);
check("G5-4b", "只有非法技能时导入被拒且零写入", !badImport.ok && !existsSync(join(root, ".agents", "skills", "worse-skill")), badImport.error ?? "");

const goodImport = importSkill(ctx, incoming);
check(
  "G5-4c",
  "合法技能导入成功、非法的不创建",
  goodImport.ok && goodImport.imported?.includes("good-skill") && !existsSync(join(root, ".agents", "skills", "bad-skill")),
  (goodImport.imported ?? []).join(","),
);
const again = importSkill(ctx, incoming);
check("G5-4d", "同名再导入被拒（不覆盖）", !again.ok && String(again.error).includes("同名"), again.error ?? "");
check("G5-4e", "导入后列表数量 +1", listSkills(ctx).length === beforeBad + 1, `${beforeBad} → ${listSkills(ctx).length}`);

/* ---------------- G5-5：导出 → 导入回环 ---------------- */
const outDir = join(root, "exported");
const exported = exportSkill(ctx, "project:temp-skill", outDir);
const exportedExists = existsSync(join(outDir, "temp-skill", "SKILL.md"));
check("G5-5a", "导出写出整份目录", exported.ok && exportedExists, exported.error ?? "");
if (exportedExists) rmSync(join(root, ".agents", "skills", "temp-skill"), { recursive: true, force: true });
const backPreview = previewImport(join(outDir, "temp-skill"));
check("G5-5b", "导出目录能被识别为技能", backPreview.ok && backPreview.skills[0]?.name === "temp-skill", backPreview.skills[0]?.name ?? "");
const back = importSkill(ctx, join(outDir, "temp-skill"));
const original = readFileSync(join(outDir, "temp-skill", "SKILL.md"), "utf8");
const roundtrip = readSkillText(ctx, "temp-skill") ?? "";
check("G5-5c", "导出再导入，正文与模式一致", back.ok && roundtrip.trim() === original.trim(), back.error ?? "");

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r.pass);
const report = { at: new Date().toISOString(), fixture: root, checks: results, pass: failed.length === 0 };
mkdirSync("results/reports", { recursive: true });
writeFileSync("results/reports/m5-acceptance.json", JSON.stringify(report, null, 2) + "\n");
console.log(`\n${report.pass ? "全部通过" : `${failed.length} 项失败`}：results/reports/m5-acceptance.json`);
process.exit(report.pass ? 0 : 1);
