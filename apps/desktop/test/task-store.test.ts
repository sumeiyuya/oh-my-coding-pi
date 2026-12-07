import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TASKS_MAX, loadTasks, normalizeTasks, saveTasks } from "../src/main/task-store.ts";

/** 任务存储（M3-05）：原子写、上限、损坏恢复。 */

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "omcp-tasks-"));
  mkdirSync(join(root, ".omcp"), { recursive: true });
  return root;
}

const task = (id: string, title = id) => ({ id, title, done: false });

test("保存后能读回，且留下 .bak", () => {
  const root = workspace();
  assert.deepEqual(saveTasks(root, [task("a")]), { ok: true });
  assert.equal(loadTasks(root).tasks.length, 1);
  saveTasks(root, [task("a"), task("b")]);
  assert.ok(existsSync(join(root, ".omcp", "tasks.json.bak")));
  assert.equal(loadTasks(root).tasks.length, 2);
});

test("上限 500 条，超出截断", () => {
  const root = workspace();
  const many = Array.from({ length: TASKS_MAX + 20 }, (_, i) => task(`t${i}`));
  saveTasks(root, many);
  assert.equal(loadTasks(root).tasks.length, TASKS_MAX);
});

test("坏条目被过滤，重复 id 只留第一条", () => {
  const list = normalizeTasks([
    { id: "a", title: "A" },
    { id: "", title: "空 id" },
    { id: "b" },
    { id: "a", title: "重复" },
    { id: "c", title: "C", done: "yes" },
  ]);
  assert.deepEqual(list.map((t) => t.id), ["a", "c"]);
  assert.equal(list[1]!.done, false, "非 true 一律当未完成");
});

test("主文件损坏：从 .bak 恢复，并标记 recovered", () => {
  const root = workspace();
  const file = join(root, ".omcp", "tasks.json");
  saveTasks(root, [task("keep")]);
  saveTasks(root, [task("keep"), task("new")]); // 第二次写会把第一次的内容存成 .bak
  writeFileSync(file, "{坏掉的 json", "utf8");

  const res = loadTasks(root);
  assert.equal(res.recovered, true);
  assert.deepEqual(res.tasks.map((t) => t.id), ["keep"]);
  assert.match(res.error ?? "", /已从备份恢复/);
});

test("主文件与备份都坏：返回空列表并说明", () => {
  const root = workspace();
  const file = join(root, ".omcp", "tasks.json");
  writeFileSync(file, "{坏", "utf8");
  writeFileSync(file + ".bak", "也坏", "utf8");
  const res = loadTasks(root);
  assert.equal(res.recovered, false);
  assert.deepEqual(res.tasks, []);
  assert.match(res.error ?? "", /没有可用备份/);
});

test("没有文件时是空列表，不是错误", () => {
  const root = workspace();
  const res = loadTasks(root);
  assert.deepEqual(res.tasks, []);
  assert.equal(res.recovered, false);
});

test("写入的是合法 JSON，且不带 .tmp 残留", () => {
  const root = workspace();
  saveTasks(root, [task("x")]);
  const raw = readFileSync(join(root, ".omcp", "tasks.json"), "utf8");
  assert.ok(JSON.parse(raw).tasks.length === 1);
  assert.equal(existsSync(join(root, ".omcp", "tasks.json.tmp")), false);
});
