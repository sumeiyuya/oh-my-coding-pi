import test from "node:test";
import assert from "node:assert/strict";

import { UI_DEFAULTS, UI_LIMITS, clampWidth, loadUiState, saveUiState } from "../src/ui-state.ts";

/**
 * 界面状态的纯逻辑（PR1 / 2026-11-16）。
 *
 * 布局模式已删除，所以这里锁两件事：
 * 1. 宽度钳制没变；
 * 2. 旧键 `layout-mode` 只在第一次读取时换算成右坞开合，随后删除——不能把老用户弹一脸。
 */

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, String(v));
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  clear(): void {
    this.m.clear();
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  get length(): number {
    return this.m.size;
  }
}

function freshStorage(): MemoryStorage {
  const s = new MemoryStorage();
  Object.defineProperty(globalThis, "localStorage", { value: s, configurable: true });
  return s;
}

test("左栏宽度：低于下限/高于上限都被夹住", () => {
  assert.equal(clampWidth("sidebar", 100), UI_LIMITS.sidebar.min);
  assert.equal(clampWidth("sidebar", 999), UI_LIMITS.sidebar.max);
  assert.equal(clampWidth("sidebar", 300), 300);
});

test("右坞宽度：280–520", () => {
  assert.equal(clampWidth("dock", 0), UI_LIMITS.dock.min);
  assert.equal(clampWidth("dock", 800), UI_LIMITS.dock.max);
  assert.equal(clampWidth("dock", 480), 480);
});

test("非数字输入回落到默认值", () => {
  assert.equal(clampWidth("sidebar", Number.NaN), UI_DEFAULTS.sidebarWidth);
  assert.equal(clampWidth("dock", Number.NaN), UI_DEFAULTS.dockWidth);
});

test("没有旧键时：右坞默认展开", () => {
  freshStorage();
  assert.equal(loadUiState().dockOpen, true);
});

test("旧“专注”迁移成“右坞收起”，并删掉旧键", () => {
  const s = freshStorage();
  s.setItem("omcp.global.layout-mode", "focus");
  const ui = loadUiState();
  assert.equal(ui.dockOpen, false);
  assert.equal(s.getItem("omcp.global.layout-mode"), null);
});

test("旧“笔记本优先”迁移成“右坞展开”", () => {
  const s = freshStorage();
  s.setItem("omcp.global.layout-mode", "notebook");
  assert.equal(loadUiState().dockOpen, true);
  assert.equal(s.getItem("omcp.global.layout-mode"), null);
});

test("新键优先于旧键（迁移不覆盖用户当前状态）", () => {
  const s = freshStorage();
  s.setItem("omcp.global.layout-mode", "chat");
  s.setItem("omcp.global.dock-open", "0");
  assert.equal(loadUiState().dockOpen, false);
});

test("saveUiState 写入 dockOpen，再读回来一致", () => {
  const s = freshStorage();
  saveUiState({ dockOpen: false });
  assert.equal(s.getItem("omcp.global.dock-open"), "0");
  assert.equal(loadUiState().dockOpen, false);
  saveUiState({ dockOpen: true });
  assert.equal(loadUiState().dockOpen, true);
});

test("保存时宽度仍然被钳制", () => {
  const s = freshStorage();
  saveUiState({ sidebarWidth: 10, dockWidth: 9999 });
  assert.equal(s.getItem("omcp.global.sidebar-width"), String(UI_LIMITS.sidebar.min));
  assert.equal(s.getItem("omcp.global.dock-width"), String(UI_LIMITS.dock.max));
});

test("修改3：旧左栏折叠键被删除，状态里不再有 sidebarCollapsed", () => {
  const s = freshStorage();
  s.setItem("omcp.global.sidebar-collapsed", "1");
  const ui = loadUiState();
  assert.equal((ui as Record<string, unknown>).sidebarCollapsed, undefined);
  assert.equal(s.getItem("omcp.global.sidebar-collapsed"), null);
});

test("展开的工作区分组可保存/读回", () => {
  const s = freshStorage();
  saveUiState({ expandedWorkspaces: ["D:\a", "D:\b"] });
  assert.deepEqual(loadUiState().expandedWorkspaces, ["D:\a", "D:\b"]);
  s.setItem("omcp.global.expanded-workspaces", "not json");
  assert.deepEqual(loadUiState().expandedWorkspaces, []);
});

test("修改三：当前工作区的折叠状态可保存/读回，坏数据回落空", () => {
  const s = freshStorage();
  saveUiState({ collapsedWorkspaces: ["D:\lab-a"] });
  assert.deepEqual(loadUiState().collapsedWorkspaces, ["D:\lab-a"]);
  assert.deepEqual(loadUiState().expandedWorkspaces, [], "两套集合互不污染");

  s.setItem("omcp.global.collapsed-workspaces", "not json");
  assert.deepEqual(loadUiState().collapsedWorkspaces, []);
});

test("修改三：没有存过时默认空（当前组默认展开）", () => {
  freshStorage();
  assert.deepEqual(loadUiState().collapsedWorkspaces, []);
  assert.deepEqual(UI_DEFAULTS.collapsedWorkspaces, []);
});

test("修改五续：侧栏两段（项目 / 会话）的折叠状态可保存/读回", () => {
  const s = freshStorage();
  saveUiState({ collapsedSections: ["projects"] });
  assert.deepEqual(loadUiState().collapsedSections, ["projects"]);
  saveUiState({ collapsedSections: ["projects", "sessions"] });
  assert.deepEqual(loadUiState().collapsedSections, ["projects", "sessions"]);
  s.setItem("omcp.global.collapsed-sections", "not json");
  assert.deepEqual(loadUiState().collapsedSections, []);
});

test("修改五续：默认都不折叠（首次打开两段都是展开的）", () => {
  freshStorage();
  assert.deepEqual(loadUiState().collapsedSections, []);
  assert.deepEqual(loadUiState().collapsedWorkspaces, [], "两条折叠轨互不污染");
});

/* ---------------------------------------------------------------- M0-04 / M0-06 */

test("M0-04：默认模式是 research", () => {
  freshStorage();
  assert.equal(loadUiState().mode, "research");
  assert.equal(UI_DEFAULTS.mode, "research");
});

test("M0-04：mode 可保存/读回，非法值回落 research", () => {
  const s = freshStorage();
  saveUiState({ mode: "developer" });
  assert.equal(s.getItem("omcp.global.mode"), "developer");
  assert.equal(loadUiState().mode, "developer");

  s.setItem("omcp.global.mode", "unknown");
  assert.equal(loadUiState().mode, "research");
  s.setItem("omcp.global.mode", "Research");
  assert.equal(loadUiState().mode, "research");
});

test("M0-06：默认跟随模式（auto）", () => {
  freshStorage();
  assert.equal(loadUiState().themeMode, "auto");
  assert.equal(UI_DEFAULTS.themeMode, "auto");
});

test("M0-06：旧 omcp.theme 只清理，不再决定默认", () => {
  const s = freshStorage();
  s.setItem("omcp.theme", "light");
  const ui = loadUiState();
  assert.equal(ui.themeMode, "auto");
  assert.equal(s.getItem("omcp.theme"), null, "旧键读完即删");
  assert.equal(s.getItem("omcp.global.theme-mode"), null, "不把旧值写成新键");
});

test("M0-04/M0-06：新 theme-mode 优先，并顺手清旧主题键", () => {
  const s = freshStorage();
  s.setItem("omcp.global.theme-mode", "cockpit");
  s.setItem("omcp.theme", "light");
  assert.equal(loadUiState().themeMode, "cockpit");
  assert.equal(s.getItem("omcp.theme"), null);
});

test("M0-06：新 theme-mode 损坏时回落 auto，并清掉损坏值", () => {
  const s = freshStorage();
  s.setItem("omcp.global.theme-mode", "system");
  s.setItem("omcp.theme", "light");
  assert.equal(loadUiState().themeMode, "auto");
  assert.equal(s.getItem("omcp.global.theme-mode"), null);
  assert.equal(s.getItem("omcp.theme"), null);
});

test("M0-06：saveUiState 写新主题键，不复活旧键", () => {
  const s = freshStorage();
  s.setItem("omcp.theme", "light");
  loadUiState();
  saveUiState({ themeMode: "aurora" });
  assert.equal(s.getItem("omcp.global.theme-mode"), "aurora");
  assert.equal(s.getItem("omcp.theme"), null);
  assert.equal(loadUiState().themeMode, "aurora");
});

test("0.8.3：旧的经典主题值读回 auto，并清掉键", () => {
  const s = freshStorage();
  s.setItem("omcp.global.theme-mode", "light");
  assert.equal(loadUiState().themeMode, "auto");
  assert.equal(s.getItem("omcp.global.theme-mode"), null, "无效值读完即删");
});

/* ---------------------------------------------------------------- M0-07 */

test("M0-07：旧右坞页签值仍可读，未知值回落 files", () => {
  const s = freshStorage();
  for (const tab of ["notebook", "artifacts", "run"]) {
    s.setItem("omcp.global.dock-tab", tab);
    assert.equal(loadUiState().dockTab, tab);
  }
  s.setItem("omcp.global.dock-tab", "unknown-panel");
  assert.equal(loadUiState().dockTab, "files");
  s.setItem("omcp.global.dock-tab", "");
  assert.equal(loadUiState().dockTab, "files");
});

test("M0-07：保存未知页签时按 files 落盘（M4 起 canvas/assets 已入全集，改用不存在的 id）", () => {
  const s = freshStorage();
  saveUiState({ dockTab: "no-such-panel" });
  assert.equal(s.getItem("omcp.global.dock-tab"), "files");
  assert.equal(loadUiState().dockTab, "files");
});

test("M4：canvas / assets / drafts / snapshots 都是合法页签", () => {
  const s = freshStorage();
  for (const id of ["canvas", "assets", "drafts", "snapshots"]) {
    saveUiState({ dockTab: id });
    assert.equal(loadUiState().dockTab, id);
  }
});

/* ---------------------------------------------------------------- M0-11 */

test("M0-11：首次切换提示默认未看过，可保存/读回", () => {
  const s = freshStorage();
  assert.equal(loadUiState().modeIntroSeen, false);
  saveUiState({ modeIntroSeen: true });
  assert.equal(s.getItem("omcp.global.mode-intro-seen"), "1");
  assert.equal(loadUiState().modeIntroSeen, true);
  saveUiState({ modeIntroSeen: false });
  assert.equal(s.getItem("omcp.global.mode-intro-seen"), "0");
  assert.equal(loadUiState().modeIntroSeen, false);
});

test("M0-11：坏值按未看过处理", () => {
  const s = freshStorage();
  s.setItem("omcp.global.mode-intro-seen", "yes");
  assert.equal(loadUiState().modeIntroSeen, false);
});
