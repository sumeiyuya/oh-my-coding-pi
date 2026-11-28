import test from "node:test";
import assert from "node:assert/strict";

import { modeAttributes } from "../src/modes/theme.ts";

test("auto：data-mode 跟随当前模式，不写 data-theme", () => {
  assert.deepEqual(modeAttributes("research", "auto"), { mode: "research" });
  assert.deepEqual(modeAttributes("developer", "auto"), { mode: "developer" });
  assert.deepEqual(modeAttributes("office", "auto"), { mode: "office" });
  assert.deepEqual(modeAttributes("creative", "auto"), { mode: "creative" });
});

test("经典主题：data-mode=classic，data-theme 为深/浅", () => {
  assert.deepEqual(modeAttributes("research", "dark"), { mode: "classic", theme: "dark" });
  assert.deepEqual(modeAttributes("creative", "light"), { mode: "classic", theme: "light" });
});

test("classic 不是四模式 ID，避免命中模式令牌块", () => {
  const attrs = modeAttributes("office", "dark");
  assert.equal(attrs.mode, "classic");
  assert.notEqual(attrs.mode, "office");
});
