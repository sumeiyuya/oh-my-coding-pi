import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DRAFT_MAX_VARIANTS,
  adoptDraft,
  listDrafts,
  readDraft,
  saveDraft,
  slugify,
} from "../src/main/draft-store.ts";

/** 草稿存储（M4-03 / M4-05）：版本递增不覆盖、上限、meta 损坏恢复、采用留 .bak。 */

function workspace(): string {
  return mkdtempSync(join(tmpdir(), "omcp-drafts-"));
}

test("同一 slug 连存三次，三个版本都在，不互相覆盖", () => {
  const root = workspace();
  const a = saveDraft(root, { title: "引言", text: "第一版" });
  const b = saveDraft(root, { title: "引言", text: "第二版" });
  const c = saveDraft(root, { title: "引言", text: "第三版" });
  assert.deepEqual([a.version, b.version, c.version], [1, 2, 3]);
  assert.equal(slugify("引言"), "引言");
  assert.equal(readDraft(root, "引言", 1).text, "第一版");
  assert.equal(readDraft(root, "引言", 3).text, "第三版");
});

test("标题里的危险字符被折成 -，不会跳出目录", () => {
  const root = workspace();
  const res = saveDraft(root, { title: "../../etc/pa:ss", text: "x" });
  assert.ok(res.ok);
  assert.equal(res.slug, "etc-pa-ss");
  assert.ok(existsSync(join(root, ".omcp", "drafts", "etc-pa-ss", "v1.md")));
});

test("空内容拒绝", () => {
  const root = workspace();
  assert.equal(saveDraft(root, { title: "a", text: "   " }).ok, false);
});

test("变体上限 20 个，超出拒绝", () => {
  const root = workspace();
  for (let i = 0; i < DRAFT_MAX_VARIANTS; i += 1) {
    assert.ok(saveDraft(root, { slug: "s", text: `v${i}` }).ok);
  }
  const over = saveDraft(root, { slug: "s", text: "第 21 版" });
  assert.equal(over.ok, false);
  assert.match(String(over.error), /20/);
});

test("meta.json 损坏时从 .bak 恢复，仍能列出全部版本", () => {
  const root = workspace();
  saveDraft(root, { slug: "s", text: "一" });
  saveDraft(root, { slug: "s", text: "二" });
  const meta = join(root, ".omcp", "drafts", "s", "meta.json");
  assert.ok(existsSync(`${meta}.bak`));
  writeFileSync(meta, "{坏", "utf8");

  const res = listDrafts(root);
  // .bak 里只有 v1 的登记，但磁盘上 v2.md 还在 —— 恢复后再按文件补齐
  const draft = res.drafts.find((d) => d.slug === "s");
  assert.ok(draft);
  assert.deepEqual(draft.variants.map((v) => v.version), [1, 2]);
});

test("meta 全丢但 v*.md 还在时按文件重建", () => {
  const root = workspace();
  saveDraft(root, { slug: "s", text: "一" });
  saveDraft(root, { slug: "s", text: "二" });
  const dir = join(root, ".omcp", "drafts", "s");
  for (const n of readdirSync(dir)) {
    if (n.startsWith("meta.json")) writeFileSync(join(dir, n), "{}", "utf8");
  }
  const draft = listDrafts(root).drafts.find((d) => d.slug === "s");
  assert.ok(draft);
  assert.deepEqual(draft.variants.map((v) => v.version), [1, 2]);
});

test("采用：写到 results/drafts，旧文件转 .bak", () => {
  const root = workspace();
  saveDraft(root, { slug: "intro", text: "旧稿" });
  adoptDraft(root, { slug: "intro", version: 1 });
  const target = join(root, "results", "drafts", "intro.md");
  assert.equal(readFileSync(target, "utf8"), "旧稿");

  saveDraft(root, { slug: "intro", text: "新稿" });
  const res = adoptDraft(root, { slug: "intro", version: 2 });
  assert.ok(res.ok);
  assert.equal(readFileSync(target, "utf8"), "新稿");
  assert.equal(readFileSync(`${target}.bak`, "utf8"), "旧稿");
  assert.equal(res.path, "results/drafts/intro.md");
});

test("采用不存在的版本给 error 而不是抛", () => {
  const root = workspace();
  const res = adoptDraft(root, { slug: "nope", version: 9 });
  assert.equal(res.ok, false);
  assert.ok(res.error);
});

test("采用后 meta 标出 adopted", () => {
  const root = workspace();
  saveDraft(root, { slug: "s", text: "a" });
  saveDraft(root, { slug: "s", text: "b" });
  adoptDraft(root, { slug: "s", version: 2 });
  const draft = listDrafts(root).drafts.find((d) => d.slug === "s")!;
  assert.equal(draft.variants.find((v) => v.version === 2)?.adopted, true);
  assert.notEqual(draft.variants.find((v) => v.version === 1)?.adopted, true);
});

test("mkdir 目录被占成文件时不炸", () => {
  const root = workspace();
  mkdirSync(join(root, ".omcp"), { recursive: true });
  writeFileSync(join(root, ".omcp", "drafts"), "x", "utf8");
  const res = saveDraft(root, { slug: "s", text: "a" });
  assert.equal(res.ok, false);
  assert.ok(res.error);
});
