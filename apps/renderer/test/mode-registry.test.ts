import test from "node:test";
import assert from "node:assert/strict";

import { MODE_UI, MODE_UI_ORDER, getModeUi } from "../src/modes/registry.ts";

const ALLOWED_TABS = ["files", "notebook", "artifacts", "run"];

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

test("强调色与视觉样张一致", () => {
  assert.equal(MODE_UI.research.accent, "#0E7C66");
  assert.equal(MODE_UI.developer.accent, "#58A6FF");
  assert.equal(MODE_UI.office.accent, "#2F4B7C");
  assert.equal(MODE_UI.creative.accent, "#FF7A59");
  for (const id of MODE_UI_ORDER) {
    assert.match(MODE_UI[id].accent, /^#[0-9A-F]{6}$/i);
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

test("四套输入区 chips 各不相同，且每套 3–5 个", () => {
  const signatures = MODE_UI_ORDER.map((id) => MODE_UI[id].chips.map((c) => c.label).join("|"));
  assert.equal(new Set(signatures).size, 4);
  for (const id of MODE_UI_ORDER) {
    const n = MODE_UI[id].chips.length;
    assert.ok(n >= 3 && n <= 5, `${id} chips=${n}`);
  }
});
