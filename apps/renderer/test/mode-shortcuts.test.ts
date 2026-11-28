import test from "node:test";
import assert from "node:assert/strict";

import { modeFromShortcut, nextModeIndex } from "../src/modes/keyboard.ts";

test("Ctrl/⌘ + 1..4 映射到四个模式", () => {
  assert.equal(modeFromShortcut("1", { ctrlKey: true }), "research");
  assert.equal(modeFromShortcut("2", { ctrlKey: true }), "developer");
  assert.equal(modeFromShortcut("3", { metaKey: true }), "office");
  assert.equal(modeFromShortcut("4", { metaKey: true }), "creative");
});

test("无修饰键、Alt、越界与非数字都不触发", () => {
  assert.equal(modeFromShortcut("1", {}), null);
  assert.equal(modeFromShortcut("1", { ctrlKey: true, altKey: true }), null);
  assert.equal(modeFromShortcut("0", { ctrlKey: true }), null);
  assert.equal(modeFromShortcut("5", { ctrlKey: true }), null);
  assert.equal(modeFromShortcut("a", { ctrlKey: true }), null);
  assert.equal(modeFromShortcut("", { ctrlKey: true }), null);
});

test("方向键循环，Home/End 到两端", () => {
  assert.equal(nextModeIndex(0, "ArrowRight"), 1);
  assert.equal(nextModeIndex(3, "ArrowRight"), 0);
  assert.equal(nextModeIndex(0, "ArrowLeft"), 3);
  assert.equal(nextModeIndex(2, "ArrowDown"), 3);
  assert.equal(nextModeIndex(2, "ArrowUp"), 1);
  assert.equal(nextModeIndex(2, "Home"), 0);
  assert.equal(nextModeIndex(0, "End"), 3);
  assert.equal(nextModeIndex(1, "Enter"), null);
});

test("空列表不返回索引", () => {
  assert.equal(nextModeIndex(0, "ArrowRight", 0), null);
});
