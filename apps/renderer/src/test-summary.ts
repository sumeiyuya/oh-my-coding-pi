/**
 * 测试摘要解析（M2-04）。
 *
 * 从工具输出里认出“这次测试跑成什么样”。只认四种常见的汇总写法：
 * - node --test（本项目自己用的 TAP 风格 `ℹ pass N`）
 * - vitest（`Test Files … / Tests … / Duration …`）
 * - jest（`Tests: … / Test Suites: … / Time: …`）
 * - pytest（`===== 3 failed, 140 passed in 12.34s =====`）
 *
 * 认不出就返回 null——**不硬编数字**。界面上写「未识别到测试结果」比编一个 0 更诚实。
 */

export type TestFramework = "node-test" | "vitest" | "jest" | "pytest";

export interface TestSummary {
  framework: TestFramework;
  passed: number;
  failed: number;
  skipped: number;
  /** 毫秒；输出里没有就 null */
  durationMs: number | null;
  /** 测试文件数；只有 vitest/jest 会给 */
  files: number | null;
}

function toSeconds(value: string, unit: string): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return unit === "ms" ? n : n * 1000;
}

/** 从一段文本里数出 `N passed` / `N failed` / `N skipped`（顺序无关）。 */
function counts(text: string): { passed: number; failed: number; skipped: number } {
  const pick = (word: string): number => {
    const m = new RegExp(`(\\d+)\\s+${word}`).exec(text);
    return m ? Number(m[1]) : 0;
  };
  return { passed: pick("passed"), failed: pick("failed"), skipped: pick("skipped|pending|todo") };
}

function parseNodeTest(text: string): TestSummary | null {
  const pass = /^ℹ pass (\d+)$/m.exec(text);
  const fail = /^ℹ fail (\d+)$/m.exec(text);
  if (!pass && !fail) return null;
  const skip = /^ℹ skipped (\d+)$/m.exec(text);
  const ms = /^ℹ duration_ms ([\d.]+)$/m.exec(text);
  return {
    framework: "node-test",
    passed: pass ? Number(pass[1]) : 0,
    failed: fail ? Number(fail[1]) : 0,
    skipped: skip ? Number(skip[1]) : 0,
    durationMs: ms ? Math.round(Number(ms[1])) : null,
    files: null,
  };
}

function parseVitest(text: string): TestSummary | null {
  const tests = /^\s*Tests\s+(.+)$/m.exec(text);
  if (!tests) return null;
  const c = counts(tests[1] ?? "");
  const files = /^\s*Test Files\s+(.+)$/m.exec(text);
  const fileCount = files ? /\((\d+)\)/.exec(files[1] ?? "") : null;
  const dur = /^\s*Duration\s+([\d.]+)\s*(ms|s)/m.exec(text);
  return {
    framework: "vitest",
    passed: c.passed,
    failed: c.failed,
    skipped: c.skipped,
    durationMs: dur ? Math.round(toSeconds(dur[1]!, dur[2]!)) : null,
    files: fileCount ? Number(fileCount[1]) : null,
  };
}

function parseJest(text: string): TestSummary | null {
  const tests = /^Tests:\s+(.+)$/m.exec(text);
  if (!tests) return null;
  const c = counts(tests[1] ?? "");
  const suites = /^Test Suites:\s+(.+)$/m.exec(text);
  const suiteCount = suites ? /(\d+)\s+total/.exec(suites[1] ?? "") : null;
  const dur = /^Time:\s+([\d.]+)\s*(ms|s)/m.exec(text);
  return {
    framework: "jest",
    passed: c.passed,
    failed: c.failed,
    skipped: c.skipped,
    durationMs: dur ? Math.round(toSeconds(dur[1]!, dur[2]!)) : null,
    files: suiteCount ? Number(suiteCount[1]) : null,
  };
}

function parsePytest(text: string): TestSummary | null {
  const line = /^=+ (.+?) in ([\d.]+)s =+$/m.exec(text);
  if (!line) return null;
  const body = line[1] ?? "";
  if (!/(passed|failed|error|skipped)/.test(body)) return null;
  const c = counts(body);
  const errors = /(\d+)\s+error/.exec(body);
  return {
    framework: "pytest",
    passed: c.passed,
    failed: c.failed + (errors ? Number(errors[1]) : 0),
    skipped: c.skipped,
    durationMs: Math.round(Number(line[2]) * 1000),
    files: null,
  };
}

/** 依次尝试四种框架；命中第一个就返回。 */
export function parseTestSummary(text: string): TestSummary | null {
  if (!text) return null;
  return parseNodeTest(text) ?? parseVitest(text) ?? parseJest(text) ?? parsePytest(text);
}

/** 面板与状态栏共用的一句话。 */
export function summarizeTests(s: TestSummary): string {
  const parts = [`${s.passed} 通过`];
  if (s.failed > 0) parts.push(`${s.failed} 失败`);
  if (s.skipped > 0) parts.push(`${s.skipped} 跳过`);
  return parts.join(" · ");
}
