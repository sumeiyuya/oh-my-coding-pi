import type { AgentSource, ModeId } from "@oh-my-coding-pi/shared";

/**
 * 子代理协议（M6-01）。
 *
 * 名册就是一组 Markdown：frontmatter 说「叫什么、什么时候用、给哪些工具、在哪些模式」，
 * 正文是子代理的 system prompt。
 *
 * 校验分级与技能一致：`errors` 让条目不可用，`warnings` 只提示。
 * 正文为空是 **error**——没有职责说明的子代理等于让模型自由发挥。
 */

export const AGENT_NAME_RE = /^[a-z0-9-]{1,64}$/;
export const AGENT_DESCRIPTION_MAX = 512;
export const AGENT_PROMPT_MAX = 20_000;

export const ALL_MODES: ModeId[] = ["research", "developer", "office", "creative"];

/** 只读工具：子代理默认能拿到的全部 */
export const READ_ONLY_TOOLS = ["read", "grep", "find", "ls", "glob"] as const;
export const READ_ONLY = new Set<string>(READ_ONLY_TOOLS);

/** 写类/危险工具：父会话不是 allow-all 时一律不给 */
export const WRITE_TOOLS = new Set(["write", "edit", "bash", "run_code", "notebook", "kernel"]);

export interface AgentSpec {
  name: string;
  description: string;
  tools: string[];
  model: string;
  modes: ModeId[];
  prompt: string;
  extra: Record<string, string>;
  errors: string[];
  warnings: string[];
}

export function isMode(value: unknown): value is ModeId {
  return typeof value === "string" && (ALL_MODES as string[]).includes(value);
}

export function parseModes(raw: string | undefined): { modes: ModeId[]; errors: string[] } {
  if (!raw || !raw.trim()) return { modes: [], errors: [] };
  const parts = raw
    .replace(/^\[|\]$/g, "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const modes: ModeId[] = [];
  const errors: string[] = [];
  for (const part of parts) {
    if (isMode(part)) {
      if (!modes.includes(part)) modes.push(part);
    } else {
      errors.push(`modes 里有未知模式：${part}`);
    }
  }
  return { modes, errors };
}

export interface ParsedFrontmatter {
  data: Record<string, string>;
  body: string;
  error?: string;
}

export function parseFrontmatter(text: string): ParsedFrontmatter {
  const normalized = String(text ?? "").replace(/^\uFEFF/, "");
  if (!normalized.startsWith("---")) return { data: {}, body: normalized, error: "缺少 frontmatter（文件应以 --- 开头）" };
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

export function parseAgent(text: string, expectedName?: string): AgentSpec {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = parseFrontmatter(text);
  if (parsed.error) errors.push(parsed.error);

  const name = (parsed.data.name ?? "").trim();
  const description = (parsed.data.description ?? "").trim();
  const prompt = parsed.body.trim();

  if (!name) errors.push("frontmatter 缺少 name");
  else if (!AGENT_NAME_RE.test(name)) errors.push("name 只能是小写字母、数字与连字符，且 ≤ 64 字符");
  else if (expectedName && name !== expectedName) errors.push(`name（${name}）与文件名（${expectedName}）不一致`);

  if (!description) errors.push("frontmatter 缺少 description（模型靠它判断什么时候该派它）");
  else if (description.length > AGENT_DESCRIPTION_MAX) errors.push(`description 超过 ${AGENT_DESCRIPTION_MAX} 字符`);

  if (!prompt) errors.push("正文（system prompt）不能为空——没有职责说明的子代理只会自由发挥");
  else if (prompt.length > AGENT_PROMPT_MAX) errors.push(`system prompt 超过 ${AGENT_PROMPT_MAX} 字符`);

  const tools = (parsed.data.tools ?? "")
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tools.length === 0) warnings.push("没有声明 tools，默认只给只读工具");

  const model = (parsed.data.model ?? "inherit").trim() || "inherit";
  if (model !== "inherit" && !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._:-]+$/.test(model)) {
    warnings.push("model 建议写成 inherit 或 provider/model；其它写法会原样传给 pi");
  }

  const modes = parseModes(parsed.data.modes);
  errors.push(...modes.errors);

  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (!["name", "description", "tools", "model", "modes"].includes(key)) extra[key] = value;
  }

  return {
    name: name || (expectedName ?? ""),
    description,
    tools,
    model,
    modes: modes.modes,
    prompt,
    extra,
    errors,
    warnings,
  };
}

export function serializeAgent(spec: {
  name: string;
  description: string;
  tools: string[];
  model: string;
  modes: ModeId[];
  prompt: string;
  extra?: Record<string, string>;
}): string {
  const lines = ["---", `name: ${spec.name}`, `description: ${spec.description}`];
  if (spec.tools.length > 0) lines.push(`tools: ${spec.tools.join(", ")}`);
  if (spec.model && spec.model !== "inherit") lines.push(`model: ${spec.model}`);
  if (spec.modes.length > 0) lines.push(`modes: ${spec.modes.join(", ")}`);
  for (const [key, value] of Object.entries(spec.extra ?? {})) {
    if (["name", "description", "tools", "model", "modes"].includes(key)) continue;
    lines.push(`${key}: ${value}`);
  }
  lines.push("---", "");
  return `${lines.join("\n")}\n${spec.prompt.replace(/\s*$/, "\n")}`;
}

export function agentId(source: AgentSource, name: string): string {
  return `${source}:${name}`;
}

export function parseAgentId(id: string): { source: AgentSource; name: string } | null {
  const idx = id.indexOf(":");
  if (idx <= 0) return null;
  const source = id.slice(0, idx);
  const name = id.slice(idx + 1);
  if (source !== "builtin" && source !== "project" && source !== "user") return null;
  if (!name) return null;
  return { source, name };
}
