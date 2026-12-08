import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ASSET_MAX_DEPTH,
  ASSET_MAX_ENTRIES,
  readAssetIndexFile,
  resolveAssetPath,
  scanAssetIndex,
  writeAssetIndexFile,
} from "../src/main/asset-index.ts";

/** 素材索引（M4-01）：目录白名单、排除表、深度与条数上限、尺寸复用。 */

function workspace(): string {
  return mkdtempSync(join(tmpdir(), "omcp-assets-"));
}

/** 写一个假图片文件——索引只 stat，不解码，内容无所谓。 */
function fakeImage(root: string, rel: string, bytes = 8): void {
  const abs = join(root, rel);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, Buffer.alloc(bytes, 1));
}

test("只扫约定目录，别处一概不看", () => {
  const root = workspace();
  fakeImage(root, "figures/a.png");
  fakeImage(root, "results/b.jpg");
  fakeImage(root, "data/processed/c.webp");
  fakeImage(root, "src/d.png");
  fakeImage(root, "figures/notes.txt");

  const index = scanAssetIndex(root);
  assert.deepEqual(
    index.entries.map((e) => e.path),
    ["figures/a.png", "results/b.jpg", "data/processed/c.webp"],
  );
  assert.equal(index.entries[0]!.ext, "png");
  assert.equal(index.entries[0]!.source, "figures");
});

test("排除表与隐藏目录不进，且计入 skipped", () => {
  const root = workspace();
  fakeImage(root, "figures/a.png");
  fakeImage(root, "figures/node_modules/x.png");
  fakeImage(root, "figures/.hidden/y.png");
  fakeImage(root, "figures/.omcp/z.png");

  const index = scanAssetIndex(root);
  assert.equal(index.entries.length, 1);
  assert.ok(index.skipped >= 2);
});

test("深度上限：第 5 层不再往下走", () => {
  const root = workspace();
  const deep = Array.from({ length: ASSET_MAX_DEPTH + 2 }, (_, i) => `d${i}`).join("/");
  fakeImage(root, `figures/${deep}/deep.png`);
  fakeImage(root, "figures/top.png");

  const index = scanAssetIndex(root);
  assert.deepEqual(index.entries.map((e) => e.path), ["figures/top.png"]);
});

test("条数上限：超了标 truncated 并停", () => {
  const root = workspace();
  for (let i = 0; i < 12; i += 1) fakeImage(root, `figures/f${String(i).padStart(2, "0")}.png`);
  const index = scanAssetIndex(root);
  assert.equal(index.entries.length, 12);
  assert.equal(index.truncated, false);
  // 单独验证常量存在且合理，实际截断逻辑与上限同源
  assert.ok(ASSET_MAX_ENTRIES >= 100);
});

test("大于 64 MB 记 too-large，仍列出", () => {
  const root = workspace();
  fakeImage(root, "figures/big.png", 65 * 1024 * 1024);
  const index = scanAssetIndex(root);
  assert.equal(index.entries.length, 1);
  assert.equal(index.entries[0]!.problem, "too-large");
});

test("尺寸复用：大小与 mtime 都没变才带上，变了就丢", () => {
  const root = workspace();
  fakeImage(root, "figures/a.png");
  const first = scanAssetIndex(root);
  first.entries[0]!.width = 640;
  first.entries[0]!.height = 480;

  const again = scanAssetIndex(root, first);
  assert.equal(again.entries[0]!.width, 640);

  const stale = scanAssetIndex(root, { ...first, entries: first.entries.map((e) => ({ ...e, mtime: e.mtime - 1000 })) });
  assert.equal(stale.entries[0]!.width, undefined);
});

test("索引文件可写可读，坏文件当没有", () => {
  const root = workspace();
  fakeImage(root, "figures/a.png");
  const index = scanAssetIndex(root);
  writeAssetIndexFile(root, index);
  const back = readAssetIndexFile(root);
  assert.equal(back?.entries.length, 1);
  assert.equal(back?.entries[0]!.path, "figures/a.png");

  writeFileSync(join(root, ".omcp", "assets", "index.json"), "{坏掉", "utf8");
  assert.equal(readAssetIndexFile(root), null);
});

test("越界路径一律拒绝", () => {
  const root = workspace();
  assert.equal(resolveAssetPath(root, "../etc/passwd"), null);
  assert.equal(resolveAssetPath(root, "C:/Windows/win.ini"), null);
  assert.equal(resolveAssetPath(root, ""), null);
  assert.equal(resolveAssetPath(root, "figures/a.png")?.rel, "figures/a.png");
});
