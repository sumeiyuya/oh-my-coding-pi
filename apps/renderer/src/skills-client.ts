import type { ModeId } from "@oh-my-coding-pi/shared";

/**
 * 技能编辑器的客户端逻辑（M5-07）。
 *
 * 只做「拆分 / 校验」两件纯事：
 * - 主进程已经把 SKILL.md 的原文给到界面，这里把 frontmatter 与正文分开；
 * - 编辑时实时校验给出红点，保存后由主进程再验一遍（两边规则要一致）。
 */

export const MODE_LABELS: Record<string, string> = {
  research: "科研",
  developer: "开发",
  office: "办公",
  creative: "创作",
};

export const SKILL_NAME_RE = /^[a-z0-9-]{1,64}$/;
export const DESCRIPTION_MAX = 1024;

/** 去掉 frontmatter，只留正文（`---` 未闭合时原样返回）。 */
export function splitSkillText(text: string): { head: string; body: string } {
  const normalized = String(text ?? "").replace(/^\uFEFF/, "");
  if (!normalized.startsWith("---")) return { head: "", body: normalized };
  const end = normalized.indexOf("\n---", 3);
  if (end < 0) return { head: "", body: normalized };
  return {
    head: normalized.slice(3, end),
    body: normalized.slice(end + 4).replace(/^(?:[ \t]*\r?\n)+/, ""),
  };
}

/** 从 frontmatter 里取一个键（只支持 `key: value`）。 */
export function headValue(head: string, key: string): string {
  for (const line of head.split(/\r?\n/)) {
    const m = new RegExp(`^${key}\\s*:\\s*(.*)$`, "i").exec(line.trim());
    if (m) return m[1]!.trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

export function headModes(head: string): ModeId[] {
  const raw = headValue(head, "modes");
  if (!raw) return [];
  return raw
    .replace(/^\[|\]$/g, "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s): s is ModeId => s === "research" || s === "developer" || s === "office" || s === "creative");
}

export interface SkillDraft {
  name: string;
  description: string;
  modes: string[];
  body: string;
}

/** 编辑时校验；返回 errors（不可存）与 warnings（可存但要提示）。 */
export function validateDraft(draft: SkillDraft, dirName?: string): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const name = draft.name.trim();
  if (!name) errors.push("name 不能为空");
  else if (!SKILL_NAME_RE.test(name)) errors.push("name 只能是小写字母、数字与连字符，≤ 64 字符");
  else if (dirName && name !== dirName) errors.push(`name 必须与目录名一致（当前目录：${dirName}）`);

  const desc = draft.description.trim();
  if (!desc) errors.push("description 必填——模型靠它判断何时使用");
  else if (desc.length > DESCRIPTION_MAX) errors.push(`description 超过 ${DESCRIPTION_MAX} 字符`);
  else if (desc.length < 12) warnings.push("description 太短，模型可能判断不出何时该用");

  for (const mode of draft.modes) {
    if (!(mode in MODE_LABELS)) errors.push(`未知模式：${mode}`);
  }

  if (!draft.body.trim()) warnings.push("正文是空的，技能被触发后没有步骤可执行");
  return { errors, warnings };
}

/** 「当前模式是否能用到这条技能」——列表里给一个直观标记。 */
export function visibleInMode(skill: { modes: string[]; source: string; shadowed?: boolean; enabled: boolean; errors: string[] }, mode: string, trustProject: boolean): boolean {
  if (skill.shadowed || !skill.enabled || skill.errors.length > 0) return false;
  if (skill.source === "project" && !trustProject) return false;
  return skill.modes.length === 0 || skill.modes.includes(mode);
}
