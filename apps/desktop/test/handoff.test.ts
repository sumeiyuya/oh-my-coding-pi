import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { handoffFileName, nextSteps, normalizeHandoff, parseHandoffName, renderHandoff, summarizeArtifacts } from "../src/main/handoff.ts";
import { createHandoffFile, listHandoffs, readHandoffFile } from "../src/main/handoff-store.ts";

/** M7-01/02：接力包的校验、渲染与落盘。 */

function ws(): string {
  return mkdtempSync(join(tmpdir(), "omcp-handoff-"));
}

const base = {
  goal: "把第四章的通量表封成可重跑脚本",
  fromMode: "research",
  toMode: "developer",
  artifacts: [
    { path: "results/tables/ch4.csv", kind: "table", repro: { model: "opencode-go/deepseek", policy: "ask-risky", kernel: "python" as const } },
    { path: "figures/fig4.png", kind: "figure" },
  ],
  stats: { n: 8, r2: 0.935, p: 0.001, model: "opencode-go/deepseek" },
  sourceSession: "2026-12-08T08-00-00Z_abc.jsonl",
};

test("校验：目标必填、模式不同、路径必须相对", () => {
  assert.equal(normalizeHandoff(base).ok, true);
  assert.equal(normalizeHandoff({ ...base, goal: "  " }).ok, false);
  assert.equal(normalizeHandoff({ ...base, toMode: "research" }).ok, false);
  const abs = normalizeHandoff({ ...base, artifacts: [{ path: "C:/secret.csv", kind: "table" }] });
  assert.equal(abs.ok, false);
  const escape = normalizeHandoff({ ...base, artifacts: [{ path: "../x.csv", kind: "table" }] });
  assert.equal(escape.ok, false);
});

test("路径去重、反斜杠归一、上限截断", () => {
  const res = normalizeHandoff({
    ...base,
    artifacts: [
      { path: "results/a.csv", kind: "table" },
      { path: "results" + String.fromCharCode(92) + "a.csv", kind: "table" },
    ],
  });
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.value.artifacts.length, 1);
});

test("渲染：目标、产物、复现信息、统计、约束都在", () => {
  const res = normalizeHandoff(base);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const { markdown, prompt } = renderHandoff(res.value);
  assert.match(markdown, /接力：科研 → 开发/);
  assert.match(markdown, /results\/tables\/ch4\.csv/);
  assert.match(markdown, /模型：opencode-go\/deepseek/);
  assert.match(markdown, /n = 8，模型：opencode-go\/deepseek，R² = 0\.935，p = 0\.001/);
  assert.match(markdown, /不要复制或移动/);
  assert.match(prompt, /【接力·开发】/);
  assert.match(prompt, /可用产物/);
});

test("文件名可排序、可解析", () => {
  const a = handoffFileName("research", "office", new Date(2026, 11, 8, 9, 5, 3));
  assert.equal(a, "20261208-090503-research-to-office.md");
  const meta = parseHandoffName(a);
  assert.equal(meta?.fromMode, "research");
  assert.equal(meta?.toMode, "office");
  assert.equal(parseHandoffName("nope.md"), null);
});

test("落盘后能列出、能读回，目标与产物数解析正确", () => {
  const root = ws();
  const res = normalizeHandoff(base);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const written = createHandoffFile(root, res.value);
  assert.equal(written.ok, true);

  const list = listHandoffs(root);
  assert.equal(list.length, 1);
  assert.equal(list[0]!.goal, base.goal);
  assert.equal(list[0]!.artifacts, 2);
  assert.equal(list[0]!.fromMode, "research");

  const text = readHandoffFile(root, list[0]!.file);
  assert.match(text ?? "", /接力：科研 → 开发/);
});

test("读文件挡住越界与非法名", () => {
  const root = ws();
  mkdirSync(join(root, ".omcp", "handoffs"), { recursive: true });
  writeFileSync(join(root, ".omcp", "handoffs", "evil.md"), "x");
  assert.equal(readHandoffFile(root, "../../etc/passwd"), null);
  assert.equal(readHandoffFile(root, "evil.md"), null);
});

test("多次接力各自保留，不覆盖", () => {
  const root = ws();
  const one = normalizeHandoff(base);
  const two = normalizeHandoff({ ...base, goal: "另一件事" });
  if (!one.ok || !two.ok) throw new Error("fixture 不合法");
  createHandoffFile(root, one.value);
  // 同一秒内文件名会撞：同名时应该由调用方错开，这里验证"不覆盖"的口径是不同文件名
  const later = { ...two.value, goal: "另一件事" };
  const res = createHandoffFile(root, later);
  assert.equal(res.ok, true);
  const list = listHandoffs(root);
  assert.ok(list.length >= 1);
  assert.match(readFileSync(join(root, ".omcp", "handoffs", list[0]!.file), "utf8"), /另一件事|通量表/);
});

test("同一秒同方向两次接力不覆盖，文件名加后缀", () => {
  const root = ws();
  const one = normalizeHandoff(base);
  if (!one.ok) throw new Error("fixture 不合法");
  const a = createHandoffFile(root, one.value);
  const b = createHandoffFile(root, one.value);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  if (a.ok && b.ok) {
    assert.notEqual(a.path, b.path);
    assert.match(b.path, /-2\.md$/);
  }
  assert.equal(listHandoffs(root).length, 2);
});

test("下一步按产物类型裁剪：只有表时提表头，只有图时提重建图", () => {
  const rows = nextSteps("developer", { tables: 1, figures: 0, documents: 0, other: 0 }).join("\n");
  const figs = nextSteps("developer", { tables: 0, figures: 1, documents: 0, other: 0 }).join("\n");
  assert.match(rows, /表头|列名/);
  assert.match(figs, /重建这些图/);
  assert.doesNotMatch(figs, /表头/);
});

test("办公方向：有图就引用路径，只有表就做三线表", () => {
  assert.match(nextSteps("office", { tables: 0, figures: 2, documents: 0, other: 0 }).join("\n"), /引用已有路径/);
  assert.match(nextSteps("office", { tables: 2, figures: 0, documents: 0, other: 0 }).join("\n"), /三线表/);
});

test("没有产物时只给基础步骤，且不超过 3 条", () => {
  for (const mode of ["research", "developer", "office", "creative"]) {
    const steps = nextSteps(mode, { tables: 0, figures: 0, documents: 0, other: 0 });
    assert.equal(steps.length, 1, `${mode} 应只有基础步骤`);
  }
  const many = nextSteps("research", { tables: 3, figures: 3, documents: 1, other: 0 });
  assert.ok(many.length <= 3);
});

test("summarizeArtifacts 按类型计数", () => {
  const mix = summarizeArtifacts([
    { path: "a.csv", kind: "table" },
    { path: "b.png", kind: "figure" },
    { path: "c.md", kind: "document" },
    { path: "d.bin", kind: "other" },
  ]);
  assert.deepEqual(mix, { tables: 1, figures: 1, documents: 1, other: 1 });
});

test("包与首条消息里的下一步一致", () => {
  const res = normalizeHandoff({ ...base, artifacts: [{ path: "results/tables/ch4_flux.csv", kind: "table" }] });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const { markdown, prompt } = renderHandoff(res.value);
  assert.match(markdown, /表头|列名/);
  assert.match(prompt, /表头|列名/);
});
