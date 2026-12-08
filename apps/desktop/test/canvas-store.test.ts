import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  CANVAS_MAX_LAYERS,
  listCanvas,
  loadCanvas,
  normalizeCanvasDoc,
  saveCanvas,
} from "../src/main/canvas-store.ts";

/** 画布文档（M4-06）：坏的图层丢掉、好的留下；页面与图层夹在安全范围。 */

function workspace(): string {
  return mkdtempSync(join(tmpdir(), "omcp-canvas-"));
}

const baseDoc = (over: Record<string, unknown> = {}) => ({
  version: 1 as const,
  slug: "fig1",
  title: "图 1",
  page: { width: 1200, height: 1600, background: "#ffffff" },
  layers: [
    { id: "a", kind: "image", path: "figures/a.png", x: 10, y: 20, width: 400, height: 300 },
    { id: "b", kind: "text", text: "图注", x: 10, y: 340, width: 400, height: 60, fontSize: 18 },
  ],
  updatedAt: "2026-12-07T00:00:00.000Z",
  ...over,
});

test("存了能读回，图层顺序不变", () => {
  const root = workspace();
  assert.deepEqual(saveCanvas(root, baseDoc() as never), { ok: true });
  const doc = loadCanvas(root, "fig1").doc;
  assert.ok(doc);
  assert.deepEqual(doc.layers.map((l) => l.id), ["a", "b"]);
  assert.equal(doc.page.width, 1200);
});

test("坏的图层丢掉，好的留下", () => {
  const doc = normalizeCanvasDoc(
    baseDoc({
      layers: [
        { id: "ok", kind: "image", path: "figures/a.png", x: 0, y: 0, width: 100, height: 100 },
        { id: "no-kind", path: "figures/a.png" },
        { id: "no-path", kind: "image", x: 0, y: 0, width: 10, height: 10 },
        { id: "ok-text", kind: "text", text: "hi", x: 0, y: 0, width: 10, height: 10 },
      ],
    }),
    "fig1",
  );
  assert.deepEqual(doc.layers.map((l) => l.id), ["ok", "ok-text"]);
});

test("页面尺寸夹在 200–8000，背景非法回落白色", () => {
  const doc = normalizeCanvasDoc(baseDoc({ page: { width: 1, height: 999999, background: "red" } }), "fig1");
  assert.equal(doc.page.width, 200);
  assert.equal(doc.page.height, 8000);
  assert.equal(doc.page.background, "#ffffff");
});

test("图层数上限 200", () => {
  const many = Array.from({ length: CANVAS_MAX_LAYERS + 30 }, (_, i) => ({
    id: `l${i}`,
    kind: "text",
    text: "x",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
  }));
  assert.equal(normalizeCanvasDoc(baseDoc({ layers: many }), "fig1").layers.length, CANVAS_MAX_LAYERS);
});

test("空画布也能存能读", () => {
  const root = workspace();
  saveCanvas(root, baseDoc({ layers: [] }) as never);
  const doc = loadCanvas(root, "fig1").doc;
  assert.ok(doc);
  assert.equal(doc.layers.length, 0);
});

test("写第二版留 .bak", () => {
  const root = workspace();
  saveCanvas(root, baseDoc() as never);
  saveCanvas(root, baseDoc({ title: "图 1 改" }) as never);
  assert.ok(existsSync(join(root, ".omcp", "canvas", "fig1.json.bak")));
  assert.equal(loadCanvas(root, "fig1").doc?.title, "图 1 改");
});

test("读不存在的画布给 error 而不是抛", () => {
  const res = loadCanvas(workspace(), "nope");
  assert.equal(res.doc, null);
  assert.ok(res.error);
});

test("坏 JSON 文件不炸，列表跳过它", () => {
  const root = workspace();
  saveCanvas(root, baseDoc() as never);
  mkdirSync(join(root, ".omcp", "canvas"), { recursive: true });
  writeFileSync(join(root, ".omcp", "canvas", "broken.json"), "{坏", "utf8");
  const res = listCanvas(root);
  assert.equal(res.canvases.length, 1);
  assert.equal(res.canvases[0]!.slug, "fig1");
});

test("按更新时间倒序列出", () => {
  const root = workspace();
  saveCanvas(root, { ...baseDoc(), slug: "old", updatedAt: "2026-01-01T00:00:00.000Z" } as never);
  writeFileSync(
    join(root, ".omcp", "canvas", "old.json"),
    JSON.stringify({ ...baseDoc(), slug: "old", updatedAt: "2026-01-01T00:00:00.000Z" }),
    "utf8",
  );
  saveCanvas(root, { ...baseDoc(), slug: "new", updatedAt: "2026-12-01T00:00:00.000Z" } as never);
  writeFileSync(
    join(root, ".omcp", "canvas", "new.json"),
    JSON.stringify({ ...baseDoc(), slug: "new", updatedAt: "2026-12-01T00:00:00.000Z" }),
    "utf8",
  );
  assert.deepEqual(listCanvas(root).canvases.map((c) => c.slug), ["new", "old"]);
});
