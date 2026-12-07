import test from "node:test";
import assert from "node:assert/strict";

import { buildMailDraft, mailFileName } from "../src/mail-draft.ts";

/** 邮件草稿（M3-07）：只生成文本，不发送。 */

const card = {
  title: "第 4 章周报",
  source: "results/tables/ch4_flux.csv",
  date: "2026-12-07",
  sections: [
    { heading: "本周进展", bullets: ["跑完 OLS", "图已出"] },
    { heading: "数字", table: { headers: ["组", "EC"], rows: [["CK", "0.4"]] } },
  ],
};

test("Markdown 正文含来源、小节、列表与表格", () => {
  const d = buildMailDraft({ card, intro: "老师好，" });
  assert.equal(d.subject, "第 4 章周报");
  assert.match(d.markdown, /老师好，/);
  assert.match(d.markdown, /数据来源：results\/tables\/ch4_flux\.csv/);
  assert.match(d.markdown, /## 本周进展/);
  assert.match(d.markdown, /- 跑完 OLS/);
  assert.match(d.markdown, /\| 组 \| EC \|/);
});

test("eml 头齐全，中文主题按 RFC 2047 编码", () => {
  const d = buildMailDraft({ card, to: "a@b.com", from: "me@c.com" });
  assert.match(d.eml, /^Date: /);
  assert.match(d.eml, /From: me@c\.com/);
  assert.match(d.eml, /To: a@b\.com/);
  assert.match(d.eml, /Subject: =\?UTF-8\?B\?/);
  assert.match(d.eml, /MIME-Version: 1\.0/);
});

test("正文是 base64，解码后与 Markdown 一致", () => {
  const d = buildMailDraft({ card });
  const b64 = d.eml.split("Content-Transfer-Encoding: base64\r\n\r\n")[1]!.split("\r\n--")[0]!;
  const decoded = Buffer.from(b64.replace(/\r?\n/g, ""), "base64").toString("utf8");
  assert.ok(decoded.includes("## 本周进展"));
  assert.ok(decoded.includes("跑完 OLS"));
});

test("没给收件人时留占位，不编造地址", () => {
  const d = buildMailDraft({ card });
  assert.match(d.eml, /To: （收件人）/);
});

test("文件名清洗非法字符", () => {
  assert.equal(mailFileName("a/b:c"), "a-b-c.eml");
  assert.equal(mailFileName("   "), "邮件草稿.eml");
});
