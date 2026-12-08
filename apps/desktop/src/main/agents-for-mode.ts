import { READ_ONLY, READ_ONLY_TOOLS } from "./agent-spec.ts";
import type { AgentEntry } from "./agent-index.ts";

/**
 * 按模式选子代理 + 工具交集（M6-03 / M6-04）。
 *
 * 两条硬规则，任何一条都不为「功能更全」让步：
 * 1. **工具不超父级**：子代理能用的工具 = 名册声明 ∩ 父会话可用工具；
 *    父会话不是 allow-all 时，再收窄到只读集——子进程里没有审批通道，
 *    放一个写类工具进去就等于给了一条绕过审批的后门。
 * 2. 父会话只读时，连声明里的只读工具也要在父的清单里（父没有 read 就都不给）。
 */

export interface SelectAgentsOptions {
  mode: string;
  trustProject: boolean;
}

export function isVisibleInMode(entry: AgentEntry, mode: string): boolean {
  if (entry.modes.length === 0) return true;
  return entry.modes.includes(mode);
}

export function selectAgents(entries: AgentEntry[], opts: SelectAgentsOptions): AgentEntry[] {
  const order: Record<string, number> = { project: 0, user: 1, builtin: 2 };
  return entries
    .filter((e) => !e.shadowed)
    .filter((e) => e.enabled)
    .filter((e) => e.errors.length === 0)
    .filter((e) => (e.source === "project" ? opts.trustProject : true))
    .filter((e) => isVisibleInMode(e, opts.mode))
    .sort((a, b) => (order[a.source] ?? 9) - (order[b.source] ?? 9) || a.name.localeCompare(b.name));
}

export function agentNames(entries: AgentEntry[]): string[] {
  return entries.map((e) => e.name);
}

/**
 * 计算一个子代理实际能拿到的工具。
 *
 * @param declared     名册里写的工具（空 = 只读集）
 * @param parentMode   父会话权限档（deny-risky / ask-risky / allow-all）
 * @param parentTools  父会话当前激活的工具（可选；给了就取交集）
 */
export function toolsForAgent(
  declared: string[],
  parentMode: string | undefined,
  parentTools?: string[],
): { tools: string[]; dropped: string[] } {
  const wants = declared.length > 0 ? declared : [...READ_ONLY_TOOLS];
  const allowedByMode = parentMode === "allow-all" ? null : READ_ONLY;
  const parent = parentTools && parentTools.length > 0 ? new Set(parentTools) : null;

  const tools: string[] = [];
  const dropped: string[] = [];
  for (const tool of wants) {
    const allowed = (allowedByMode === null || allowedByMode.has(tool)) && (parent === null || parent.has(tool));
    if (allowed) tools.push(tool);
    else dropped.push(tool);
  }

  // 一个都不剩时退回只读集里父会话确实有的那几个；再没有就留空（由调用方决定是否拒绝）
  if (tools.length === 0) {
    for (const tool of READ_ONLY_TOOLS) {
      if (parent === null || parent.has(tool)) tools.push(tool);
    }
  }
  return { tools: [...new Set(tools)], dropped: [...new Set(dropped)] };
}

/** 子代理是否可以在当前父会话下运行（父只读且子声明全是写类 → 不能）。 */
export function canRunAgent(entry: AgentEntry, parentMode: string | undefined, parentTools?: string[]): boolean {
  const plan = toolsForAgent(entry.tools, parentMode, parentTools);
  return plan.tools.length > 0;
}
