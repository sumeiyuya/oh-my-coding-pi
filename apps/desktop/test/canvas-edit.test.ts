import test from "node:test";
import assert from "node:assert/strict";

import {
  CANVAS_UNDO_STEPS,
  addImageLayer,
  addTextLayer,
  blankCanvas,
  fitScale,
  lowerLayer,
  moveLayer,
  pushHistory,
  raiseLayer,
  removeLayer,
  resizeLayer,
  toBack,
  toFront,
  updateLayer,
} from "../../renderer/src/canvas-edit.ts";

/** 画布编辑纯函数（M4-07）：增删改、层级、边界夹取、撤销栈。 */

function doc() {
  return blankCanvas("fig1", "图 1");
}

test("新建图片层：按比例给高度，落在页面内", () => {
  const { doc: d, layer } = addImageLayer(doc(), "figures/a.png", { width: 2, height: 1 });
  assert.equal(layer.kind, "image");
  assert.equal(layer.path, "figures/a.png");
  assert.equal(layer.width, 360);
  assert.equal(layer.height, 180);
  assert.ok(layer.x + layer.width <= d.page.width);
  assert.equal(d.layers.length, 1);
});

test("新建文字层默认值完整", () => {
  const { layer } = addTextLayer(doc(), "图注");
  assert.equal(layer.kind, "text");
  assert.equal(layer.text, "图注");
  assert.equal(layer.fontSize, 20);
  assert.equal(layer.color, "#1f2328");
});

test("id 递增且不重复", () => {
  let d = doc();
  const a = addTextLayer(d);
  d = a.doc;
  const b = addTextLayer(d);
  d = b.doc;
  const c = addImageLayer(d, "x.png").doc;
  assert.deepEqual([a.layer.id, b.layer.id, c.layers[2]!.id], ["txt-1", "txt-2", "img-1"]);
});

test("移动夹在页面附近，不能拖到点不到", () => {
  let d = addTextLayer(doc()).doc;
  const id = d.layers[0]!.id;
  d = moveLayer(d, id, 99999, 99999);
  assert.ok(d.layers[0]!.x <= d.page.width - 40);
  d = moveLayer(d, id, -99999, -99999);
  assert.ok(d.layers[0]!.x >= -d.layers[0]!.width + 40);
});

test("缩放最小 24 px", () => {
  let d = addTextLayer(doc()).doc;
  const id = d.layers[0]!.id;
  d = resizeLayer(d, id, 1, 1);
  assert.deepEqual([d.layers[0]!.width, d.layers[0]!.height], [24, 24]);
});

test("更新文字不改变 id 与 kind", () => {
  let d = addTextLayer(doc()).doc;
  const id = d.layers[0]!.id;
  d = updateLayer(d, id, { text: "新图注", fontSize: 28, id: "篡改", kind: "image" });
  assert.equal(d.layers[0]!.id, id);
  assert.equal(d.layers[0]!.kind, "text");
  assert.equal(d.layers[0]!.text, "新图注");
  assert.equal(d.layers[0]!.fontSize, 28);
});

test("层级：上移下移置顶置底", () => {
  let d = doc();
  for (const t of ["一", "二", "三"]) d = addTextLayer(d, t).doc;
  const [a, , c] = d.layers.map((l) => l.id) as [string, string, string];
  // 顺序：把第一层往上挪一位后应为 [二, 一, 三]
  d = raiseLayer(d, a);
  assert.deepEqual(d.layers.map((l) => l.text), ["二", "一", "三"]);
  d = lowerLayer(d, a);
  assert.deepEqual(d.layers.map((l) => l.text), ["一", "二", "三"]);
  d = toFront(d, a);
  assert.deepEqual(d.layers.map((l) => l.text), ["二", "三", "一"]);
  d = toBack(d, c);
  assert.deepEqual(d.layers.map((l) => l.text), ["三", "二", "一"]);
});

test("删除图层", () => {
  let d = addTextLayer(doc(), "删我").doc;
  const id = d.layers[0]!.id;
  d = removeLayer(d, id);
  assert.equal(d.layers.length, 0);
});

test("撤销栈超步数丢最旧", () => {
  let history: ReturnType<typeof blankCanvas>[] = [];
  for (let i = 0; i < CANVAS_UNDO_STEPS + 10; i += 1) history = pushHistory(history, doc());
  assert.equal(history.length, CANVAS_UNDO_STEPS);
});

test("fitScale 夹在 0.1–1", () => {
  assert.equal(fitScale(1200, 1000, true), 0.8133333333333334);
  assert.equal(fitScale(1200, 100, true), 0.1);
  assert.equal(fitScale(1200, 4000, true), 1);
  assert.equal(fitScale(1200, 1000, false), 1);
});

test("blankCanvas 默认页面与空图层", () => {
  const d = blankCanvas("s", "标题");
  assert.deepEqual(d.page, { width: 1200, height: 1600, background: "#ffffff" });
  assert.equal(d.layers.length, 0);
  assert.equal(d.version, 1);
});
