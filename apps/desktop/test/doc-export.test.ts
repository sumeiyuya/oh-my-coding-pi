import test from "node:test";
import assert from "node:assert/strict";

import { docxFileName } from "../src/main/doc-export.ts";

/** 导出文件名（M3-02）：Windows 非法字符要换掉，长度要收住。 */

test("正常标题直接加扩展名", () => {
  assert.equal(docxFileName("第 4 章周报"), "第 4 章周报.docx");
});

test("非法字符替换成短横线", () => {
  assert.equal(docxFileName('a/b\\c:d*e?f"g<h>i|j'), "a-b-c-d-e-f-g-h-i-j.docx");
});

test("空标题给兜底名", () => {
  assert.equal(docxFileName("   "), "文档.docx");
});

test("超长标题截断到 60 字", () => {
  const name = docxFileName("很".repeat(100));
  assert.equal(name.replace(/\.docx$/, "").length, 60);
});

/* ---------------------------------------------------------------- PDF（M3-03） */

import { docCardToHtml, pdfFileName } from "../src/main/doc-export.ts";

test("HTML：标题、小节、列表、表格都在，且中文原样", () => {
  const html = docCardToHtml({
    title: "第 4 章周报",
    source: "results/tables/a.csv",
    date: "2026-12-07",
    sections: [
      { heading: "本周进展", bullets: ["跑完 OLS"] },
      { heading: "数字", table: { headers: ["组", "EC"], rows: [["CK", "0.4"]] } },
    ],
  });
  assert.match(html, /<h1>第 4 章周报<\/h1>/);
  assert.match(html, /<h2>本周进展<\/h2>/);
  assert.match(html, /<li>跑完 OLS<\/li>/);
  assert.match(html, /<th>组<\/th>/);
  assert.match(html, /<td>0\.4<\/td>/);
  assert.match(html, /@page \{ size: A4/);
});

test("HTML：内容里的尖括号被转义，不会变成标签", () => {
  const html = docCardToHtml({
    title: "<script>alert(1)</script>",
    sections: [{ paragraphs: ["a < b & c"] }],
  });
  assert.ok(!html.includes("<script>alert"), "标题里的 script 不能原样出现");
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a &lt; b &amp; c/);
});

test("PDF 文件名：与 docx 同规则，扩展名换成 .pdf", () => {
  assert.equal(pdfFileName("第 4 章周报"), "第 4 章周报.pdf");
  assert.equal(pdfFileName("a/b:c"), "a-b-c.pdf");
});
