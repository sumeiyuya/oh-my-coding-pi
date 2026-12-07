import test from "node:test";
import assert from "node:assert/strict";

import { parseTestSummary, summarizeTests } from "../src/test-summary.ts";

/** 测试摘要解析（M2-04）：只认四种汇总写法，认不出返回 null。 */

test("node --test：全过", () => {
  const out = `✔ 一 (1.2ms)
✔ 二 (0.3ms)
ℹ tests 584
ℹ pass 584
ℹ fail 0
ℹ skipped 2
ℹ duration_ms 2879.03`;
  const s = parseTestSummary(out);
  assert.ok(s);
  assert.equal(s.framework, "node-test");
  assert.equal(s.passed, 584);
  assert.equal(s.failed, 0);
  assert.equal(s.skipped, 2);
  assert.equal(s.durationMs, 2879);
});

test("node --test：有失败", () => {
  const s = parseTestSummary("ℹ pass 10\nℹ fail 2\nℹ duration_ms 120");
  assert.ok(s);
  assert.equal(s.failed, 2);
});

test("vitest：通过 + 跳过", () => {
  const out = ` Test Files  12 passed (12)
      Tests  145 passed | 2 skipped (147)
   Duration  3.45s`;
  const s = parseTestSummary(out);
  assert.ok(s);
  assert.equal(s.framework, "vitest");
  assert.equal(s.passed, 145);
  assert.equal(s.skipped, 2);
  assert.equal(s.files, 12);
  assert.equal(s.durationMs, 3450);
});

test("vitest：有失败", () => {
  const out = ` Test Files  1 failed | 11 passed (12)
      Tests  3 failed | 142 passed (145)
   Duration  812ms`;
  const s = parseTestSummary(out);
  assert.ok(s);
  assert.equal(s.failed, 3);
  assert.equal(s.passed, 142);
  assert.equal(s.durationMs, 812);
});

test("jest：套件与耗时", () => {
  const out = `Test Suites: 1 failed, 11 passed, 12 total
Tests:       2 failed, 140 passed, 142 total
Time:        12.345 s`;
  const s = parseTestSummary(out);
  assert.ok(s);
  assert.equal(s.framework, "jest");
  assert.equal(s.passed, 140);
  assert.equal(s.failed, 2);
  assert.equal(s.files, 12);
  assert.equal(s.durationMs, 12345);
});

test("pytest：passed / failed / skipped", () => {
  const s = parseTestSummary("====== 3 failed, 140 passed, 2 skipped in 12.34s ======");
  assert.ok(s);
  assert.equal(s.framework, "pytest");
  assert.equal(s.passed, 140);
  assert.equal(s.failed, 3);
  assert.equal(s.skipped, 2);
  assert.equal(s.durationMs, 12340);
});

test("pytest：把 error 计入失败", () => {
  const s = parseTestSummary("===== 1 failed, 1 error, 5 passed in 0.42s =====");
  assert.ok(s);
  assert.equal(s.failed, 2);
});

test("认不出就返回 null，不编数字", () => {
  assert.equal(parseTestSummary("图已保存到 figures/a.png"), null);
  assert.equal(parseTestSummary(""), null);
  assert.equal(parseTestSummary("Ran 0 tests"), null);
});

test("汇总句子", () => {
  const s = parseTestSummary("ℹ pass 10\nℹ fail 1\nℹ skipped 2");
  assert.ok(s);
  assert.equal(summarizeTests(s), "10 通过 · 1 失败 · 2 跳过");
});
