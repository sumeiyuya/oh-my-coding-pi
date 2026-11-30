import test from "node:test";
import assert from "node:assert/strict";

import type { ModeId } from "@oh-my-coding-pi/shared";

import { MODE_DEFAULT_THEME, modeAttributes, resolveTheme } from "../src/modes/theme.ts";

test("auto：data-mode 是当前模式，data-theme 取该模式的默认主题", () => {
  for (const [mode, theme] of Object.entries(MODE_DEFAULT_THEME)) {
    assert.deepEqual(modeAttributes(mode as ModeId, "auto"), { mode, theme });
  }
});

test("显式主题：data-mode 不变，data-theme 是选中的主题", () => {
  assert.deepEqual(modeAttributes("research", "cockpit"), { mode: "research", theme: "cockpit" });
  assert.deepEqual(modeAttributes("creative", "paper"), { mode: "creative", theme: "paper" });
  assert.deepEqual(modeAttributes("developer", "quiet"), { mode: "developer", theme: "quiet" });
});

test("经典主题保留为过渡项，仍写具体主题名", () => {
  assert.deepEqual(modeAttributes("office", "dark"), { mode: "office", theme: "dark" });
  assert.deepEqual(modeAttributes("office", "light"), { mode: "office", theme: "light" });
});

test("解耦：换模式不带走在设置里钉死的主题", () => {
  assert.equal(resolveTheme("research", "aurora"), "aurora");
  assert.equal(resolveTheme("developer", "aurora"), "aurora");
  assert.equal(resolveTheme("creative", "aurora"), "aurora");
});

test("每个模式都有默认主题，且默认都是四套样张之一", () => {
  const ids: ModeId[] = ["research", "developer", "office", "creative"];
  const sampled = new Set(["quiet", "cockpit", "paper", "aurora"]);
  for (const id of ids) assert.ok(sampled.has(MODE_DEFAULT_THEME[id]), `${id} 默认主题不在样张内`);
});
