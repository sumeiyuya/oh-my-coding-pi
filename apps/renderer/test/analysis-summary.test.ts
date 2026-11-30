import test from "node:test";
import assert from "node:assert/strict";

import { latestRunCode, summarizeAnalysis } from "../src/analysis-summary.ts";

/** 会话级分析摘要（M1-03）：只抄输出里写出来的数，不猜。 */

const STATSMODELS_RESULT = `                            Coef.  Std.Err.    z    P>|z|
Intercept                  1.204    0.081  14.86  0.000
salinity                  -0.412    0.077  -5.35  0.000
                                           
Number of observations: 24
R-squared: 0.681
Adj. R-squared: 0.660
`;

function run(args: string, result: string) {
  return summarizeAnalysis({ name: "run_code", args, result });
}

test("statsmodels 摘要：模型 / n / R² 都对", () => {
  const s = run('{"language":"python","code":"smf.mixedlm(...)"}', STATSMODELS_RESULT);
  assert.ok(s);
  assert.equal(s.language, "python");
  assert.equal(s.model, "混合效应模型");
  assert.equal(s.n, 24);
  assert.equal(s.r2, 0.681);
  // statsmodels 的 p 在表头 `P>|z|` 的表格里，不是显式写法；这里刻意不抽，避免瞎抓
  assert.equal(s.p, null);
});

test("Adj. R-squared 不当作主 R²", () => {
  const s = run("{}", "R-squared: 0.681\nAdj. R-squared: 0.660");
  assert.ok(s);
  assert.equal(s.r2, 0.681);
});

test("R 的 lmer 输出：语言与模型识别", () => {
  const result = `Linear mixed model fit by REML ['lmerMod']
Formula: ch4 ~ salinity + (1 | plot)
   REML criterion at convergence: -12.4
Random effects:
 Groups   Name        Std.Dev.
 plot     (Intercept) 0.0421
 Residual             0.1180
Number of obs: 24, groups:  plot, 8
`;
  const s = run('{"language":"r","code":"lmer(ch4 ~ salinity + (1 | plot), data = df)"}', result);
  assert.ok(s);
  assert.equal(s.language, "r");
  assert.equal(s.model, "混合效应模型");
  assert.equal(s.n, 24);
});

test("普通线性模型不会被 lmer 抢走", () => {
  const s = run('{"code":"lm(ch4 ~ ec, data = df)"}', "R-squared: 0.52");
  assert.ok(s);
  assert.equal(s.model, "线性模型");
});

test("纯出图没有统计量 → null", () => {
  const s = run('{"code":"fig.savefig(\'figures/a.png\')"}', "图已保存到 figures/a.png");
  assert.equal(s, null);
});

test("只有样本量也算摘要", () => {
  const s = run("{}", "样本量: 18\n绘图完成");
  assert.ok(s);
  assert.equal(s.n, 18);
  assert.equal(s.model, null);
});

test("坏 JSON 的 args 不崩，语言留空但仍能抽结果", () => {
  const s = summarizeAnalysis({ name: "run_code", args: "{not json", result: "Number of obs: 12" });
  assert.ok(s);
  assert.equal(s.n, 12);
  assert.equal(s.language, null);
});

test("别的工具不参与摘要", () => {
  assert.equal(summarizeAnalysis({ name: "bash", args: "{}", result: "R-squared: 0.9" }), null);
});

test("p 的三种写法", () => {
  assert.equal(run("{}", "p < 0.001")?.p, 0.001);
  assert.equal(run("{}", "p-value = 0.032")?.p, 0.032);
  assert.equal(run("{}", "p = .04")?.p, 0.04);
});

test("evidence 记录命中行并去重，最多 4 行", () => {
  const s = run('{"code":"lm(y ~ x)"}', STATSMODELS_RESULT);
  assert.ok(s);
  assert.ok(s.evidence.length > 0);
  assert.ok(s.evidence.length <= 4);
  assert.equal(new Set(s.evidence).size, s.evidence.length);
  assert.ok(s.evidence.some((line) => line.includes("R-squared")));
});

test("没有 result 但 args 里就有模型 → 仍能识别", () => {
  const s = summarizeAnalysis({ name: "run_code", args: '{"code":"smf.ols(...)"}' });
  assert.ok(s);
  assert.equal(s.model, "线性模型");
  assert.equal(s.n, null);
});

test("latestRunCode 取最近一次 run_code，忽略别的工具", () => {
  const items = [
    { kind: "user" },
    { kind: "tool", name: "read", args: "{}" },
    { kind: "tool", name: "run_code", args: '{"code":"lm(y~x)"}', result: "R-squared: 0.5" },
    { kind: "assistant" },
    { kind: "tool", name: "run_code", args: '{"code":"lm(y~z)"}' },
  ];
  const last = latestRunCode(items);
  assert.deepEqual(last, { args: '{"code":"lm(y~z)"}' });
});

test("latestRunCode 没有 run_code 时返回 null", () => {
  assert.equal(latestRunCode([{ kind: "user" }, { kind: "tool", name: "bash", args: "{}" }]), null);
  assert.equal(latestRunCode([]), null);
});

test("样本量的两种输出写法都能认", () => {
  assert.equal(run("{}", "样本量: 8")?.n, 8);
  assert.equal(run("{}", "样本量: n: 8")?.n, 8);
  assert.equal(run("{}", "n: 12")?.n, 12);
  assert.equal(run("{}", "n = 24")?.n, 24);
});

test("evidence 优先给代码行，不是整段 args JSON", () => {
  const s = run('{"language":"python","code":"import statsmodels.formula.api as smf\nm = smf.ols(\'ch4 ~ ec\', data=df).fit()"}', "R-squared: 0.93");
  assert.ok(s);
  assert.equal(s.model, "线性模型");
  assert.ok(s.evidence.some((l) => l.includes("smf.ols")), `实际: ${JSON.stringify(s.evidence)}`);
  assert.ok(!s.evidence.some((l) => l.startsWith('{"')), "不该把整段 JSON 当依据");
});
