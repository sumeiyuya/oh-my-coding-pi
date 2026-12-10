import type { HandoffArtifact, HandoffInput, ModeId } from "@oh-my-coding-pi/shared";

/**
 * 跨模式接力协议（M7-01）。
 *
 * 一份接力包 = 一段 Markdown：目标、来源与目标模式、产物清单（含复现信息）、
 * 上一会话的统计摘要、下一个会话要遵守的约束。
 *
 * 三条立场：
 * 1. **不复制文件**：只写路径，避免出现两份"真的"；
 * 2. **不搬对话**：上下文只带结论（统计摘要 + 产物），不带聊天记录；
 * 3. **不自动发送**：包生成后放进输入框，人看一眼再发。
 */

export const HANDOFF_MAX_GOAL = 600;
export const HANDOFF_MAX_ARTIFACTS = 40;

export const MODE_NAMES: Record<string, string> = {
  research: "科研",
  developer: "开发",
  office: "办公",
  creative: "创作",
};

function modeName(mode: string): string {
  return MODE_NAMES[mode] ?? mode;
}

function artifactKindLabel(kind: string): string {
  if (kind === "table") return "表格";
  if (kind === "figure") return "图";
  if (kind === "document") return "文档";
  return kind || "文件";
}

function reproLine(artifact: HandoffArtifact): string {
  const bits: string[] = [artifactKindLabel(artifact.kind)];
  const r = artifact.repro;
  if (r?.model) bits.push(`模型：${r.model}`);
  if (r?.policy) bits.push(`权限：${r.policy}`);
  if (r?.kernel) bits.push(`内核：${r.kernel}`);
  const meta = bits.join("；");
  return artifact.note ? `${meta}。${artifact.note}` : meta;
}

export interface NormalizedHandoff {
  goal: string;
  fromMode: string;
  toMode: string;
  artifacts: HandoffArtifact[];
  sourceSession: string | null;
  stats: HandoffInput["stats"];
  note: string;
}

export function normalizeHandoff(input: HandoffInput): { ok: true; value: NormalizedHandoff } | { ok: false; error: string } {
  const goal = String(input?.goal ?? "").trim();
  if (!goal) return { ok: false, error: "先写一句目标：接力过去要做什么" };
  if (goal.length > HANDOFF_MAX_GOAL) return { ok: false, error: `目标超过 ${HANDOFF_MAX_GOAL} 字，请压缩到一句话` };

  const modes = Object.keys(MODE_NAMES);
  if (!modes.includes(String(input?.fromMode))) return { ok: false, error: "来源模式不合法" };
  if (!modes.includes(String(input?.toMode))) return { ok: false, error: "目标模式不合法" };
  if (input.fromMode === input.toMode) return { ok: false, error: "来源与目标模式相同——接力没有意义" };

  const seen = new Set<string>();
  const artifacts: HandoffArtifact[] = [];
  for (const item of input.artifacts ?? []) {
    const path = String(item?.path ?? "").trim().replace(/\\/g, "/");
    if (!path || seen.has(path)) continue;
    if (path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.includes("..")) {
      return { ok: false, error: `产物路径必须是工作区相对路径：${path}` };
    }
    seen.add(path);
    artifacts.push({
      path,
      kind: String(item.kind ?? "other"),
      ...(item.repro ? { repro: item.repro } : {}),
      ...(item.note && item.note.trim() ? { note: item.note.trim().slice(0, 200) } : {}),
    });
    if (artifacts.length >= HANDOFF_MAX_ARTIFACTS) break;
  }

  return {
    ok: true,
    value: {
      goal,
      fromMode: input.fromMode,
      toMode: input.toMode,
      artifacts,
      sourceSession: input.sourceSession ? String(input.sourceSession).split(/[\\/]/).pop() ?? null : null,
      stats: input.stats,
      note: String(input.note ?? "").trim().slice(0, 2000),
    },
  };
}

export interface ArtifactMix {
  tables: number;
  figures: number;
  documents: number;
  other: number;
}

/** 按类型数一遍，后面的「下一步」据此裁剪。 */
export function summarizeArtifacts(artifacts: HandoffArtifact[]): ArtifactMix {
  const mix: ArtifactMix = { tables: 0, figures: 0, documents: 0, other: 0 };
  for (const a of artifacts) {
    if (a.kind === "table") mix.tables += 1;
    else if (a.kind === "figure") mix.figures += 1;
    else if (a.kind === "document") mix.documents += 1;
    else mix.other += 1;
  }
  return mix;
}

/**
 * 每个目标模式的基础步骤 + 按产物类型追加的步骤。
 *
 * 只给**能立刻做**的 2–3 条：说「读表头」比说「继续分析」有用，
 * 说「图直接引用路径」比说「注意图片」有用。没有对应类型的产物就不提。
 */
export function nextSteps(toMode: string, mix: ArtifactMix): string[] {
  const base: Record<string, string[]> = {
    developer: ["把这次分析封成可重跑脚本，放 `analysis/scripts/`，参数与路径写在文件顶部。"],
    office: ["把结论写成报告（`results/reports/`），需要对外发送时只生成草稿。"],
    creative: ["按目标尺寸把图表重新拼版（画布），导出 PNG / PDF 到 `figures/`。"],
    research: ["先核对产物的口径（n、单位、缺失、校正方式），缺什么先问。"],
  };

  const extra: Record<string, string[]> = {};
  if (toMode === "developer") {
    if (mix.tables > 0) extra.developer = ["先读表头与列名，确认单位与缺失口径，再决定脚本的输入约定。", "脚本跑通后用同一份输入重算，与已有表逐列比对；不一致先说明差异。"];
    else if (mix.figures > 0) extra.developer = ["脚本必须能重建这些图；图里的统计量从脚本里算，不要手改数字。"];
  } else if (toMode === "office") {
    if (mix.figures > 0) extra.office = ["图直接引用已有路径，不重新生成；图注沿用原来的 n 与误差棒口径。"];
    else if (mix.tables > 0) extra.office = ["表改成三线表，单位写进表注，小数位统一。"];
    else if (mix.documents > 0) extra.office = ["先合并已有文档里的结论，冲突处标出来问，不要自己选一个。"];
  } else if (toMode === "creative") {
    if (mix.figures > 0) extra.creative = ["面板对齐、留白分级；配色沿用项目色系，不重新配一套。"];
    else if (mix.tables > 0) extra.creative = ["表先转成图（或图 + 表混排），不要直接把整张表贴进画布。"];
  } else if (toMode === "research") {
    if (mix.tables > 0) extra.research = ["逐列核对：单位、缺失、异常值处理是否与原始数据一致。"];
    if (mix.figures > 0) extra.research = [...(extra.research ?? []), "核对图注里的 n、误差棒类型与显著性标记，和统计输出对得上吗。"];
  }

  const steps = [...(base[toMode] ?? []), ...(extra[toMode] ?? [])];
  return steps.slice(0, 3);
}

export function handoffStatsLine(stats: HandoffInput["stats"]): string | null {
  if (!stats) return null;
  const parts: string[] = [];
  if (stats.n !== undefined && stats.n !== null) parts.push(`n = ${stats.n}`);
  if (stats.model) parts.push(`模型：${stats.model}`);
  if (stats.r2 !== undefined && stats.r2 !== null) parts.push(`R² = ${stats.r2}`);
  if (stats.p !== undefined && stats.p !== null) parts.push(`p = ${stats.p}`);
  return parts.length > 0 ? parts.join("，") : null;
}

/** 生成接力包的 Markdown（人看的）与首条消息（模型看的）——同一份事实的两副面孔。 */
export function renderHandoff(value: NormalizedHandoff): { markdown: string; prompt: string } {
  const title = `接力：${modeName(value.fromMode)} → ${modeName(value.toMode)}`;
  const statsLine = handoffStatsLine(value.stats);
  const next = nextSteps(value.toMode, summarizeArtifacts(value.artifacts));

  const lines: string[] = [`# ${title}`, ""];
  lines.push(`- 时间：${new Date().toISOString()}`);
  if (value.sourceSession) lines.push(`- 来源会话：${value.sourceSession}`);
  lines.push(`- 目标模式：${modeName(value.toMode)}`, "");
  lines.push("## 目标", "", value.goal, "");
  if (value.note) lines.push("## 备注", "", value.note, "");

  lines.push("## 产物（已在工作区里，路径相对工作区根）", "");
  if (value.artifacts.length === 0) {
    lines.push("- （没有勾选产物）");
  } else {
    for (const a of value.artifacts) lines.push(`- \`${a.path}\` —— ${reproLine(a)}`);
  }
  lines.push("");

  if (statsLine) lines.push("## 上一会话的统计摘要", "", statsLine, "");

  lines.push("## 下一步（建议）", "");
  next.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
  lines.push("");

  lines.push("## 约束", "");
  lines.push("- 不要重新跑上游分析，除非用户明确要求；先用上面的产物。");
  lines.push("- 不要复制或移动上面的文件——只引用路径。");
  lines.push("- 发现产物缺失或口径不一致时，先说明再动手。");

  const markdown = lines.join("\n") + "\n";

  // 给模型的首条消息更短：去掉元信息，保留目标、产物与约束
  const promptLines: string[] = [`【接力·${modeName(value.toMode)}】${value.goal}`, ""];
  if (value.artifacts.length > 0) {
    promptLines.push("可用产物（相对工作区）：");
    for (const a of value.artifacts) promptLines.push(`- ${a.path}（${artifactKindLabel(a.kind)}）`);
    promptLines.push("");
  }
  if (statsLine) promptLines.push(`上一会话统计：${statsLine}`, "");
  if (next.length > 0) {
    promptLines.push("先从这个方向开始：");
    next.forEach((step, i) => promptLines.push(`${i + 1}. ${step}`));
    promptLines.push("");
  }
  promptLines.push("约束：不要重新跑上游分析、不要复制或移动这些文件；发现缺失先说明。");

  return { markdown, prompt: promptLines.join("\n") };
}

/** 文件名：`<YYYYMMDD-HHmmss>-<from>-to-<to>.md`，字典序即时间序。 */
export function handoffFileName(fromMode: string, toMode: string, date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
  return `${stamp}-${fromMode}-to-${toMode}.md`;
}

/** 从文件名解析元信息（列表用，不必读全文）。 */
export function parseHandoffName(file: string): { at: string; fromMode: string; toMode: string } | null {
  // 末尾的 `-2`/`-3` 是同一秒内重复接力的去重后缀
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(research|developer|office|creative)-to-(research|developer|office|creative)(?:-\d+)?\.md$/.exec(
    file,
  );
  if (!m) return null;
  return {
    at: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`,
    fromMode: m[7]!,
    toMode: m[8]!,
  };
}

export function isMode(value: string): value is ModeId {
  return ["research", "developer", "office", "creative"].includes(value);
}
