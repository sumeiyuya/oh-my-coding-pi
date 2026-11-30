import test from "node:test";
import assert from "node:assert/strict";

import { extractFigureRefs, normalizeFigurePath } from "../src/figure-refs.ts";

/** 图表引用抽取（M1-02）：只抽路径，不读文件。 */

const ROOT = "D:\\desktop\\coding\\oh-my-coding-pi\\sandbox\\uiprobe-ws";

test("中英文句子里的裸路径都能抽出来", () => {
  const refs = extractFigureRefs("图已保存到 figures/ch4_flux.png，顺手也写了 results/a.jpg");
  assert.deepEqual(
    refs.map((r) => r.path),
    ["figures/ch4_flux.png", "results/a.jpg"],
  );
});

test("Markdown 图片语法", () => {
  const refs = extractFigureRefs("![混合模型残差](figures/ch4_resid.png)");
  assert.deepEqual(refs.map((r) => r.path), ["figures/ch4_resid.png"]);
});

test("反斜杠统一成正斜杠", () => {
  const refs = extractFigureRefs("saved to figures\\ch4\\plot.PNG");
  assert.deepEqual(refs.map((r) => r.path), ["figures/ch4/plot.PNG"]);
});

test("绝对路径在工作区内 → 切成相对路径", () => {
  const abs = `${ROOT}\\figures\\ch4_flux.png`;
  const refs = extractFigureRefs(`Saved: ${abs}`, ROOT);
  assert.deepEqual(refs.map((r) => r.path), ["figures/ch4_flux.png"]);
});

test("工作区外的绝对路径丢掉", () => {
  const refs = extractFigureRefs("C:\\Users\\other\\a.png and /tmp/b.png", ROOT);
  assert.deepEqual(refs, []);
  assert.equal(normalizeFigurePath("D:/elsewhere/a.png", ROOT), null);
});

test("URL 不当作图片", () => {
  const refs = extractFigureRefs("见 https://example.com/a.png 与 http://x.org/b.jpg");
  assert.deepEqual(refs, []);
});

test("node_modules 与目录穿越丢弃", () => {
  assert.deepEqual(extractFigureRefs("node_modules/pkg/logo.png"), []);
  assert.deepEqual(extractFigureRefs("figures/../secret.png"), []);
});

test("非图片扩展名不认", () => {
  assert.deepEqual(extractFigureRefs("results/ch4.csv 与 data/raw/x.parquet"), []);
});

test("引号里带空格的路径保留", () => {
  const refs = extractFigureRefs('Saved: "figures/图 1.png"');
  assert.deepEqual(refs.map((r) => r.path), ["figures/图 1.png"]);
});

test("去重按大小写，但保留首次出现的写法", () => {
  const refs = extractFigureRefs("figures/A.png ... figures/a.png ... figures/A.PNG");
  assert.deepEqual(refs.map((r) => r.path), ["figures/A.png"]);
});

test("最多 3 个，按出现顺序", () => {
  const text = "a.png b.jpg c.webp d.svg";
  const refs = extractFigureRefs(text);
  assert.deepEqual(refs.map((r) => r.path), ["a.png", "b.jpg", "c.webp"]);
  assert.deepEqual(
    extractFigureRefs(text, undefined, 2).map((r) => r.path),
    ["a.png", "b.jpg"],
  );
});

test("svg 也算图，name 是路径最后一段", () => {
  const refs = extractFigureRefs("figures/ch4.svg");
  assert.deepEqual(refs, [{ path: "figures/ch4.svg", name: "ch4.svg" }]);
});

test("空文本与超长路径安全返回", () => {
  assert.deepEqual(extractFigureRefs(""), []);
  assert.deepEqual(extractFigureRefs("x".repeat(400) + ".png"), []);
});

test("已知边界：无引号且路径含空格，只能退到最后一个无空格片段", () => {
  // 这是刻意接受的上限：裸路径正则不吃空格，否则会把整句话吞进来。
  // 工具结果里带空格的图名通常会被引号包住，那种情况已在上一条覆盖。
  const refs = extractFigureRefs("图已保存到 figures/图 1.png");
  assert.deepEqual(refs.map((r) => r.path), ["1.png"]);
});
