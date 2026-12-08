import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { ModeId, SkillImportPreview, SkillInfo, SkillSaveInput, SkillWriteResult } from "@oh-my-coding-pi/shared";

import { scanAllSkills, toSkillInfo, type SkillEntry } from "./skill-index.ts";
import { parseSkill, parseSkillId, serializeSkill, skillId, SKILL_NAME_RE } from "./skill-spec.ts";
import { loadSkillState, saveSkillState, withEnabled } from "./skill-state.ts";
import { selectSkills, skillDirs, skillNames } from "./skills-for-mode.ts";

/**
 * 技能中心的组合层（M5-05～M5-10）。
 *
 * 把「协议 / 扫描 / 状态 / 按模式选」四块拼起来，只管三件事：
 * 读哪个文件、写哪个文件、哪些东西不许写（内置技能只读）。
 */

export const SKILL_FILE = "SKILL.md";
export const DISABLED_FILE = "SKILL.md.disabled";
/** 导入时最多允许一个目录里放多少个技能，防止误选一个仓库根 */
export const IMPORT_MAX_SKILLS = 20;
/** 导入时单个技能目录的文件数上限（含 scripts / references / assets） */
export const IMPORT_MAX_FILES = 200;

export interface SkillContext {
  /** 工作区根；没有打开工作区时为 null（此时只有内置与用户级技能） */
  workspaceRoot: string | null;
  /** 随包只读的内置技能根 */
  builtinRoot: string | null;
  /** 用户级技能根（`%USERPROFILE%\.agents\skills`） */
  userRoot: string | null;
  /** 应用数据目录（放 skills-state.json） */
  userDataDir: string;
}

export function projectSkillsRoot(workspaceRoot: string | null): string | null {
  return workspaceRoot ? join(workspaceRoot, ".agents", "skills") : null;
}

export function scanSkills(ctx: SkillContext): SkillEntry[] {
  const state = loadSkillState(ctx.userDataDir);
  return scanAllSkills({
    builtinRoot: ctx.builtinRoot ?? undefined,
    projectRoot: projectSkillsRoot(ctx.workspaceRoot),
    workspaceRoot: ctx.workspaceRoot,
    userRoot: ctx.userRoot,
    isEnabled: (id) => !state.disabled.includes(id),
  });
}

export function listSkills(ctx: SkillContext): SkillInfo[] {
  return scanSkills(ctx).map(toSkillInfo);
}

/** 兼容旧调用：裸名字按 project → user → builtin 找。 */
function resolveEntry(entries: SkillEntry[], idOrName: string): SkillEntry | null {
  const parsed = parseSkillId(idOrName);
  if (parsed) return entries.find((e) => e.id === idOrName) ?? null;
  const order: Record<string, number> = { project: 0, user: 1, builtin: 2 };
  return (
    entries
      .filter((e) => e.name === idOrName)
      .sort((a, b) => (order[a.source] ?? 9) - (order[b.source] ?? 9))[0] ?? null
  );
}

export function readSkillText(ctx: SkillContext, idOrName: string): string | null {
  const entry = resolveEntry(scanSkills(ctx), idOrName);
  if (!entry) return null;
  try {
    return readFileSync(entry.fileAbs, "utf8");
  } catch {
    return null;
  }
}

/** 启停：项目/用户级改文件名（pi 只认 SKILL.md）；内置技能只改状态表。 */
export function setSkillEnabledFor(
  ctx: SkillContext,
  idOrName: string,
  enabled: boolean,
): { ok: boolean; error?: string; entry?: SkillEntry } {
  const entry = resolveEntry(scanSkills(ctx), idOrName);
  if (!entry) return { ok: false, error: "找不到这个技能" };

  if (entry.source === "builtin") {
    const state = withEnabled(loadSkillState(ctx.userDataDir), entry.id, enabled);
    const saved = saveSkillState(ctx.userDataDir, state);
    return saved.ok ? { ok: true, entry } : { ok: false, error: saved.error };
  }

  const from = entry.fileAbs;
  const to = join(entry.dirAbs, enabled ? SKILL_FILE : DISABLED_FILE);
  if (!existsSync(from)) return { ok: false, error: "技能文件不见了" };
  if (existsSync(to) && to !== from) return { ok: false, error: "同名目标文件已存在" };
  try {
    renameSync(from, to);
    return { ok: true, entry };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * 保存编辑器内容。
 * 内置技能只读：不允许覆盖，提示「另存为项目技能」。
 * 项目/用户级：写前留 `.bak`，写后重新校验，校验失败仍然写（人可能想先保存草稿），
 * 但把 errors 回给界面——**不替用户决定什么能存**。
 */
export function saveSkillText(ctx: SkillContext, input: SkillSaveInput): SkillWriteResult {
  const entry = resolveEntry(scanSkills(ctx), input.id);
  if (!entry) return { ok: false, error: "找不到这个技能" };
  if (entry.source === "builtin") {
    return { ok: false, error: "内置技能是随包只读的；可以「另存为项目技能」再改" };
  }

  const name = input.name.trim();
  if (!SKILL_NAME_RE.test(name)) {
    return { ok: false, error: "name 只能是小写字母、数字与连字符，且 ≤ 64 字符" };
  }
  if (name !== entry.name) {
    return { ok: false, error: "改名请用「另存为」——直接改 name 会让目录与文件对不上" };
  }

  const modes = input.modes.filter((m): m is ModeId =>
    m === "research" || m === "developer" || m === "office" || m === "creative",
  );

  const text = serializeSkill({
    name,
    description: input.description.trim(),
    modes,
    disableModelInvocation: input.disableModelInvocation === true,
    extra: entry.spec.extra,
    body: input.body,
  });

  const spec = parseSkill(text, entry.name);
  try {
    mkdirSync(entry.dirAbs, { recursive: true });
    if (existsSync(entry.fileAbs)) copyFileSync(entry.fileAbs, `${entry.fileAbs}.bak`);
    const tmp = `${entry.fileAbs}.tmp`;
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, entry.fileAbs);
    return { ok: true, ...(spec.errors.length > 0 ? { warnings: spec.errors } : spec.warnings.length ? { warnings: spec.warnings } : {}) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** 模板：新建技能时给一段能直接改的开头（四类，按模式给默认值）。 */
export const SKILL_TEMPLATES: Record<string, { title: string; modes: ModeId[]; body: string }> = {
  analysis: {
    title: "分析流程",
    modes: ["research"],
    body: [
      "# 分析流程",
      "",
      "1. 先确认输入：用户指定的数据文件、分组列、单位与缺失口径。",
      "2. 跑分析：**报告效应量与置信区间**，多重比较用 FDR（`p.adjust(method = \"BH\")`）。",
      "3. 出表：写到 `results/tables/`，列名用英文、单位写在表注。",
      "4. 出图：写到 `figures/`，图注中英双语。",
      "",
      "## 不要",
      "",
      "- 不要只看 p 值就下结论；",
      "- 不要在 `data/raw/` 里写任何东西。",
      "",
    ].join("\n"),
  },
  code: {
    title: "代码流程",
    modes: ["developer"],
    body: [
      "# 代码流程",
      "",
      "1. 先读要改的文件与相邻测试，确认现有约定。",
      "2. 改完跑 `node --test`（或项目自带命令），把失败原样贴出来。",
      "3. 提交信息写成 `type(scope): 一句话`，正文写「为什么」不写「改了什么」。",
      "",
      "## 不要",
      "",
      "- 不要为了让测试变绿而改测试的断言；",
      "- 不要提交未跑过的代码。",
      "",
    ].join("\n"),
  },
  office: {
    title: "办公流程",
    modes: ["office"],
    body: [
      "# 办公流程",
      "",
      "1. 先明确读者、场合与截止时间。",
      "2. 产出落到 `results/reports/`，文件名带日期。",
      "3. 对外发送的东西**只生成草稿**，不自动发送。",
      "",
    ].join("\n"),
  },
  creative: {
    title: "创作流程",
    modes: ["creative"],
    body: [
      "# 创作流程",
      "",
      "1. 先定尺寸与用途（投稿图 / 幻灯 / 网页）。",
      "2. 素材进画布前先确认版权与分辨率。",
      "3. 导出前在 `--` 缩放 100% 下看一眼文字是否压边。",
      "",
    ].join("\n"),
  },
};

export function templateFor(kind: string): { title: string; modes: ModeId[]; body: string } {
  return SKILL_TEMPLATES[kind] ?? SKILL_TEMPLATES.analysis!;
}

/** 新建技能（项目级）。返回目录名，失败给 null。 */
export function createSkill(
  workspaceRoot: string | null,
  slug: string,
  description: string,
  modes: ModeId[] = [],
  template = "analysis",
): string | null {
  if (!workspaceRoot) return null;
  const safe = slug.trim().toLowerCase();
  if (!SKILL_NAME_RE.test(safe)) return null;
  const dir = join(workspaceRoot, ".agents", "skills", safe);
  if (existsSync(dir)) return null;
  const tpl = templateFor(template);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, SKILL_FILE),
      serializeSkill({
        name: safe,
        description: description.trim() || "（写清什么时候该用这个技能）",
        modes: modes.length > 0 ? modes : tpl.modes,
        body: tpl.body,
      }),
      "utf8",
    );
    return safe;
  } catch {
    return null;
  }
}

/** 「另存为项目技能」：内置 → 项目级副本，之后的编辑都落在这份上。 */
export function saveBuiltinAsProject(
  ctx: SkillContext,
  id: string,
  newName?: string,
): { ok: boolean; name?: string; error?: string } {
  if (!ctx.workspaceRoot) return { ok: false, error: "没有打开工作区" };
  const entry = resolveEntry(scanSkills(ctx), id);
  if (!entry) return { ok: false, error: "找不到这个技能" };
  const name = (newName ?? `${entry.name}-copy`).trim().toLowerCase();
  if (!SKILL_NAME_RE.test(name)) return { ok: false, error: "name 不合法" };
  const dir = join(ctx.workspaceRoot, ".agents", "skills", name);
  if (existsSync(dir)) return { ok: false, error: "同名技能已存在" };
  try {
    mkdirSync(dir, { recursive: true });
    const text = readFileSync(entry.fileAbs, "utf8");
    const spec = parseSkill(text, entry.name);
    writeFileSync(
      join(dir, SKILL_FILE),
      serializeSkill({ name, description: spec.description, modes: spec.modes, extra: spec.extra, body: spec.body }),
      "utf8",
    );
    return { ok: true, name };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/* ------------------------------------------------------------ 导入 / 导出 */

function walkFiles(dir: string, limit: number): { files: number; bytes: number; truncated: boolean } {
  let files = 0;
  let bytes = 0;
  const stack: string[] = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let names: import("node:fs").Dirent[];
    try {
      names = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) {
      if (files >= limit) return { files, bytes, truncated: true };
      const abs = join(current, d.name);
      if (d.isDirectory()) {
        if (d.name === "node_modules" || d.name === ".git") continue;
        stack.push(abs);
        continue;
      }
      if (!d.isFile()) continue;
      files += 1;
      try {
        bytes += statSync(abs).size;
      } catch {
        // 读不到大小不影响计数
      }
    }
  }
  return { files, bytes, truncated: false };
}

/**
 * 预览导入：只看、不写。
 * 支持两种输入：直接指向技能目录（含 SKILL.md），或指向一个包含多个技能目录的父目录。
 */
export function previewImport(dir: string): SkillImportPreview {
  if (!dir || !existsSync(dir)) return { ok: false, skills: [], error: "目录不存在" };

  const candidates: string[] = [];
  if (existsSync(join(dir, SKILL_FILE)) || existsSync(join(dir, DISABLED_FILE))) {
    candidates.push(dir);
  } else {
    let names: string[] = [];
    try {
      names = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
    } catch (err) {
      return { ok: false, skills: [], error: (err as Error).message };
    }
    for (const name of names) {
      const sub = join(dir, name);
      if (existsSync(join(sub, SKILL_FILE)) || existsSync(join(sub, DISABLED_FILE))) candidates.push(sub);
      if (candidates.length >= IMPORT_MAX_SKILLS) break;
    }
  }

  if (candidates.length === 0) {
    return { ok: false, skills: [], error: "这个目录里没有 SKILL.md（也没有包含 SKILL.md 的子目录）" };
  }

  const skills: SkillImportPreview["skills"] = [];
  for (const candidate of candidates) {
    const file = existsSync(join(candidate, SKILL_FILE)) ? join(candidate, SKILL_FILE) : join(candidate, DISABLED_FILE);
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch (err) {
      skills.push({
        dir: candidate === dir ? "" : basename(candidate),
        name: basename(candidate),
        description: "",
        modes: [],
        errors: [(err as Error).message],
        warnings: [],
        bytes: 0,
        files: 0,
      });
      continue;
    }
    const spec = parseSkill(text, basename(candidate));
    const stat = walkFiles(candidate, IMPORT_MAX_FILES);
    skills.push({
      // 输入本身就是技能目录时给空串，导入时用 `.` 表示「就是它」
      dir: candidate === dir ? "" : basename(candidate),
      name: spec.name || basename(candidate),
      description: spec.description,
      modes: spec.modes,
      errors: [...spec.errors, ...(stat.truncated ? [`文件数超过 ${IMPORT_MAX_FILES}`] : [])],
      warnings: spec.warnings,
      bytes: stat.bytes,
      files: stat.files,
    });
  }
  return { ok: skills.some((s) => s.errors.length === 0), skills };
}

/** 确认导入：把预览里合法的技能拷进项目级；同名目录存在就拒绝（不覆盖）。 */
export function importSkill(ctx: SkillContext, dir: string): SkillWriteResult & { imported?: string[] } {
  if (!ctx.workspaceRoot) return { ok: false, error: "没有打开工作区" };
  const preview = previewImport(dir);
  if (!preview.ok) return { ok: false, error: preview.error ?? "没有可导入的技能" };

  const imported: string[] = [];
  const errors: string[] = [];
  for (const skill of preview.skills) {
    if (skill.errors.length > 0) {
      errors.push(`${skill.name}：${skill.errors[0]}`);
      continue;
    }
    if (!SKILL_NAME_RE.test(skill.name)) {
      errors.push(`${skill.name}：name 不合法`);
      continue;
    }
    const target = join(ctx.workspaceRoot, ".agents", "skills", skill.name);
    if (existsSync(target)) {
      errors.push(`${skill.name}：项目里已有同名技能，未覆盖`);
      continue;
    }
    const source = join(dir, skill.dir || ".");
    try {
      cpSync(source, target, { recursive: true, errorOnExist: true, force: false });
      imported.push(skill.name);
    } catch (err) {
      errors.push(`${skill.name}：${(err as Error).message}`);
    }
  }

  if (imported.length === 0) return { ok: false, error: errors.join("；") || "没有导入任何技能", imported };
  return { ok: true, imported, ...(errors.length > 0 ? { error: errors.join("；") } : {}) };
}

/** 导出：把技能目录整份复制到用户选的位置（保留 scripts / references / assets）。 */
export function exportSkill(ctx: SkillContext, idOrName: string, targetDir: string): SkillWriteResult & { path?: string } {
  const entry = resolveEntry(scanSkills(ctx), idOrName);
  if (!entry) return { ok: false, error: "找不到这个技能" };
  const target = join(targetDir, entry.name);
  if (existsSync(target)) return { ok: false, error: `目标里已有同名目录：${entry.name}` };
  try {
    mkdirSync(targetDir, { recursive: true });
    cpSync(entry.dirAbs, target, { recursive: true, force: false, errorOnExist: true });
    return { ok: true, path: relative(process.cwd(), target).replace(/\\/g, "/") || target };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/* ------------------------------------------------------------ 按模式 */

export function skillsForMode(
  ctx: SkillContext,
  mode: ModeId,
  trustProject: boolean,
): { paths: string[]; names: string[]; entries: SkillEntry[] } {
  const selected = selectSkills(scanSkills(ctx), { mode, trustProject });
  return { paths: skillDirs(selected), names: skillNames(selected), entries: selected };
}

export { skillId, dirname };
