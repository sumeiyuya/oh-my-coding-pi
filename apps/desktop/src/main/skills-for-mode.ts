import type { ModeId } from "@oh-my-coding-pi/shared";

import type { SkillEntry } from "./skill-index.ts";

/**
 * 按模式选技能（M5-04）。
 *
 * 规则（与 docs/m5-plan.md §4 一致）：
 * 1. 先剔除被遮蔽（同名但优先级低）与校验失败（errors 非空）的；
 * 2. 模式匹配：内置技能的 mode 来自目录包，项目/用户级来自 frontmatter，空 = 全模式；
 * 3. 未信任本项目时**不加载任何项目级技能**（ADR-036 不变）；
 * 4. 输出按「项目 → 用户 → 内置」排序，pi 的同名冲突时先到先得。
 *
 * 纯函数：不碰磁盘，验收脚本可以直接拿它算「应该传哪几个 --skill」。
 */

export interface SelectOptions {
  mode: ModeId;
  trustProject: boolean;
}

export function isVisibleInMode(entry: SkillEntry, mode: ModeId): boolean {
  if (entry.modes.length === 0) return true;
  return entry.modes.includes(mode);
}

export function selectSkills(entries: SkillEntry[], opts: SelectOptions): SkillEntry[] {
  const order: Record<string, number> = { project: 0, user: 1, builtin: 2 };
  return entries
    .filter((e) => !e.shadowed)
    .filter((e) => e.enabled)
    .filter((e) => e.errors.length === 0)
    .filter((e) => (e.source === "project" ? opts.trustProject : true))
    .filter((e) => isVisibleInMode(e, opts.mode))
    .sort((a, b) => (order[a.source] ?? 9) - (order[b.source] ?? 9) || a.name.localeCompare(b.name));
}

/** pi 的 `--skill` 要的是目录（或 SKILL.md），这里统一给目录。 */
export function skillDirs(entries: SkillEntry[]): string[] {
  return entries.map((e) => e.dirAbs);
}

/** 同样的集合用名字表示，给界面/验收看「这一模式到底加载了哪些」。 */
export function skillNames(entries: SkillEntry[]): string[] {
  return entries.map((e) => e.name);
}

/** 两个技能集是否相同（决定要不要重启 pi）：按 id 与顺序比。 */
export function sameSkillSet(a: SkillEntry[], b: SkillEntry[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((entry, i) => entry.id === b[i]!.id);
}
