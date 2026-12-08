import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { ModeId, SkillInfo, SkillSource } from "@oh-my-coding-pi/shared";

import { parseSkill, skillId } from "./skill-spec.ts";
import type { SkillSpec } from "./skill-spec.ts";

/**
 * 多来源技能扫描（M5-02）。
 *
 * 三个来源：
 * - `builtin`：随包只读，目录布局 `builtin-skills/<mode>/<name>/SKILL.md`，**模式由目录决定**；
 * - `project`：`<workspace>/.agents/skills/<name>/`，模式来自 frontmatter；
 * - `user`：`%USERPROFILE%\.agents\skills\<name>/`，模式来自 frontmatter。
 *
 * 同名时优先级 `project > user > builtin`；被遮蔽的条目仍然列出（标 shadowed），
 * 因为「你写了个跟内置同名的技能，结果没生效」这件事必须看得见。
 */

export interface SkillEntry extends SkillInfo {
  /** 主进程内部用：技能目录与 SKILL.md 的绝对路径，不下发渲染层 */
  dirAbs: string;
  fileAbs: string;
  spec: SkillSpec;
  /** 内置包所属模式（仅 builtin 有） */
  modePack?: ModeId;
}

const SKILL_FILE = "SKILL.md";
const DISABLED_FILE = "SKILL.md.disabled";

function readSkillFile(dir: string): { file: string; disabled: boolean; text: string } | null {
  const enabled = join(dir, SKILL_FILE);
  const disabled = join(dir, DISABLED_FILE);
  if (existsSync(enabled)) {
    try {
      return { file: enabled, disabled: false, text: readFileSync(enabled, "utf8") };
    } catch {
      return null;
    }
  }
  if (existsSync(disabled)) {
    try {
      return { file: disabled, disabled: true, text: readFileSync(disabled, "utf8") };
    } catch {
      return null;
    }
  }
  return null;
}

function listDirs(root: string): string[] {
  if (!existsSync(root)) return [];
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

interface ScanOptions {
  builtinRoot?: string;
  /** `<workspace>/.agents/skills` */
  projectRoot?: string | null;
  /** 工作区根，用来把项目级技能显示成相对路径 */
  workspaceRoot?: string | null;
  userRoot?: string | null;
  /** 该技能是否启用（来自 skills-state；缺省启用） */
  isEnabled?: (id: string) => boolean;
}

function makeEntry(args: {
  source: SkillSource;
  name: string;
  dirAbs: string;
  fileAbs: string;
  text: string;
  enabledFile: boolean;
  displayPath: string;
  modePack?: ModeId;
  isEnabled?: (id: string) => boolean;
}): SkillEntry | null {
  const spec = parseSkill(args.text, args.name);
  const id = skillId(args.source, args.name);
  const enabled = args.enabledFile && (args.isEnabled ? args.isEnabled(id) : true);
  const modes = args.modePack ? [args.modePack] : spec.modes;
  let bytes = 0;
  try {
    bytes = statSync(args.fileAbs).size;
  } catch {
    // 读不到大小不影响列出
  }
  return {
    id,
    name: spec.name || args.name,
    description: spec.description,
    path: args.displayPath,
    enabled,
    errors: spec.errors,
    ...(spec.warnings.length > 0 ? { warnings: spec.warnings } : {}),
    source: args.source,
    modes,
    readonly: args.source === "builtin",
    bytes,
    dirAbs: args.dirAbs,
    fileAbs: args.fileAbs,
    spec,
    ...(args.modePack ? { modePack: args.modePack } : {}),
  };
}

/** 扫内置包：`<root>/<mode>/<name>/SKILL.md`。 */
export function scanBuiltinSkills(root: string | undefined, isEnabled?: (id: string) => boolean): SkillEntry[] {
  if (!root) return [];
  const out: SkillEntry[] = [];
  for (const mode of listDirs(root)) {
    if (mode !== "research" && mode !== "developer" && mode !== "office" && mode !== "creative") continue;
    const modeDir = join(root, mode);
    for (const name of listDirs(modeDir)) {
      const dir = join(modeDir, name);
      const found = readSkillFile(dir);
      if (!found) continue;
      const entry = makeEntry({
        source: "builtin",
        name,
        dirAbs: dir,
        fileAbs: found.file,
        text: found.text,
        enabledFile: !found.disabled,
        displayPath: `builtin:${mode}/${name}`,
        modePack: mode,
        isEnabled,
      });
      if (entry) out.push(entry);
    }
  }
  return out;
}

/** 扫项目级：`<root>/<name>/SKILL.md`（root 已经是 .agents/skills）。 */
export function scanSkillFolder(
  root: string | null | undefined,
  source: "project" | "user",
  workspaceRoot: string | null,
  isEnabled?: (id: string) => boolean,
): SkillEntry[] {
  if (!root) return [];
  const out: SkillEntry[] = [];
  for (const name of listDirs(root)) {
    const dir = join(root, name);
    const found = readSkillFile(dir);
    if (!found) continue;
    const display =
      source === "project" && workspaceRoot
        ? relative(workspaceRoot, found.file).replace(/\\/g, "/")
        : `~/.agents/skills/${name}/${found.disabled ? DISABLED_FILE : SKILL_FILE}`;
    const entry = makeEntry({
      source,
      name,
      dirAbs: dir,
      fileAbs: found.file,
      text: found.text,
      enabledFile: !found.disabled,
      displayPath: display,
      isEnabled,
    });
    if (entry) out.push(entry);
  }
  return out;
}

/**
 * 合并三个来源。返回的列表里同名只保留优先级最高的那个可见，
 * 其余标 `shadowed: true` 仍然列出（界面上显示为「被覆盖」）。
 */
export function scanAllSkills(opts: ScanOptions): SkillEntry[] {
  const builtin = scanBuiltinSkills(opts.builtinRoot, opts.isEnabled);
  const project = scanSkillFolder(opts.projectRoot ?? null, "project", opts.workspaceRoot ?? null, opts.isEnabled);
  const user = scanSkillFolder(opts.userRoot ?? null, "user", null, opts.isEnabled);

  const rank: Record<SkillSource, number> = { project: 0, user: 1, builtin: 2 };
  const all = [...project, ...user, ...builtin];
  const best = new Map<string, SkillEntry>();
  for (const entry of all) {
    const current = best.get(entry.name);
    if (!current || rank[entry.source] < rank[current.source]) best.set(entry.name, entry);
  }
  for (const entry of all) {
    const winner = best.get(entry.name);
    if (winner && winner.id !== entry.id) entry.shadowed = true;
  }

  const sourceOrder: Record<SkillSource, number> = { project: 0, user: 1, builtin: 2 };
  return all.sort((a, b) => {
    if (a.source !== b.source) return sourceOrder[a.source] - sourceOrder[b.source];
    if (a.modePack !== b.modePack) return (a.modePack ?? "").localeCompare(b.modePack ?? "");
    return a.name.localeCompare(b.name);
  });
}

/** 下发给渲染层时去掉内部绝对路径。 */
export function toSkillInfo(entry: SkillEntry): SkillInfo {
  const { dirAbs, fileAbs, spec, modePack, ...info } = entry;
  void dirAbs;
  void fileAbs;
  void spec;
  void modePack;
  return info;
}
