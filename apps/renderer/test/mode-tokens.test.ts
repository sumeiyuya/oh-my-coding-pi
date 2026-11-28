import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MODE_UI, MODE_UI_ORDER } from "../src/modes/registry.ts";

const CSS = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

const REQUIRED = [
  "--bg",
  "--panel",
  "--line",
  "--text",
  "--muted",
  "--accent",
  "--on-accent",
  "--side",
  "--side-2",
  "--hover",
  "--chip",
  "--code-bg",
  "--focus",
  "--focus-ring",
  "--bar",
  "--notice-bg",
  "--link",
  "--code-text",
  "--ok-text",
  "--danger-text",
  "--warn-text",
  "--u-cell-0",
  "--u-cell-4",
];

function blockOf(mode: string): string {
  const marker = `:root[data-mode="${mode}"]`;
  const start = CSS.indexOf(marker);
  assert.ok(start >= 0, `缺少 data-mode="${mode}" 令牌块`);
  const open = CSS.indexOf("{", start);
  const close = CSS.indexOf("}", open);
  assert.ok(open >= 0 && close > open, `data-mode="${mode}" 令牌块未闭合`);
  return CSS.slice(open + 1, close);
}

test("四个模式都有独立令牌块", () => {
  for (const id of MODE_UI_ORDER) assert.ok(blockOf(id).length > 0);
});

test("每个令牌块覆盖壳层必需令牌", () => {
  for (const id of MODE_UI_ORDER) {
    const block = blockOf(id);
    for (const key of REQUIRED) {
      assert.match(block, new RegExp(`${key}\s*:`), `${id} 缺 ${key}`);
    }
  }
});

test("模式 accent 与 registry 一致", () => {
  for (const id of MODE_UI_ORDER) {
    const m = /--accent:\s*(#[0-9a-fA-F]{6})/.exec(blockOf(id));
    assert.ok(m, `${id} 缺 accent`);
    assert.equal(m[1]!.toLowerCase(), MODE_UI[id].accent.toLowerCase());
  }
});

test("四个模式的底色各不相同", () => {
  const bgs = MODE_UI_ORDER.map((id) => /--bg:\s*(#[0-9a-fA-F]{6})/.exec(blockOf(id))?.[1]?.toLowerCase());
  assert.equal(new Set(bgs).size, 4);
  assert.ok(bgs.every(Boolean));
});

test("明暗模式声明 color-scheme", () => {
  assert.match(blockOf("research"), /color-scheme:\s*light/);
  assert.match(blockOf("office"), /color-scheme:\s*light/);
  assert.match(blockOf("developer"), /color-scheme:\s*dark/);
  assert.match(blockOf("creative"), /color-scheme:\s*dark/);
});

test("默认 :root 仍有 on-accent，保证未切模式时按钮可读", () => {
  const root = /:root\s*\{([\s\S]*?)\}/.exec(CSS)?.[1] ?? "";
  assert.match(root, /--on-accent\s*:/);
});
