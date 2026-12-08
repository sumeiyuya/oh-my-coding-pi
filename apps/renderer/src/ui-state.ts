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

/**
 * 已实现的右坞面板。M1–M4 加 data/terminal/docs/canvas 时，把 ID 追加到这里；
 * 类型放宽到 string，便于 M0-07 先把接线泛化，未实现的值在读取时回落 files。
 */
/**
 * 右坞面板 id 的全集。前四个是 M0 的核心页签，后续里程碑依次追加；
 * 每个模式显示哪几个由 `MODU_UI[mode].dockTabs` 决定。
 */
export const CORE_DOCK_PANEL_IDS = [
  "files",
  "notebook",
  "artifacts",
  "run",
  "data",
  "literature",
  "docs",
  "changes",
  "terminal",
  "tasks",
  "schedule",
  "canvas",
  "assets",
  "drafts",
  "snapshots",
  "skills",
  "agents",
] as const;

export type DockPanelId = (typeof CORE_DOCK_PANEL_IDS)[number] | (string & {});

export function normalizeDockPanel(value: unknown): DockPanelId {
  return typeof value === "string" && (CORE_DOCK_PANEL_IDS as readonly string[]).includes(value)
    ? value
    : "files";
}

/**
 * 可选的界面主题（配色层）。0.8.3 起只剩样张四套：
 * quiet / cockpit / paper / aurora。
 * 旧值 dark / light 不再被接受，读取时按 auto 处理并清键。
 */
export type ThemeId = "quiet" | "cockpit" | "paper" | "aurora";

/** 跟随模式（按模式取默认主题）或显式选定某套主题；0.8.2 移除经典两档。 */
export type ThemeMode = "auto" | ThemeId;

export interface UiState {
  /** 当前模式；切换器写入，刷新后保持 */
  mode: ModeId;
  /** 跟随模式（默认）或经典深/浅色；M0-06 应用，0.8.2 移除经典两档 */
  themeMode: ThemeMode;
  /** 是否已经看过首次切换说明（M0-11） */
  modeIntroSeen: boolean;
  sidebarWidth: number;
  dockWidth: number;
  dockTab: DockPanelId;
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
  themeMode: "auto",
  modeIntroSeen: false,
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
  themeMode: "omcp.global.theme-mode",
  modeIntroSeen: "omcp.global.mode-intro-seen",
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

/** 旧版主题键：只读一次用于清理，不再决定默认（默认跟随模式） */
const LEGACY_THEME_KEY = "omcp.theme";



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

function validThemeMode(value: string | null): value is ThemeMode {
  return (
    value === "auto" ||
    value === "quiet" ||
    value === "cockpit" ||
    value === "paper" ||
    value === "aurora"
  );
}

/**
 * 主题模式：
 * - 新键有效 → 用新键，顺手删旧 `omcp.theme`；
 * - 否则一律回到 auto（跟随模式），并清掉旧键与无效新键。
 *
 * 0.8.0 起外观默认由模式决定；M1 起配色可独立于模式选择。
 */
function readThemeMode(): ThemeMode {
  try {
    const current = localStorage.getItem(KEYS.themeMode);
    if (validThemeMode(current)) {
      if (localStorage.getItem(LEGACY_THEME_KEY) !== null) localStorage.removeItem(LEGACY_THEME_KEY);
      return current;
    }
    if (current !== null) localStorage.removeItem(KEYS.themeMode);
    if (localStorage.getItem(LEGACY_THEME_KEY) !== null) localStorage.removeItem(LEGACY_THEME_KEY);
    return UI_DEFAULTS.themeMode;
  } catch {
    return UI_DEFAULTS.themeMode;
  }
}

export function loadUiState(): UiState {
  let dockTab: DockPanelId = UI_DEFAULTS.dockTab;
  let mode: ModeId = UI_DEFAULTS.mode;
  // 旧模式的语义只保留“开/合”这一半：尺寸本来就是分开存的，不需要重算
  let legacyDockOpen: boolean | null = null;
  try {
    mode = normalizeMode(localStorage.getItem(KEYS.mode));
    const rawTab = localStorage.getItem(KEYS.dockTab);
    if (rawTab) dockTab = normalizeDockPanel(rawTab);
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
    themeMode: readThemeMode(),
    modeIntroSeen: readBool(KEYS.modeIntroSeen, UI_DEFAULTS.modeIntroSeen),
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
    if (patch.themeMode !== undefined) {
      localStorage.setItem(KEYS.themeMode, patch.themeMode);
    }
    if (patch.modeIntroSeen !== undefined) {
      localStorage.setItem(KEYS.modeIntroSeen, patch.modeIntroSeen ? "1" : "0");
    }
    if (patch.sidebarWidth !== undefined) {
      localStorage.setItem(KEYS.sidebarWidth, String(clampWidth("sidebar", patch.sidebarWidth)));
    }
    if (patch.dockWidth !== undefined) {
      localStorage.setItem(KEYS.dockWidth, String(clampWidth("dock", patch.dockWidth)));
    }
    if (patch.dockTab !== undefined) localStorage.setItem(KEYS.dockTab, normalizeDockPanel(patch.dockTab));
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
