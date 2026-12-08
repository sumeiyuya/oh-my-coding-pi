import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createSnapshot,
  listSnapshots,
  restoreSnapshot,
  snapshotStamp,
} from "../src/main/snapshot-service.ts";

/** 工作区快照（M4-09/10）：清单、差异、排除表、恢复到新目录、绝不覆盖。 */

function workspace(): string {
  return mkdtempSync(join(tmpdir(), "omcp-snap-"));
}

function write(root: string, rel: string, text: string): void {
  const abs = join(root, rel);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, text, "utf8");
}

/** 让同一秒内的连续快照不撞名：把系统时钟推到下一秒的边界。 */
function tick(): void {
  const t = Date.now();
  while (Date.now() === t) {
    // 空转几毫秒即可
  }
}

test("快照记下文件与哈希，排除依赖目录", () => {
  const root = workspace();
  write(root, "figures/a.png", "AAA");
  write(root, "results/tables/t.csv", "x,y\n1,2\n");
  write(root, "node_modules/pkg/index.js", "nope");
  write(root, ".git/HEAD", "nope");
  write(root, ".omcp/snapshots/old/manifest.json", "{}");

  const res = createSnapshot(root, "第一次");
  assert.equal(res.ok, true);
  const paths = listSnapshots(root).snapshots;
  assert.equal(paths.length, 1);
  assert.equal(paths[0]!.files, 2);

  const manifest = JSON.parse(
    readFileSync(join(root, ".omcp", "snapshots", res.summary!.ts, "manifest.json"), "utf8"),
  );
  const listed = manifest.entries.map((e: { path: string }) => e.path).sort();
  assert.deepEqual(listed, ["figures/a.png", "results/tables/t.csv"]);
  assert.ok(manifest.entries.every((e: { stored: boolean }) => e.stored));
});

test("第二份快照给出 added / changed / removed", () => {
  tick();
  const root = workspace();
  write(root, "a.txt", "1");
  write(root, "b.txt", "2");
  const first = createSnapshot(root);
  assert.equal(first.ok, true);

  tick();
  tick();
  write(root, "a.txt", "1 改");
  write(root, "c.txt", "3");
  write(root, "b.txt", "2");
  const second = createSnapshot(root);
  assert.equal(second.ok, true);
  assert.equal(second.summary!.added, 1);
  assert.equal(second.summary!.changed, 1);
  assert.equal(second.summary!.removed, 0);
});

test("大文件只记哈希不拷内容", () => {
  tick();
  const root = workspace();
  const big = Buffer.alloc(9 * 1024 * 1024, 7);
  mkdirSync(join(root, "data/raw"), { recursive: true });
  writeFileSync(join(root, "data/raw/big.bin"), big);
  const res = createSnapshot(root);
  assert.equal(res.ok, true);
  assert.equal(res.summary!.unstored, 1);
  assert.equal(existsSync(join(root, ".omcp", "snapshots", res.summary!.ts, "files", "data/raw/big.bin")), false);
});

test("恢复到新目录：内容逐字节一致", () => {
  tick();
  const root = workspace();
  write(root, "figures/a.txt", "AAA");
  write(root, "notes/b.md", "# 标题\n正文");
  const res = createSnapshot(root);
  const target = join(mkdtempSync(join(tmpdir(), "omcp-restore-")), "out");

  const back = restoreSnapshot(root, res.summary!.ts, target);
  assert.equal(back.ok, true);
  assert.equal(back.written, 2);
  assert.equal(readFileSync(join(target, "figures/a.txt"), "utf8"), "AAA");
  assert.equal(readFileSync(join(target, "notes/b.md"), "utf8"), "# 标题\n正文");
});

test("恢复目标已存在一律拒绝，且不动原目录", () => {
  tick();
  const root = workspace();
  write(root, "a.txt", "1");
  const res = createSnapshot(root);
  const target = join(root, "sibling");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, "keep.txt"), "别删", "utf8");

  const back = restoreSnapshot(root, res.summary!.ts, target);
  assert.equal(back.ok, false);
  assert.match(String(back.error), /已存在/);
  assert.equal(readFileSync(join(target, "keep.txt"), "utf8"), "别删");
});

test("相对路径与不存在的快照都拒绝", () => {
  const root = workspace();
  write(root, "a.txt", "1");
  const res = createSnapshot(root);
  assert.equal(restoreSnapshot(root, res.summary!.ts, "relative/dir").ok, false);
  assert.equal(restoreSnapshot(root, "20200101-000000", join(tmpdir(), "nope")).ok, false);
});

test("快照不修改原工作区：文件 mtime 不变", async () => {
  tick();
  const root = workspace();
  write(root, "a.txt", "1");
  const before = readFileSync(join(root, "a.txt"), "utf8");
  const { statSync } = await import("node:fs");
  const mtime = statSync(join(root, "a.txt")).mtimeMs;
  createSnapshot(root);
  assert.equal(readFileSync(join(root, "a.txt"), "utf8"), before);
  assert.equal(statSync(join(root, "a.txt")).mtimeMs, mtime);
});

test("时间戳格式可排序", () => {
  const a = snapshotStamp(new Date(2026, 11, 7, 9, 5, 3));
  assert.equal(a, "20261207-090503");
  const b = snapshotStamp(new Date(2026, 11, 7, 10, 0, 0));
  assert.ok(b > a);
});

test("恢复不写到目标外：清单里的越界路径被拒", () => {
  tick();
  const root = workspace();
  write(root, "a.txt", "1");
  const res = createSnapshot(root);
  const ts = res.summary!.ts;
  const mf = join(root, ".omcp", "snapshots", ts, "manifest.json");
  const manifest = JSON.parse(readFileSync(mf, "utf8"));
  manifest.entries.push({ path: "../escape.txt", bytes: 1, hash: "0", stored: true });
  writeFileSync(mf, JSON.stringify(manifest), "utf8");

  const target = join(mkdtempSync(join(tmpdir(), "omcp-esc-")), "out");
  const back = restoreSnapshot(root, ts, target);
  assert.equal(back.failures.some((f) => f.error === "路径越界"), true);
  assert.equal(existsSync(join(target, "..", "escape.txt")), false);
  rmSync(join(target, ".."), { recursive: true, force: true });
});
