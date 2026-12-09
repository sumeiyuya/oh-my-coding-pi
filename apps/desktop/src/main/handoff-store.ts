import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HandoffSummary } from "@oh-my-coding-pi/shared";

import { handoffFileName, parseHandoffName, renderHandoff, type NormalizedHandoff } from "./handoff.ts";

/**
 * 接力包落盘（M7-02）。
 *
 * 位置：`<workspace>/.omcp/handoffs/<时间>-<from>-to-<to>.md`。
 * 保留全部历史（接力是有去无回的，但旧包不该被覆盖）；原子写，不设 .bak。
 */

export const HANDOFF_MAX_FILES = 200;

export function handoffsDir(workspaceRoot: string): string {
  return join(workspaceRoot, ".omcp", "handoffs");
}

export function createHandoffFile(
  workspaceRoot: string,
  value: NormalizedHandoff,
): { ok: true; path: string; markdown: string; prompt: string } | { ok: false; error: string } {
  const dir = handoffsDir(workspaceRoot);
  const { markdown, prompt } = renderHandoff(value);
  // 同一秒内同方向再来一次：加 -2 / -3 后缀，绝不覆盖上一份
  const base = handoffFileName(value.fromMode, value.toMode).replace(/\.md$/, "");
  let name = `${base}.md`;
  for (let i = 2; existsSync(join(dir, name)) && i < 100; i += 1) name = `${base}-${i}.md`;
  const abs = join(dir, name);
  try {
    mkdirSync(dir, { recursive: true });
    const tmp = `${abs}.tmp`;
    writeFileSync(tmp, markdown, "utf8");
    renameSync(tmp, abs);
    return { ok: true, path: `.omcp/handoffs/${name}`, markdown, prompt };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

function goalOf(text: string): string {
  const m = /## 目标\s*\n+([^\n]+)/.exec(text);
  return m ? m[1]!.trim().slice(0, 120) : "";
}

function artifactCount(text: string): number {
  const section = /## 产物[\s\S]*?(?=\n## |$)/.exec(text)?.[0] ?? "";
  return (section.match(/^- `/gm) ?? []).length;
}

export function listHandoffs(workspaceRoot: string): HandoffSummary[] {
  const dir = handoffsDir(workspaceRoot);
  if (!existsSync(dir)) return [];
  let names: string[] = [];
  try {
    names = readdirSync(dir)
      .filter((n) => n.endsWith(".md"))
      .sort()
      .reverse()
      .slice(0, HANDOFF_MAX_FILES);
  } catch {
    return [];
  }

  const out: HandoffSummary[] = [];
  for (const name of names) {
    const meta = parseHandoffName(name);
    if (!meta) continue;
    let goal = "";
    let artifacts = 0;
    try {
      const text = readFileSync(join(dir, name), "utf8");
      goal = goalOf(text);
      artifacts = artifactCount(text);
    } catch {
      // 读不了也列出文件名，至少让人知道有这么一次接力
    }
    out.push({ file: name, at: meta.at, fromMode: meta.fromMode, toMode: meta.toMode, goal, artifacts });
  }
  return out;
}

export function readHandoffFile(workspaceRoot: string, file: string): string | null {
  const name = String(file ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  if (!/^[\w.\-]+\.md$/.test(name)) return null;
  if (!parseHandoffName(name)) return null;
  const abs = join(handoffsDir(workspaceRoot), name);
  try {
    const st = statSync(abs);
    if (!st.isFile() || st.size > 256 * 1024) return null;
    return readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}
