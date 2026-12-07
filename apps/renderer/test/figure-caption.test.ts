import test from "node:test";
import assert from "node:assert/strict";

import { buildCaptionPrompt, captionFacts, CAPTION_PLACEHOLDER } from "../src/figure-caption.ts";

/** 图注模板（M1-07）：只生成“请写图注”的要求，不生成图注本身。 */

test("已知条件全有：n / 模型 / R² / p 都进摘要行", () => {
  const facts = captionFacts({ n: 8, model: "线性模型", r2: 0.9348, p: 0.0004 });
  assert.equal(facts, "n = 8；模型：线性模型；R² = 0.935；p<0.001");
});

test("p 小于 0.001 时写成 p<0.001", () => {
  assert.match(captionFacts({ p: 0.0001 }), /p<0\.001/);
  assert.match(captionFacts({ p: 0.032 }), /p=0\.032/);
});

test("一个已知条件都没有时，摘要行就是占位符", () => {
  assert.equal(captionFacts({}), CAPTION_PLACEHOLDER);
  assert.equal(captionFacts({ n: null, model: null, r2: null, p: null }), CAPTION_PLACEHOLDER);
});

test("图注模板带图路径与已知条件，并要求中英双语", () => {
  const text = buildCaptionPrompt({
    figurePath: "figures/ch4_flux.png",
    n: 8,
    model: "线性模型",
    r2: 0.9348,
  });
  assert.match(text, /figures\/ch4_flux\.png/);
  assert.match(text, /n = 8/);
  assert.match(text, /线性模型/);
  assert.match(text, /中文图注/);
  assert.match(text, /English caption/);
  assert.match(text, /不要编造数字/);
});

test("缺图路径时写占位符，而不是留空", () => {
  const text = buildCaptionPrompt({});
  assert.ok(text.includes(`图：${CAPTION_PLACEHOLDER}`));
  assert.ok(text.includes(`已知：${CAPTION_PLACEHOLDER}`));
});

test("模板首尾没有多余空行，方便直接追加", () => {
  const text = buildCaptionPrompt({ figurePath: "figures/a.png" });
  assert.equal(text, text.trim());
  assert.ok(!text.includes("\n\n\n"));
});
