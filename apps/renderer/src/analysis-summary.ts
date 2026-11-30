/**
 * 会话级分析摘要（M1-03）。
 *
 * 输入是最近一次 `run_code` 的工具调用（args + result），输出「这次跑了什么」：
 * 语言、模型、样本量、R²、p。全部是启发式抽取，抽不到就是空——**不猜数字**。
 *
 * 设计边界：
 * - 只认 `run_code`，别的工具的文本不参与；
 * - 不解析 Markdown 表格、不重算统计，只抄输出里已经写出来的数；
 * - `Adj. R-squared` 不当作主 R²；
 * - 每命中一项都留一行原文，界面上可以核对，避免“摘要和输出对不上”。
 */

export type AnalysisLanguage = "python" | "r";

export interface AnalysisSummary {
  language: AnalysisLanguage | null;
  /** 规范化后的模型名（混合效应模型 / 线性模型 / 方差分析 …） */
  model: string | null;
  /** 样本量 */
  n: number | null;
  /** 决定系数 R²（0..1） */
  r2: number | null;
  /** p 值（只抄输出里的数，不判断显著性） */
  p: number | null;
  /** 命中的原文行，用于折叠核对 */
  evidence: string[];
}

/** 顺序有讲究：先认混合效应，再认广义线性，最后才是普通线性（避免 lm 抢 mixedlm）。 */
const MODELS: Array<{ re: RegExp; label: string }> = [
  { re: /\b(?:mixedlm|mixed_?lm|lmerTest|lmer|glmer|nlmer|lme)\s*\(/i, label: "混合效应模型" },
  { re: /\b(?:smf\.)?(?:glm|logit|probit|negbin)\s*\(/i, label: "广义线性模型" },
  { re: /\b(?:smf\.)?(?:ols|lm)\s*\(/i, label: "线性模型" },
  { re: /\b(?:aov|anova)\s*\(/i, label: "方差分析" },
  { re: /\b(?:t\.test|ttest_ind|ttest_rel|ttest_1samp)\s*\(/i, label: "t 检验" },
  { re: /\b(?:cor\.test|pearsonr|spearmanr|kendalltau)\s*\(/i, label: "相关分析" },
];

const N_PATTERNS: RegExp[] = [
  /\bNumber of obs(?:ervations)?:\s*(\d{1,7})/i,
  /\bObservations:\s*(\d{1,7})/i,
  // “样本量: 8” 与 “样本量: n: 8” 两种写法都见过
  /样本量\s*[:：=]?\s*(?:n\s*[:：=]\s*)?(\d{1,7})/,
  /\b[nN]\s*[:：=]\s*(\d{1,7})\b/,
  /\b(\d{1,7})\s+observations?\b/i,
];

/** `Adj. R-squared` 前面有 5 个字符，用 lookbehind 排除，避免把校正值当主值。 */
const R2_PATTERNS: RegExp[] = [
  /(?<!Adj\. )R-squared\s*[:：=]\s*([\d.]+)/i,
  /R(?:²|\^2)\s*[:：=]\s*([\d.]+)/i,
  /\br2\s*[:：=]\s*([\d.]+)/i,
];

const P_PATTERNS: RegExp[] = [
  /\bp(?:\s*-?\s*value)?\s*[<>=≤≥]\s*(0?\.\d+)/i,
  /\bp(?:\s*-?\s*value)?\s*[:：=]\s*(0?\.\d+)/i,
];

function lineAround(text: string, index: number, len: number): string {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", index + len);
  const line = text.slice(start, end < 0 ? text.length : end).trim().replace(/\s+/g, " ");
  return line.length > 100 ? `${line.slice(0, 100)}…` : line;
}

function firstMatch(text: string, patterns: RegExp[]): { value: string; line: string } | null {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m?.[1]) return { value: m[1], line: lineAround(text, m.index, m[0].length) };
  }
  return null;
}

function toNumber(raw: string | null): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** 从 args 里取出代码文本：JSON 的 code/source/input 字段，取不到就用原文。 */
function codeOf(args: string): string {
  try {
    const parsed: unknown = JSON.parse(args);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      for (const key of ["code", "source", "input"]) {
        const v = rec[key];
        if (typeof v === "string" && v.trim()) return v;
      }
    }
  } catch {
    // 非 JSON：用原文
  }
  return args;
}

function languageOf(args: string): AnalysisLanguage | null {
  try {
    const parsed: unknown = JSON.parse(args);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const value = (parsed as Record<string, unknown>).language;
      if (typeof value === "string") {
        const v = value.trim().toLowerCase();
        if (v === "r") return "r";
        if (v === "python") return "python";
      }
      // run_code 的默认语言是 python（与 tool-summary.toolLanguage 一致）
      return "python";
    }
  } catch {
    // args 不是 JSON：语言留空，不猜
  }
  return null;
}

/**
 * @param input.name   工具名；不是 run_code 时返回 null
 * @param input.args   工具参数（JSON 字符串，坏 JSON 也能处理）
 * @param input.result 工具输出文本
 */
export function summarizeAnalysis(input: {
  name: string;
  args: string;
  result?: string;
}): AnalysisSummary | null {
  if (input.name !== "run_code") return null;
  const text = input.result ?? "";
  const code = codeOf(input.args);
  const evidence: string[] = [];

  let model: string | null = null;
  for (const { re, label } of MODELS) {
    // 先在输出里找（那才是“跑出来的东西”），没有再看代码
    const inResult = re.exec(text);
    if (inResult) {
      model = label;
      evidence.push(lineAround(text, inResult.index, inResult[0].length));
      break;
    }
    const inCode = re.exec(code);
    if (inCode) {
      model = label;
      evidence.push(lineAround(code, inCode.index, inCode[0].length));
      break;
    }
  }

  const nHit = firstMatch(text, N_PATTERNS);
  if (nHit) evidence.push(nHit.line);

  const r2Hit = firstMatch(text, R2_PATTERNS);
  if (r2Hit) evidence.push(r2Hit.line);

  const pHit = firstMatch(text, P_PATTERNS);
  if (pHit) evidence.push(pHit.line);

  const n = toNumber(nHit?.value ?? null);
  const r2 = toNumber(r2Hit?.value ?? null);
  const p = toNumber(pHit?.value ?? null);

  if (model === null && n === null && r2 === null && p === null) return null;

  return {
    language: languageOf(input.args),
    model,
    n,
    r2,
    p,
    // 去重后最多留 4 行，避免同一行被两个模式各记一次
    evidence: [...new Set(evidence)].slice(0, 4),
  };
}

/**
 * 从会话条目里找最近一次 `run_code`。
 *
 * 倒序找第一条，不管它是否已产出结果：正在跑的那次也该出现在摘要卡上
 * （模型与参数已经在 args 里），只是可能缺 n / R²。
 */
export function latestRunCode(
  items: ReadonlyArray<{ kind: string; name?: string; args?: string; result?: string }>,
): { args: string; result?: string } | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (!it || it.kind !== "tool" || it.name !== "run_code" || typeof it.args !== "string") continue;
    return { args: it.args, ...(it.result ? { result: it.result } : {}) };
  }
  return null;
}
