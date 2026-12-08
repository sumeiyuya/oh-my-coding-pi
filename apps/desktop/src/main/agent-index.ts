import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import type { AgentInfo, AgentSource, ModeId } from "@oh-my-coding-pi/shared";

import { agentId, parseAgent } from "./agent-spec.ts";
import type { AgentSpec } from "./agent-spec.ts";

/**
 * 子代理名册扫描（M6-02）。
 *
 * 三处来源，同名优先级 项目 > 用户 > 内置：
 * - 内置：`builtin-agents/<mode>/<name>.md`，模式由目录决定，只读；
 * - 项目：`<workspace>/.omcp/agents/<name>.md`，可写；
 * - 用户：`%APPDATA%/omcp/agents/<name>.md`，可写。
 *
 * 停用用文件名：`<name>.md.disabled`（pi 的代理扩展只认 `.md`，改名即停用）。
 */

export const AGENT_FILE_SUFFIX = ".md";
export const AGENT_DISABLED_SUFFIX = ".md.disabled";

export interface AgentEntry extends AgentInfo {
  fileAbs: string;
  spec: AgentSpec;
  modePack?: ModeId;
}

function readAgentFile(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function listFiles(dir: string | null | undefined): string[] {
  if (!dir || !existsSync(dir)) return [];
  try {
    return readdirSync(dir).filter((n) => n.endsWith(AGENT_FILE_SUFFIX) || n.endsWith(AGENT_DISABLED_SUFFIX)).sort();
  } catch {
    return [];
  }
}

function nameOf(file: string): string {
  return file.replace(AGENT_DISABLED_SUFFIX, "").replace(AGENT_FILE_SUFFIX, "");
}

function makeEntry(args: {
  source: AgentSource;
  file: string;
  fileAbs: string;
  display: string;
  modePack?: ModeId;
  isEnabled?: (id: string) => boolean;
}): AgentEntry | null {
  const text = readAgentFile(args.fileAbs);
  if (text === null) return null;
  const name = nameOf(args.file);
  const spec = parseAgent(text, name);
  const id = agentId(args.source, name);
  const disabledFile = args.file.endsWith(AGENT_DISABLED_SUFFIX);
  const enabled = !disabledFile && (args.isEnabled ? args.isEnabled(id) : true);
  let bytes = 0;
  try {
    bytes = statSync(args.fileAbs).size;
  } catch {
    // 读不到大小不影响列出
  }
  return {
    id,
    name: spec.name || name,
    description: spec.description,
    path: args.display,
    enabled,
    errors: spec.errors,
    ...(spec.warnings.length > 0 ? { warnings: spec.warnings } : {}),
    source: args.source,
    modes: args.modePack ? [args.modePack] : spec.modes,
    tools: spec.tools,
    model: spec.model,
    readonly: args.source === "builtin",
    bytes,
    fileAbs: args.fileAbs,
    spec,
    ...(args.modePack ? { modePack: args.modePack } : {}),
  };
}

export function scanBuiltinAgents(root: string | undefined, isEnabled?: (id: string) => boolean): AgentEntry[] {
  if (!root || !existsSync(root)) return [];
  const out: AgentEntry[] = [];
  for (const mode of readdirSync(root)) {
    if (mode !== "research" && mode !== "developer" && mode !== "office" && mode !== "creative") continue;
    const modeDir = join(root, mode);
    for (const file of listFiles(modeDir)) {
      const entry = makeEntry({
        source: "builtin",
        file,
        fileAbs: join(modeDir, file),
        display: `builtin:${mode}/${nameOf(file)}`,
        modePack: mode as ModeId,
        isEnabled,
      });
      if (entry) out.push(entry);
    }
  }
  return out;
}

export function scanAgentFolder(
  dir: string | null | undefined,
  source: "project" | "user",
  workspaceRoot: string | null,
  isEnabled?: (id: string) => boolean,
): AgentEntry[] {
  const out: AgentEntry[] = [];
  for (const file of listFiles(dir)) {
    const abs = join(dir!, file);
    const display =
      source === "project" && workspaceRoot
        ? relative(workspaceRoot, abs).replace(/\\/g, "/")
        : `~/.omcp/agents/${file}`;
    const entry = makeEntry({ source, file, fileAbs: abs, display, isEnabled });
    if (entry) out.push(entry);
  }
  return out;
}

export interface ScanAgentsOptions {
  builtinRoot?: string;
  projectDir?: string | null;
  userDir?: string | null;
  workspaceRoot?: string | null;
  isEnabled?: (id: string) => boolean;
}

export function scanAllAgents(opts: ScanAgentsOptions): AgentEntry[] {
  const builtin = scanBuiltinAgents(opts.builtinRoot, opts.isEnabled);
  const project = scanAgentFolder(opts.projectDir, "project", opts.workspaceRoot ?? null, opts.isEnabled);
  const user = scanAgentFolder(opts.userDir, "user", opts.workspaceRoot ?? null, opts.isEnabled);

  const all = [...project, ...user, ...builtin];
  const rank: Record<AgentSource, number> = { project: 0, user: 1, builtin: 2 };
  const best = new Map<string, AgentEntry>();
  for (const entry of all) {
    const current = best.get(entry.name);
    if (!current || rank[entry.source] < rank[current.source]) best.set(entry.name, entry);
  }
  for (const entry of all) {
    const winner = best.get(entry.name);
    if (winner && winner.id !== entry.id) entry.shadowed = true;
  }

  const sourceOrder: Record<AgentSource, number> = { project: 0, user: 1, builtin: 2 };
  return all.sort(
    (a, b) =>
      sourceOrder[a.source] - sourceOrder[b.source] ||
      (a.modePack ?? "").localeCompare(b.modePack ?? "") ||
      a.name.localeCompare(b.name),
  );
}

/** 去掉内部绝对路径，给渲染层。 */
export function toAgentInfo(entry: AgentEntry): AgentInfo {
  const { fileAbs, spec, modePack, ...info } = entry;
  void fileAbs;
  void spec;
  void modePack;
  return info;
}

/** 内置库的根（开发态/打包态由调用方给候选，这里只负责挑第一个存在的）。 */
export function pickExistingRoot(candidates: Array<string | null | undefined>): string | null {
  for (const path of candidates) if (path && existsSync(path)) return path;
  return null;
}

export function agentFileName(name: string): string {
  return `${basename(name)}${AGENT_FILE_SUFFIX}`;
}
