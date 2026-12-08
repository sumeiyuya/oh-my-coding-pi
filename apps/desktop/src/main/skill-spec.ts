import type { ModeId, SkillSource } from "@oh-my-coding-pi/shared";

/**
 * 技能协议（M5-01）。
 *
 * 沿用 Agent Skills 规范（pi 的 docs/skills.md），只多一个本项目约定的 `modes`：
 *
 * ```
 * ---
 * name: mixed-model
 * description: 拟合混合模型并给诊断。用户说“重复测量”“随机效应”时使用。
 * modes: research
 * ---
 * ```
 *
 * 校验分级：`errors` 让技能不可用（红），`warnings` 只提示（黄）。
 * 宁可放过一个写得糙的技能，也不要因为格式挑剔就把人写的东西藏起来。
 */

export const SKILL_NAME_RE = /^[a-z0-9-]{1,64}$/;
export const SKILL_DESCRIPTION_MAX = 1024;
export const ALL_MODES: ModeId[] = ["research", "developer", "office", "creative"];

export interface SkillSpec {
  name: string;
  description: string;
  /** 空数组 = 所有模式可见 */
  modes: ModeId[];
  /** 是否只允许 `/skill:name` 显式调用（pi 支持的字段，原样透传） */
  disableModelInvocation?: boolean;
  /** frontmatter 里的其他字段，保存时原样写回 */
  extra: Record<string, string>;
  body: string;
  errors: string[];
  warnings: string[];
}

export function isMode(value: unknown): value is ModeId {
  return typeof value === "string" && (ALL_MODES as string[]).includes(value);
}

/** 解析 `modes:` —— 支持 `research`、`research, office`、`[research, office]`。 */
export function parseModes(raw: string | undefined): { modes: ModeId[]; errors: string[] } {
  if (!raw || !raw.trim()) return { modes: [], errors: [] };
  const cleaned = raw.replace(/^\[|\]$/g, "");
  const parts = cleaned
    .split(/[,;\s]+/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  const modes: ModeId[] = [];
  const errors: string[] = [];
  for (const part of parts) {
    if (isMode(part)) {
      if (!modes.includes(part)) modes.push(part);
    } else {
      errors.push(`modes 里有未知模式：${part}（只认 research / developer / office / creative）`);
    }
  }
  return { modes, errors };
}

export function formatModes(modes: ModeId[]): string {
  return modes.join(", ");
}

export interface ParsedFrontmatter {
  data: Record<string, string>;
  body: string;
  error?: string;
}

/**
 * 手写 frontmatter 解析：只认 `key: value`，不引入 YAML 库。
 * 理由：技能头就四个字段，YAML 的全部能力（锚点、多行标量）在这里只会制造意外。
 */
export function parseFrontmatter(text: string): ParsedFrontmatter {
  const normalized = String(text ?? "").replace(/^\uFEFF/, "");
  if (!normalized.startsWith("---")) {
    return { data: {}, body: normalized, error: "缺少 frontmatter（文件应以 --- 开头）" };
  }
  const end = normalized.indexOf("\n---", 3);
  if (end < 0) return { data: {}, body: normalized, error: "frontmatter 未闭合（缺少结束的 ---）" };
  const head = normalized.slice(3, end);
  const body = normalized.slice(end + 4).replace(/^(?:[ \t]*\r?\n)+/, "");
  const data: Record<string, string> = {};
  for (const line of head.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
    if (m) data[m[1]!.toLowerCase()] = m[2]!.trim().replace(/^["']|["']$/g, "");
  }
  return { data, body };
}

/**
 * 解析 + 校验。
 * `expectedName` 是目录名：frontmatter 的 name 必须与它一致，否则 pi 加载时对不上号。
 */
export function parseSkill(text: string, expectedName?: string): SkillSpec {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = parseFrontmatter(text);
  if (parsed.error) errors.push(parsed.error);

  const name = (parsed.data.name ?? "").trim();
  const description = (parsed.data.description ?? "").trim();
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (key !== "name" && key !== "description" && key !== "modes" && key !== "disable-model-invocation") {
      extra[key] = value;
    }
  }

  if (!name) errors.push("frontmatter 缺少 name");
  else if (!SKILL_NAME_RE.test(name)) errors.push("name 只能是小写字母、数字与连字符，且 ≤ 64 字符");
  else if (expectedName && name !== expectedName) {
    errors.push(`name（${name}）与目录名（${expectedName}）不一致`);
  }

  if (!description) errors.push("frontmatter 缺少 description（模型靠它判断何时使用）");
  else if (description.length > SKILL_DESCRIPTION_MAX) {
    errors.push(`description 超过 ${SKILL_DESCRIPTION_MAX} 字符`);
  }

  const modes = parseModes(parsed.data.modes);
  errors.push(...modes.errors);

  const disable = parsed.data["disable-model-invocation"];
  if (disable && !/^(true|false)$/i.test(disable)) {
    warnings.push("disable-model-invocation 只能是 true / false");
  }

  if (!parsed.body.trim()) warnings.push("正文是空的——只有描述的话，技能被触发后也没事可做");

  return {
    name: name || (expectedName ?? ""),
    description,
    modes: modes.modes,
    ...(disable?.toLowerCase() === "true" ? { disableModelInvocation: true } : {}),
    extra,
    body: parsed.body,
    errors,
    warnings,
  };
}

/** 把结构化字段写回成 SKILL.md 文本（保存时用；保留未知字段）。 */
export function serializeSkill(spec: {
  name: string;
  description: string;
  modes: ModeId[];
  disableModelInvocation?: boolean;
  extra?: Record<string, string>;
  body: string;
}): string {
  const lines = ["---", `name: ${spec.name}`, `description: ${spec.description}`];
  if (spec.modes.length > 0) lines.push(`modes: ${formatModes(spec.modes)}`);
  if (spec.disableModelInvocation) lines.push("disable-model-invocation: true");
  for (const [key, value] of Object.entries(spec.extra ?? {})) {
    if (key === "name" || key === "description" || key === "modes" || key === "disable-model-invocation") continue;
    lines.push(`${key}: ${value}`);
  }
  lines.push("---", "");
  const body = spec.body.replace(/^\r?\n*/, "").replace(/\s*$/, "\n");
  return `${lines.join("\n")}\n${body}`;
}

/** 来源标签：给界面与验收脚本统一口径。 */
export function sourceLabel(source: SkillSource): string {
  if (source === "builtin") return "内置";
  if (source === "project") return "本项目";
  return "用户级";
}

/** 技能唯一 id：`source:name`。同名不同来源必须能区分。 */
export function skillId(source: SkillSource, name: string): string {
  return `${source}:${name}`;
}

export function parseSkillId(id: string): { source: SkillSource; name: string } | null {
  const idx = id.indexOf(":");
  if (idx <= 0) return null;
  const source = id.slice(0, idx);
  const name = id.slice(idx + 1);
  if (source !== "builtin" && source !== "project" && source !== "user") return null;
  if (!name) return null;
  return { source, name };
}
