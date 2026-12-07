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
