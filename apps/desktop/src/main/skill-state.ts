import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * 技能启用状态（M5-03）。
 *
 * 只记 **停用的 id**（`source:name`），不记启用的：
 * 新装进来的技能默认就是可用的，不用等人去勾一下——反过来会让人纳闷“为什么加了不生效”。
 *
 * 文件：`%APPDATA%/omcp/skills-state.json`（全局，不分工作区）。
 * 原子写：tmp → rename；坏了当空表，不影响任何技能可用。
 */

export interface SkillStateFile {
  version: 1;
  /** 停用的技能 id 列表 */
  disabled: string[];
  /** 是否由技能中心按模式接管 pi 的技能加载（默认 true） */
  managed?: boolean;
}

const MAX_DISABLED = 2000;

export function emptyState(): SkillStateFile {
  return { version: 1, disabled: [], managed: true };
}

export function statePath(userDataDir: string): string {
  return join(userDataDir, "skills-state.json");
}

export function normalizeState(raw: unknown): SkillStateFile {
  if (!raw || typeof raw !== "object") return emptyState();
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.disabled) ? obj.disabled : [];
  const disabled: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string" || !item.trim()) continue;
    const id = item.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    disabled.push(id);
    if (disabled.length >= MAX_DISABLED) break;
  }
  return {
    version: 1,
    disabled,
    managed: obj.managed === false ? false : true,
  };
}

export function loadSkillState(userDataDir: string): SkillStateFile {
  const file = statePath(userDataDir);
  try {
    if (!existsSync(file)) return emptyState();
    return normalizeState(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return emptyState();
  }
}

export function saveSkillState(userDataDir: string, state: SkillStateFile): { ok: boolean; error?: string } {
  const file = statePath(userDataDir);
  try {
    mkdirSync(dirname(file), { recursive: true });
    const clean = normalizeState(state);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(clean, null, 2) + "\n", "utf8");
    renameSync(tmp, file);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export function isDisabled(state: SkillStateFile, id: string): boolean {
  return state.disabled.includes(id);
}

/** 改一个技能的启用状态；返回新状态（不改文件）。 */
export function withEnabled(state: SkillStateFile, id: string, enabled: boolean): SkillStateFile {
  const set = new Set(state.disabled);
  if (enabled) set.delete(id);
  else set.add(id);
  const next: SkillStateFile = { version: 1, disabled: [...set] };
  if (state.managed === false) next.managed = false;
  return next;
}

/** 只改「是否受管」。 */
export function withManaged(state: SkillStateFile, managed: boolean): SkillStateFile {
  return { ...state, managed };
}
