/**
 * 工作区界面状态的持久化（PR1）。
 *
 * 纪律（借自 DAWN 的 state/sidebar.ts 与 state/right-dock.ts）：
 * - key 里显式写作用域：`.global.` —— 宽度不属于某段会话，也不属于某个项目；
 * - 只有「偏好」落盘：宽度、当前面板、右坞开合；
 * - 修改3 起左栏常驻：`sidebarCollapsed` 不再存在，旧键读取后删除。
 * - 2026-11-16 起没有「布局模式」：四个预设删掉了，右坞开合变成自己的偏好。
 *   旧键 `omcp.global.layout-mode` 只在第一次读取时用来换算开合，随后删除。
 */

import { normalizeMode, type ModeId } from "@oh-my-coding-pi/shared";

export type DockTab = "files" | "notebook" | "artifacts" | "run";

/** 0.8.x 的“经典深色/浅色”过渡开关；0.8.2 随模式令牌切换后移除。 */
export type LegacyTheme = "dark" | "light";

export interface UiState {
  /** 当前模式；切换器写入，刷新后保持 */
  mode: ModeId;
  /** 0.8.x 兼容的经典主题；M0-06 消费，0.8.2 移除 */
  legacyTheme: LegacyTheme;
  sidebarWidth: number;
  dockWidth: number;
  dockTab: DockTab;
  dockOpen: boolean;
  /** 最近工作区分组里展开了哪些（绝对路径） */
  expandedWorkspaces: string[];
  /** 当前工作区分组折叠了哪些（绝对路径）——修改三：列表头现在可以点 */
  collapsedWorkspaces: string[];
  /** 侧栏两段（项目 / 会话）折叠了哪些——修改五续：段头也能点 */
  collapsedSections: string[];
}

export const UI_LIMITS = {
  sidebar: { min: 240, max: 420 },
  dock: { min: 280, max: 520 },
  /** 正文保底宽度：两边加起来不能把主区压破这个数 */
  main: 420,
} as const;

export const UI_DEFAULTS: UiState = {
  mode: "research",
  legacyTheme: "dark",
  sidebarWidth: 280,
  dockWidth: 320,
  dockTab: "files",
  dockOpen: true,
  expandedWorkspaces: [],
  collapsedWorkspaces: [],
  collapsedSections: [],
};

const KEYS = {
  mode: "omcp.global.mode",
  legacyTheme: "omcp.global.legacy-theme",
  sidebarWidth: "omcp.global.sidebar-width",
  dockWidth: "omcp.global.dock-width",
  dockTab: "omcp.global.dock-tab",
  dockOpen: "omcp.global.dock-open",
  expandedWorkspaces: "omcp.global.expanded-workspaces",
  collapsedWorkspaces: "omcp.global.collapsed-workspaces",
  collapsedSections: "omcp.global.collapsed-sections",
} as const;

/** 修改3 之前的左栏折叠键：只读一次，读完即删 */
const LEGACY_SIDEBAR_COLLAPSED = "omcp.global.sidebar-collapsed";

/** 旧版布局模式；只读一次，读完即删 */
const LEGACY_LAYOUT_KEY = "omcp.global.layout-mode";

/** 旧版主题键；迁移到 KEYS.legacyTheme 后删除，App 不再写回 */
const LEGACY_THEME_KEY = "omcp.theme";

const TABS: DockTab[] = ["files", "notebook", "artifacts", "run"];

export function clampWidth(which: "sidebar" | "dock", value: number): number {
  const { min, max } = UI_LIMITS[which];
  const n = Number.isFinite(value) ? Math.round(value) : UI_DEFAULTS[`${which}Width` as const];
  return Math.max(min, Math.min(max, n));
}

function readNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

function readStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string" && x.length > 0);
  } catch {
    return [];
  }
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "1";
  } catch {
    return fallback;
  }
}

/**
 * 旧主题键只读一次：
 * - 新键有效 → 用新键，顺手删旧键；
 * - 新键无效/缺失 → 用旧键（若有效），删旧键；无效新键也清掉，避免下次覆盖；
 * - 都没有 → 默认 dark。
 */
function readLegacyTheme(): LegacyTheme {
  try {
    const current = localStorage.getItem(KEYS.legacyTheme);
    if (current === "light" || current === "dark") {
      if (localStorage.getItem(LEGACY_THEME_KEY) !== null) localStorage.removeItem(LEGACY_THEME_KEY);
      return current;
    }
    if (current !== null) localStorage.removeItem(KEYS.legacyTheme);

    const old = localStorage.getItem(LEGACY_THEME_KEY);
    if (old === "light" || old === "dark") {
      // 迁移即落新键：即使 App 在 effect 之前退出，下次也不会丢偏好
      localStorage.setItem(KEYS.legacyTheme, old);
      localStorage.removeItem(LEGACY_THEME_KEY);
      return old;
    }
    if (old !== null) localStorage.removeItem(LEGACY_THEME_KEY);
    return UI_DEFAULTS.legacyTheme;
  } catch {
    return UI_DEFAULTS.legacyTheme;
  }
}

export function loadUiState(): UiState {
  let dockTab: DockTab = UI_DEFAULTS.dockTab;
  let mode: ModeId = UI_DEFAULTS.mode;
  // 旧模式的语义只保留“开/合”这一半：尺寸本来就是分开存的，不需要重算
  let legacyDockOpen: boolean | null = null;
  try {
    mode = normalizeMode(localStorage.getItem(KEYS.mode));
    const rawTab = localStorage.getItem(KEYS.dockTab) as DockTab | null;
    if (rawTab && TABS.includes(rawTab)) dockTab = rawTab;
    const legacy = localStorage.getItem(LEGACY_LAYOUT_KEY);
    if (legacy !== null) {
      if (localStorage.getItem(KEYS.dockOpen) === null) legacyDockOpen = legacy !== "focus";
      localStorage.removeItem(LEGACY_LAYOUT_KEY);
    }
    localStorage.removeItem(LEGACY_SIDEBAR_COLLAPSED);
  } catch {
    // 读不到就用默认
  }
  return {
    mode,
    legacyTheme: readLegacyTheme(),
    sidebarWidth: clampWidth("sidebar", readNumber(KEYS.sidebarWidth, UI_DEFAULTS.sidebarWidth)),
    dockWidth: clampWidth("dock", readNumber(KEYS.dockWidth, UI_DEFAULTS.dockWidth)),
    dockTab,
    dockOpen: readBool(KEYS.dockOpen, legacyDockOpen ?? UI_DEFAULTS.dockOpen),
    expandedWorkspaces: readStringArray(KEYS.expandedWorkspaces),
    collapsedWorkspaces: readStringArray(KEYS.collapsedWorkspaces),
    collapsedSections: readStringArray(KEYS.collapsedSections),
  };
}

export function saveUiState(patch: Partial<UiState>): void {
  try {
    if (patch.mode !== undefined) localStorage.setItem(KEYS.mode, normalizeMode(patch.mode));
    if (patch.legacyTheme === "dark" || patch.legacyTheme === "light") {
      localStorage.setItem(KEYS.legacyTheme, patch.legacyTheme);
    }
    if (patch.sidebarWidth !== undefined) {
      localStorage.setItem(KEYS.sidebarWidth, String(clampWidth("sidebar", patch.sidebarWidth)));
    }
    if (patch.dockWidth !== undefined) {
      localStorage.setItem(KEYS.dockWidth, String(clampWidth("dock", patch.dockWidth)));
    }
    if (patch.dockTab !== undefined) localStorage.setItem(KEYS.dockTab, patch.dockTab);
    if (patch.dockOpen !== undefined) localStorage.setItem(KEYS.dockOpen, patch.dockOpen ? "1" : "0");
    if (patch.expandedWorkspaces !== undefined) {
      localStorage.setItem(KEYS.expandedWorkspaces, JSON.stringify(patch.expandedWorkspaces));
    }
    if (patch.collapsedWorkspaces !== undefined) {
      localStorage.setItem(KEYS.collapsedWorkspaces, JSON.stringify(patch.collapsedWorkspaces));
    }
    if (patch.collapsedSections !== undefined) {
      localStorage.setItem(KEYS.collapsedSections, JSON.stringify(patch.collapsedSections));
    }
  } catch {
    // localStorage 不可用（隐私模式）：不写入，也不阻断界面
  }
}
