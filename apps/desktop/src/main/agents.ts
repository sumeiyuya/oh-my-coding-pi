import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AgentInfo, AgentSaveInput, ModeId, SkillWriteResult } from "@oh-my-coding-pi/shared";

import { scanAllAgents, toAgentInfo, type AgentEntry } from "./agent-index.ts";
import { AGENT_DISABLED_SUFFIX, AGENT_FILE_SUFFIX } from "./agent-index.ts";
import { agentId, parseAgent, parseAgentId, serializeAgent, AGENT_NAME_RE } from "./agent-spec.ts";
import { selectAgents, toolsForAgent } from "./agents-for-mode.ts";

/**
 * 子代理中心的组合层（M6-02～M6-08）。
 *
 * 与技能中心同一套路：三处来源、同名优先级、停用改文件名（子代理扩展只认 `.md`）。
 * 唯一的差别是「可运行性」：一个子代理即便格式正确，也可能因为工具交集为空而不能跑。
 */

export interface AgentContext {
  workspaceRoot: string | null;
  builtinRoot: string | null;
  userDir: string | null;
  /** 父会话权限档，用来算「实际能拿到的工具」 */
  permissionMode: string;
  /** 父会话激活的工具（拿不到就不传，按只读档收窄） */
  parentTools?: string[];
}

export function projectAgentsDir(workspaceRoot: string | null): string | null {
  return workspaceRoot ? join(workspaceRoot, ".omcp", "agents") : null;
}

export function scanAgents(ctx: AgentContext): AgentEntry[] {
  return scanAllAgents({
    builtinRoot: ctx.builtinRoot ?? undefined,
    projectDir: projectAgentsDir(ctx.workspaceRoot),
    userDir: ctx.userDir,
    workspaceRoot: ctx.workspaceRoot,
  });
}

export function listAgents(ctx: AgentContext): AgentInfo[] {
  // 列表里顺手标出「这档权限下实际能把哪些工具给出去」，界面不用再算一遍
  return scanAgents(ctx).map((entry) => {
    const info = toAgentInfo(entry);
    const plan = toolsForAgent(entry.tools, ctx.permissionMode, ctx.parentTools);
    if (plan.dropped.length === 0) return info;
    return { ...info, warnings: [...(info.warnings ?? []), `本档权限下会被裁掉：${plan.dropped.join(", ")}`] };
  });
}

function resolveEntry(entries: AgentEntry[], idOrName: string): AgentEntry | null {
  const parsed = parseAgentId(idOrName);
  if (parsed) return entries.find((e) => e.id === idOrName) ?? null;
  const order: Record<string, number> = { project: 0, user: 1, builtin: 2 };
  return (
    entries
      .filter((e) => e.name === idOrName)
      .sort((a, b) => (order[a.source] ?? 9) - (order[b.source] ?? 9))[0] ?? null
  );
}

export function readAgentText(ctx: AgentContext, idOrName: string): string | null {
  const entry = resolveEntry(scanAgents(ctx), idOrName);
  if (!entry) return null;
  try {
    return readFileSync(entry.fileAbs, "utf8");
  } catch {
    return null;
  }
}

/** 启停：项目/用户级改文件名；内置只读，返回 false 让界面提示「另存为」。 */
export function setAgentEnabled(ctx: AgentContext, idOrName: string, enabled: boolean): boolean {
  const entry = resolveEntry(scanAgents(ctx), idOrName);
  if (!entry || entry.source === "builtin") return false;
  const from = entry.fileAbs;
  const to = join(dirname(from), `${entry.name}${enabled ? AGENT_FILE_SUFFIX : AGENT_DISABLED_SUFFIX}`);
  if (!existsSync(from) || (existsSync(to) && to !== from)) return false;
  try {
    renameSync(from, to);
    return true;
  } catch {
    return false;
  }
}

export function saveAgentText(ctx: AgentContext, input: AgentSaveInput): SkillWriteResult {
  const entry = resolveEntry(scanAgents(ctx), input.id);
  if (!entry) return { ok: false, error: "找不到这个子代理" };
  if (entry.source === "builtin") return { ok: false, error: "内置子代理是随包只读的；可以「另存为项目子代理」再改" };

  const name = input.name.trim();
  if (!AGENT_NAME_RE.test(name)) return { ok: false, error: "name 只能是小写字母、数字与连字符，且 ≤ 64 字符" };
  if (name !== entry.name) return { ok: false, error: "改名请用「另存为」——直接改 name 会让文件名与 frontmatter 对不上" };

  const modes = input.modes.filter((m): m is ModeId =>
    m === "research" || m === "developer" || m === "office" || m === "creative",
  );

  const text = serializeAgent({
    name,
    description: input.description.trim(),
    tools: input.tools.map((t) => t.trim()).filter(Boolean),
    model: input.model.trim() || "inherit",
    modes,
    prompt: input.systemPrompt,
    extra: entry.spec.extra,
  });

  const spec = parseAgent(text, entry.name);
  try {
    mkdirSync(dirname(entry.fileAbs), { recursive: true });
    if (existsSync(entry.fileAbs)) copyFileSync(entry.fileAbs, `${entry.fileAbs}.bak`);
    const tmp = `${entry.fileAbs}.tmp`;
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, entry.fileAbs);
    return {
      ok: true,
      ...(spec.errors.length > 0
        ? { warnings: spec.errors }
        : spec.warnings.length > 0
          ? { warnings: spec.warnings }
          : {}),
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

const TEMPLATE = (name: string) => `# ${name}

你是${name}。只做这一件事，产出要能被主对话直接引用。

## 工作方式

1. 先确认输入（文件、范围、口径），缺什么就明说。
2. 按下面的口径产出结论，每条给依据。
3. 不确定的放「待核实」，不要混进结论。

## 输出

- 结论（一句话）
- 依据（带位置）
- 待核实清单

## 不要

- 不要改文件（你只有只读工具）
- 不要编造数字或引用
`;

export function createAgent(
  workspaceRoot: string | null,
  slug: string,
  description: string,
  modes: ModeId[] = [],
): string | null {
  if (!workspaceRoot) return null;
  const name = slug.trim().toLowerCase();
  if (!AGENT_NAME_RE.test(name)) return null;
  const dir = join(workspaceRoot, ".omcp", "agents");
  const file = join(dir, `${name}${AGENT_FILE_SUFFIX}`);
  if (existsSync(file) || existsSync(join(dir, `${name}${AGENT_DISABLED_SUFFIX}`))) return null;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      file,
      serializeAgent({
        name,
        description: description.trim() || "（写清什么时候该派这个子代理）",
        tools: ["read", "grep", "find", "ls", "glob"],
        model: "inherit",
        modes,
        prompt: TEMPLATE(name),
      }),
      "utf8",
    );
    return name;
  } catch {
    return null;
  }
}

/** 内置 → 项目级副本（之后的编辑落在这份上）。 */
export function saveBuiltinAgentAsProject(
  ctx: AgentContext,
  id: string,
  newName?: string,
): { ok: boolean; name?: string; error?: string } {
  if (!ctx.workspaceRoot) return { ok: false, error: "没有打开工作区" };
  const entry = resolveEntry(scanAgents(ctx), id);
  if (!entry) return { ok: false, error: "找不到这个子代理" };
  const name = (newName ?? `${entry.name}-copy`).trim().toLowerCase();
  if (!AGENT_NAME_RE.test(name)) return { ok: false, error: "name 不合法" };
  const dir = join(ctx.workspaceRoot, ".omcp", "agents");
  const file = join(dir, `${name}${AGENT_FILE_SUFFIX}`);
  if (existsSync(file)) return { ok: false, error: "同名子代理已存在" };
  try {
    mkdirSync(dir, { recursive: true });
    const spec = entry.spec;
    writeFileSync(
      file,
      serializeAgent({
        name,
        description: spec.description,
        tools: spec.tools,
        model: spec.model,
        modes: spec.modes,
        prompt: spec.prompt,
        extra: spec.extra,
      }),
      "utf8",
    );
    return { ok: true, name };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** 当前模式会派得出去的子代理（界面显示与验收用）。 */
export function agentsForMode(ctx: AgentContext, mode: string, trustProject: boolean): { names: string[]; entries: AgentEntry[] } {
  const selected = selectAgents(scanAgents(ctx), { mode, trustProject });
  return { names: selected.map((e) => e.name), entries: selected };
}

export { agentId };
