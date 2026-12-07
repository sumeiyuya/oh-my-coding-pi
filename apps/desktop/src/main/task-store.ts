import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TaskItem } from "@oh-my-coding-pi/shared";

/**
 * 任务存储（M3-05）。
 *
 * 三条纪律：
 * 1. **原子写**：先写 `tasks.json.tmp`，再 rename 覆盖；不会留下半个文件；
 * 2. **写前留底**：每次写之前把旧文件复制成 `tasks.json.bak`；
 * 3. **损坏可恢复**：主文件解析失败就读 `.bak`，恢复后照常返回，并告诉调用方“恢复过”。
 *
 * 上限 500 条：够用，也能防止某个循环把文件写爆。
 */

export const TASKS_MAX = 500;

export interface TasksFile {
  version: 1;
  tasks: TaskItem[];
}

export interface TasksLoadResult {
  tasks: TaskItem[];
  /** 主文件坏了、用备份恢复过 */
  recovered: boolean;
  error?: string;
}

function tasksPath(root: string): string {
  return join(root, ".omcp", "tasks.json");
}

/** 单条校验：id 与 title 必须是非空字符串，done 归一到布尔。 */
export function normalizeTask(raw: unknown): TaskItem | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || !obj.id.trim()) return null;
  if (typeof obj.title !== "string" || !obj.title.trim()) return null;
  const task: TaskItem = {
    id: obj.id.trim().slice(0, 64),
    title: obj.title.trim().slice(0, 200),
    done: obj.done === true,
  };
  if (typeof obj.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(obj.due.trim())) {
    task.due = obj.due.trim();
  }
  if (typeof obj.note === "string" && obj.note.trim()) task.note = obj.note.trim().slice(0, 500);
  if (typeof obj.createdAt === "string" && obj.createdAt.trim()) {
    task.createdAt = obj.createdAt.trim();
  }
  return task;
}

/** 整个文件的校验：过滤坏条目、去重、截断到上限。 */
export function normalizeTasks(raw: unknown): TaskItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as TasksFile).tasks)
      ? (raw as TasksFile).tasks
      : [];
  const seen = new Set<string>();
  const out: TaskItem[] = [];
  for (const item of list) {
    const task = normalizeTask(item);
    if (!task || seen.has(task.id)) continue;
    seen.add(task.id);
    out.push(task);
    if (out.length >= TASKS_MAX) break;
  }
  return out;
}

function readFile(file: string): { tasks: TaskItem[] } | null {
  try {
    if (!existsSync(file)) return { tasks: [] };
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return { tasks: normalizeTasks(parsed) };
  } catch {
    return null;
  }
}

export function loadTasks(root: string): TasksLoadResult {
  const file = tasksPath(root);
  const main = readFile(file);
  if (main) return { tasks: main.tasks, recovered: false };

  const backup = readFile(file + ".bak");
  if (backup) {
    // 恢复：把备份写回主文件，下次读取就正常了
    try {
      writeFileSync(file, JSON.stringify({ version: 1, tasks: backup.tasks }, null, 2) + "\n", "utf8");
    } catch {
      // 写不回去也不影响这次返回
    }
    return { tasks: backup.tasks, recovered: true, error: "tasks.json 损坏，已从备份恢复" };
  }
  return { tasks: [], recovered: false, error: "tasks.json 损坏且没有可用备份" };
}

export function saveTasks(root: string, tasks: TaskItem[]): { ok: boolean; error?: string } {
  const file = tasksPath(root);
  try {
    mkdirSync(dirname(file), { recursive: true });
    const clean = normalizeTasks(tasks);
    if (existsSync(file)) {
      try {
        copyFileSync(file, file + ".bak");
      } catch {
        // 备份失败不阻塞主写
      }
    }
    const tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify({ version: 1, tasks: clean }, null, 2) + "\n", "utf8");
    renameSync(tmp, file);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
