import type { ModeId } from "@oh-my-coding-pi/shared";

import { MODE_UI_ORDER } from "./registry.ts";

/** 只关心快捷键需要的修饰键；KeyboardEvent 直接可用。 */
export interface ModeShortcutModifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/**
 * Ctrl/⌘ + 1..4 → 模式；Alt 参与、无修饰键、越界或非数字一律返回 null。
 * 输入框/可编辑区域的过滤由调用方做（App 的全局 keydown 已有）。
 */
export function modeFromShortcut(
  key: string,
  mods: ModeShortcutModifiers,
): ModeId | null {
  if ((!mods.ctrlKey && !mods.metaKey) || mods.altKey) return null;
  const n = Number(key);
  if (!Number.isInteger(n) || n < 1 || n > MODE_UI_ORDER.length) return null;
  return MODE_UI_ORDER[n - 1] ?? null;
}

/**
 * 切换器内部的 roving 键盘：方向键循环，Home/End 到两端；其他键不处理。
 * 返回 null 表示调用方不应 preventDefault。
 */
export function nextModeIndex(
  index: number,
  key: string,
  length: number = MODE_UI_ORDER.length,
): number | null {
  if (length <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}
