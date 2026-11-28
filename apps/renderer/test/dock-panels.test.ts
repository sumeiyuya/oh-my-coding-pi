import test from "node:test";
import assert from "node:assert/strict";

import {
  CORE_DOCK_PANEL_IDS,
  normalizeDockPanel,
  type DockPanelId,
} from "../src/ui-state.ts";
import { CORE_DOCK_TABS, DOCK_PANEL_DEFS, dockPanelLabel } from "../src/dock/panels.ts";

test("核心页签顺序与旧版一致", () => {
  assert.deepEqual([...CORE_DOCK_PANEL_IDS], ["files", "notebook", "artifacts", "run"]);
  assert.deepEqual(
    CORE_DOCK_TABS.map((t) => t.id),
    ["files", "notebook", "artifacts", "run"],
  );
  assert.deepEqual(
    CORE_DOCK_TABS.map((t) => t.label),
    ["文件", "笔记本", "产物", "运行"],
  );
});

test("normalizeDockPanel：未知/非字符串回落 files", () => {
  for (const id of CORE_DOCK_PANEL_IDS) assert.equal(normalizeDockPanel(id), id);
  assert.equal(normalizeDockPanel("unknown"), "files");
  assert.equal(normalizeDockPanel(""), "files");
  assert.equal(normalizeDockPanel(null), "files");
  assert.equal(normalizeDockPanel(42), "files");
});

test("未来面板已有文案，但不在核心页签里", () => {
  assert.equal(dockPanelLabel("data"), "数据");
  assert.equal(dockPanelLabel("docs"), "文档");
  assert.equal(dockPanelLabel("nope"), "文件");
  assert.equal(CORE_DOCK_TABS.some((t) => t.id === "data"), false);
  assert.ok(DOCK_PANEL_DEFS.data);
});

test("DockPanelId 可承载字符串扩展", () => {
  const id: DockPanelId = "data";
  assert.equal(id, "data");
});
