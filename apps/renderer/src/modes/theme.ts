import type { ModeId } from "@oh-my-coding-pi/shared";

import type { ThemeId, ThemeMode } from "../ui-state";
import { MODE_UI, MODE_UI_ORDER } from "./registry.ts";

/**
 * 配色主题与模式解耦（M1-01）。
 *
 * - `data-mode` 只管布局默认（右坞页签、input chips、新会话权限）；
 * - `data-theme` 只管配色与结构令牌（颜色、圆角、字体、阴影）；
 * - `auto` 不是一套配色，而是“按当前模式取默认主题”。
 *
 * 默认主题只在 `registry.ts` 声明一次，这里派生，避免两处漂移。
 */
export const MODE_DEFAULT_THEME = Object.fromEntries(
  MODE_UI_ORDER.map((id) => [id, MODE_UI[id].defaultTheme]),
) as Record<ModeId, ThemeId>;

/** 四套样张主题；经典深/浅是 0.8.x 过渡项，0.8.2 移除。 */
export const THEME_IDS: readonly ThemeId[] = ["quiet", "cockpit", "paper", "aurora", "dark", "light"];

export interface ThemeAttributes {
  /** 写到 <html data-mode>：当前模式 id */
  mode: ModeId;
  /** 写到 <html data-theme>：解析后的具体主题 */
  theme: ThemeId;
}

/** auto 取模式的默认主题；显式选择原样返回。 */
export function resolveTheme(mode: ModeId, themeMode: ThemeMode): ThemeId {
  if (themeMode !== "auto") return themeMode;
  return MODE_UI[mode]?.defaultTheme ?? "quiet";
}

export function modeAttributes(mode: ModeId, themeMode: ThemeMode): ThemeAttributes {
  return { mode, theme: resolveTheme(mode, themeMode) };
}
