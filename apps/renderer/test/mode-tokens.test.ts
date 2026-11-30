import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { ModeId } from "@oh-my-coding-pi/shared";

import { MODE_DEFAULT_THEME } from "../src/modes/theme.ts";
import { MODE_UI_ORDER } from "../src/modes/registry.ts";

const CSS = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

const THEMES = ["quiet", "cockpit", "paper", "aurora"] as const;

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

const STRUCTURE = ["--font-ui", "--font-mono", "--r-sm", "--r-md", "--r-lg", "--r-xl", "--card-bg", "--tool-bg", "--comp-bg", "--send-bg"];

function blockOf(theme: string): string {
  const marker = `:root[data-theme="${theme}"]`;
  const start = CSS.indexOf(marker);
  assert.ok(start >= 0, `缺少 data-theme="${theme}" 令牌块`);
  const open = CSS.indexOf("{", start);
  const close = CSS.indexOf("}", open);
  assert.ok(open >= 0 && close > open, `data-theme="${theme}" 令牌块未闭合`);
  return CSS.slice(open + 1, close);
}

test("四套样张主题都有独立令牌块", () => {
  for (const id of THEMES) assert.ok(blockOf(id).length > 0);
});

test("每个主题块覆盖壳层必需令牌", () => {
  for (const id of THEMES) {
    const block = blockOf(id);
    for (const key of REQUIRED) {
      assert.match(block, new RegExp(`${key}\\s*:`), `${id} 缺 ${key}`);
    }
  }
});

test("每个主题块都带结构令牌（圆角 / 字体 / 分层）", () => {
  for (const id of THEMES) {
    const block = blockOf(id);
    for (const key of STRUCTURE) {
      assert.match(block, new RegExp(`${key}\\s*:`), `${id} 缺结构令牌 ${key}`);
    }
  }
});

test("每个模式的默认主题都有对应令牌块与 accent", () => {
  for (const mode of MODE_UI_ORDER) {
    const theme = MODE_DEFAULT_THEME[mode as ModeId];
    const m = /--accent:\s*(#[0-9a-fA-F]{6})/.exec(blockOf(theme));
    assert.ok(m, `${theme} 缺 accent`);
    assert.ok(blockOf(theme).length > 0, `${mode} 的默认主题 ${theme} 没有令牌块`);
  }
});

test("双栏分隔线可单独提亮，且默认跟随 --line", () => {
  const root = /:root\s*\{([\s\S]*?)\}/.exec(CSS)?.[1] ?? "";
  assert.match(root, /--split-line:\s*var\(--line\)/);
  assert.match(blockOf("aurora"), /--split-line:\s*#[0-9a-fA-F]{6}/, "aurora 应单独覆盖 --split-line");
});

test("四套主题底色各不相同", () => {
  const bgs = THEMES.map((id) => /--bg:\s*(#[0-9a-fA-F]{6})/.exec(blockOf(id))?.[1]?.toLowerCase());
  assert.equal(new Set(bgs).size, 4);
  assert.ok(bgs.every(Boolean));
});

test("明暗主题声明 color-scheme", () => {
  assert.match(blockOf("quiet"), /color-scheme:\s*light/);
  assert.match(blockOf("paper"), /color-scheme:\s*light/);
  assert.match(blockOf("cockpit"), /color-scheme:\s*dark/);
  assert.match(blockOf("aurora"), /color-scheme:\s*dark/);
});

test("默认 :root 仍有 on-accent，保证未写 data-theme 时按钮可读", () => {
  const root = /:root\s*\{([\s\S]*?)\}/.exec(CSS)?.[1] ?? "";
  assert.match(root, /--on-accent\s*:/);
});

test("模式令牌不再作为配色来源：CSS 里没有 data-mode 配色块", () => {
  for (const mode of MODE_UI_ORDER) {
    assert.ok(!CSS.includes(`:root[data-mode="${mode}"]`), `${mode} 仍有 data-mode 配色块`);
  }
});

test("组件层圆角走令牌，不再写死像素值（99px 药丸除外）", () => {
  const hard = [...CSS.matchAll(/border-radius:\s*(\d+)px/g)].map((m) => m[1]).filter((v) => v !== "99");
  assert.deepEqual(hard, [], `仍有写死圆角：${hard.join(", ")}`);
});
