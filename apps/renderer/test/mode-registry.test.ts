import test from "node:test";
import assert from "node:assert/strict";

import { MODE_UI, MODE_UI_ORDER, getModeUi } from "../src/modes/registry.ts";

const ALLOWED_TABS = [
  "files",
  "notebook",
  "artifacts",
  "run",
  "data",
  "literature",
  "changes",
  "terminal",
  "docs",
  "tasks",
  "schedule",
  "canvas",
  "assets",
  "drafts",
  "snapshots",
  "skills",
  "agents",
];

test("四套模式配置齐全且顺序稳定", () => {
  assert.deepEqual([...MODE_UI_ORDER], ["research", "developer", "office", "creative"]);
  assert.deepEqual(Object.keys(MODE_UI).sort(), [...MODE_UI_ORDER].sort());
});

test("每套配置的 id 与键一致，显示名不重复", () => {
  const labels = new Set<string>();
  const ens = new Set<string>();
  for (const id of MODE_UI_ORDER) {
    const ui = MODE_UI[id];
    assert.equal(ui.id, id);
    assert.ok(ui.label.length > 0);
    assert.ok(ui.en.length > 0);
    labels.add(ui.label);
    ens.add(ui.en);
  }
  assert.equal(labels.size, 4);
  assert.equal(ens.size, 4);
});

test("每个模式声明自己的默认主题，且是四套样张之一", () => {
  assert.equal(MODE_UI.research.defaultTheme, "quiet");
  assert.equal(MODE_UI.developer.defaultTheme, "cockpit");
  assert.equal(MODE_UI.office.defaultTheme, "paper");
  assert.equal(MODE_UI.creative.defaultTheme, "aurora");
  const sampled = new Set(["quiet", "cockpit", "paper", "aurora"]);
  for (const id of MODE_UI_ORDER) {
    assert.ok(sampled.has(MODE_UI[id].defaultTheme), `${id} 默认主题不在样张内`);
  }
});

test("dockTabs 只引用已有面板，且不重复", () => {
  for (const id of MODE_UI_ORDER) {
    const tabs = MODE_UI[id].dockTabs;
    assert.ok(tabs.length > 0);
    assert.equal(new Set(tabs).size, tabs.length);
    for (const tab of tabs) assert.ok(ALLOWED_TABS.includes(tab), `${id} 出现未知页签 ${tab}`);
  }
});

test("数据面板给科研与办公（M3-08 复用），其余两个模式没有", () => {
  assert.ok(MODE_UI.research.dockTabs.includes("data"));
  assert.ok(MODE_UI.office.dockTabs.includes("data"), "办公模式复用同一套表格");
  for (const id of ["developer", "creative"] as const) {
    assert.ok(!MODE_UI[id].dockTabs.includes("data"), `${id} 不应有数据页签`);
  }
});

test("chips 非空、id 唯一、label 非空", () => {
  for (const id of MODE_UI_ORDER) {
    const chips = MODE_UI[id].chips;
    assert.ok(chips.length > 0);
    assert.equal(new Set(chips.map((c) => c.id)).size, chips.length);
    for (const chip of chips) {
      assert.ok(chip.id.length > 0);
      assert.ok(chip.label.length > 0);
    }
  }
});

test("skillPack 预留 ID，且按模式分隔", () => {
  for (const id of MODE_UI_ORDER) {
    assert.match(MODE_UI[id].skillPack, /^builtin\/[a-z]+$/);
  }
  assert.equal(MODE_UI.research.skillPack, "builtin/research");
  assert.equal(getModeUi("creative"), MODE_UI.creative);
});

test("四套输入区 chips 各不相同，且每套 3–6 个", () => {
  const signatures = MODE_UI_ORDER.map((id) => MODE_UI[id].chips.map((c) => c.label).join("|"));
  assert.equal(new Set(signatures).size, 4);
  for (const id of MODE_UI_ORDER) {
    const n = MODE_UI[id].chips.length;
    // 科研 6 个（M1-07 加「图注」），其余 4 个；上限放到 6 是为了提示真正失控的增长
    assert.ok(n >= 3 && n <= 6, `${id} chips=${n}`);
  }
});

test("M4：创作模式把素材/画布/草稿/快照放进右坞", () => {
  const tabs = MODE_UI.creative.dockTabs;
  for (const id of ["assets", "canvas", "drafts", "snapshots"] as const) {
    assert.ok(tabs.includes(id), `创作模式缺 ${id}`);
  }
  // 其他三个模式不该被这四个面板挤进来
  for (const id of ["research", "developer", "office"] as const) {
    for (const tab of ["assets", "canvas", "drafts", "snapshots"]) {
      assert.ok(!MODE_UI[id].dockTabs.includes(tab), `${id} 不该有 ${tab}`);
    }
  }
});

test("M4：创作模式的 chips 接上画布与图片动作", () => {
  const byId = new Map(MODE_UI.creative.chips.map((c) => [c.id, c]));
  assert.equal(byId.get("image")?.action, "image");
  assert.equal(byId.get("canvas")?.action, "canvas");
  assert.equal(byId.get("cite")?.action, "caption");
});
