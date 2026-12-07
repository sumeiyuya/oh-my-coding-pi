import { useCallback, useEffect, useState } from "react";
import type { TaskItem, TasksLoadResult } from "@oh-my-coding-pi/shared";

/**
 * 任务面板（M3-05）。
 *
 * 读写 `.omcp/tasks.json`；主进程负责原子写与损坏恢复，这里只管交互。
 * 不做拖拽排序、不做子任务——那是项目管理软件的活。
 */
export default function TasksPane({ active }: { active: boolean }) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [showDone, setShowDone] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = (await window.api.listTasks()) as TasksLoadResult;
      setTasks(Array.isArray(res.tasks) ? res.tasks : []);
      setNote(res.recovered ? "tasks.json 损坏，已从备份恢复" : (res.error ?? ""));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const persist = useCallback(
    async (next: TaskItem[]) => {
      setTasks(next);
      const res = (await window.api.saveTasks(next)) as { ok: boolean; error?: string };
      if (!res.ok) setError(res.error ?? "保存失败");
      else setError("");
    },
    [],
  );

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    const task: TaskItem = {
      id: `t${Date.now().toString(36)}`,
      title,
      done: false,
      createdAt: new Date().toISOString(),
    };
    setDraft("");
    await persist([...tasks, task]);
  };

  const toggle = async (id: string) => {
    await persist(tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  };

  const remove = async (id: string) => {
    await persist(tasks.filter((t) => t.id !== id));
  };

  const shown = showDone ? tasks : tasks.filter((t) => !t.done);
  const openCount = tasks.filter((t) => !t.done).length;

  return (
    <div className="tasks">
      <div className="tasks-head">
        <span>任务</span>
        <span className="tasks-count">
          {openCount} 未完成 / {tasks.length}
        </span>
        <span className="tasks-spacer" />
        <button
          type="button"
          className={`tasks-btn ${showDone ? "on" : ""}`}
          onClick={() => setShowDone((v) => !v)}
        >
          {showDone ? "隐藏已完成" : "显示已完成"}
        </button>
        <button type="button" className="tasks-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "读取中…" : "刷新"}
        </button>
      </div>

      <div className="tasks-add">
        <input
          className="tasks-input"
          value={draft}
          placeholder="加一条任务，回车保存"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void add();
            }
          }}
        />
        <button type="button" className="tasks-btn" onClick={() => void add()} disabled={!draft.trim()}>
          添加
        </button>
      </div>

      {note && <div className="dock-note">{note}</div>}
      {error && <div className="dock-error">{error}</div>}

      {shown.length === 0 ? (
        <div className="dock-empty">
          <b>{tasks.length === 0 ? "还没有任务" : "没有未完成的任务"}</b>
          <p>任务存在工作区的 .omcp/tasks.json，重启不会丢。</p>
        </div>
      ) : (
        <ul className="tasks-list">
          {shown.map((t) => (
            <li key={t.id} className={`tasks-item${t.done ? " done" : ""}`}>
              <input
                type="checkbox"
                className="tasks-check"
                checked={t.done}
                onChange={() => void toggle(t.id)}
                aria-label={`完成：${t.title}`}
              />
              <span className="tasks-title" title={t.title}>
                {t.title}
              </span>
              {t.due && <span className="tasks-due">{t.due}</span>}
              <button type="button" className="tasks-del" onClick={() => void remove(t.id)} title="删除">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
