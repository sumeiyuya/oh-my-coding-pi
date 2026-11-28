import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_MODE,
  MODE_IDS,
  MODE_PERMISSION,
  MODE_PROTOCOL_VERSION,
  isModeId,
  normalizeMode,
} from "../src/modes.ts";

test("四个模式 ID 唯一且顺序稳定", () => {
  assert.deepEqual([...MODE_IDS], ["research", "developer", "office", "creative"]);
  assert.equal(new Set(MODE_IDS).size, 4);
});

test("每个模式都有默认权限，且开发不是 allow-all", () => {
  assert.deepEqual(Object.keys(MODE_PERMISSION).sort(), [...MODE_IDS].sort());
  assert.equal(MODE_PERMISSION.research, "deny-risky");
  assert.equal(MODE_PERMISSION.developer, "ask-risky");
  assert.equal(MODE_PERMISSION.office, "deny-risky");
  assert.equal(MODE_PERMISSION.creative, "deny-risky");
  assert.notEqual(MODE_PERMISSION.developer, "allow-all");
});

test("isModeId 只接受精确的四个值", () => {
  for (const id of MODE_IDS) assert.equal(isModeId(id), true);
  for (const bad of ["Research", " research", "research ", "dev", "", null, undefined, 1, {}, []]) {
    assert.equal(isModeId(bad), false, `应拒绝 ${String(bad)}`);
  }
});

test("normalizeMode 对非法值回落 research", () => {
  assert.equal(DEFAULT_MODE, "research");
  for (const id of MODE_IDS) assert.equal(normalizeMode(id), id);
  for (const bad of ["Research", "office ", "unknown", "", null, undefined, 42]) {
    assert.equal(normalizeMode(bad), "research");
  }
});

test("协议版本是正整数", () => {
  assert.equal(Number.isInteger(MODE_PROTOCOL_VERSION), true);
  assert.ok(MODE_PROTOCOL_VERSION >= 1);
});
