import test from "node:test";
import assert from "node:assert/strict";

import { extractFileRefs, splitRefs } from "../src/file-refs.ts";

/** `path:line` 引用（M2-06）：只切文本，不查盘。 */

test("常见写法：相对路径 + 行号", () => {
  const refs = extractFileRefs("at apps/renderer/src/App.tsx:1475:12");
  assert.deepEqual(refs, [{ path: "apps/renderer/src/App.tsx", line: 1475, column: 12 }]);
});

test("去掉 ./ 前缀，反斜杠转正斜杠", () => {
  assert.deepEqual(extractFileRefs("./analysis/x.py:3"), [{ path: "analysis/x.py", line: 3 }]);
  assert.deepEqual(extractFileRefs("src\\main.ts:42"), [{ path: "src/main.ts", line: 42 }]);
});

test("一行多个引用按出现顺序", () => {
  const refs = extractFileRefs("见 a.ts:1 与 data/ch4.csv:8");
  assert.deepEqual(refs.map((r) => `${r.path}:${r.line}`), ["a.ts:1", "data/ch4.csv:8"]);
});

test("URL 不算文件引用", () => {
  assert.deepEqual(extractFileRefs("https://example.com/a.png:80"), []);
  assert.deepEqual(extractFileRefs("http://localhost:3000/index.html:1"), []);
});

test("没有行号的裸路径不匹配", () => {
  assert.deepEqual(extractFileRefs("打开 figures/a.png 看看"), []);
});

test("行号超界不认（多半是端口或时间）", () => {
  assert.deepEqual(extractFileRefs("x.ts:9999999"), []);
  assert.deepEqual(extractFileRefs("x.ts:0"), []);
});

test("中文路径也能认", () => {
  assert.deepEqual(extractFileRefs("数据/说明.md:12"), [{ path: "数据/说明.md", line: 12 }]);
});

test("splitRefs：把一行切成文本与引用片段", () => {
  const segs = splitRefs("错误在 src/a.ts:42 这一行");
  assert.equal(segs.length, 3);
  assert.equal(segs[0]!.text, "错误在 ");
  assert.deepEqual(segs[1]!.ref, { path: "src/a.ts", line: 42 });
  assert.equal(segs[2]!.text, " 这一行");
});

test("splitRefs：没有引用时原样返回一段", () => {
  assert.deepEqual(splitRefs("普通一行"), [{ text: "普通一行" }]);
  assert.deepEqual(splitRefs(""), [{ text: "" }]);
});
