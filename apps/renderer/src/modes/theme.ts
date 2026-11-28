import type { ModeId } from "@oh-my-coding-pi/shared";

import type { ThemeMode } from "../ui-state";

export interface ModeAttributes {
  /** 写到 <html data-mode> 的值；classic 表示走旧主题 */
  mode: string;
  /** 仅 classic 时写 data-theme */
  theme?: "dark" | "light";
}

/**
 * 模式与主题的根属性（M0-06）：
 * - auto：data-mode = 当前模式，data-theme 移除；
 * - dark/light：data-mode = "classic"（没有对应令牌块），data-theme = 经典档。
 */
export function modeAttributes(mode: ModeId, themeMode: ThemeMode): ModeAttributes {
  if (themeMode === "auto") return { mode };
  return { mode: "classic", theme: themeMode };
}
