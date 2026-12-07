import { useCallback, useEffect, useState } from "react";
import type { FileEntry } from "@oh-my-coding-pi/shared";

import { formatEventTime, parseIcs, type IcsEvent } from "./ics";

/**
 * 日程面板（M3-06）。
 *
 * 只读：扫描工作区根与 results/ 下的 `.ics`，解析出事件按时间排。
 * 不写日历、不同步、不展开重复事件（带 RRULE 的只显示首次并标注）。
 */

const MAX_FILES = 5;
const MAX_EVENTS = 200;

interface LoadedEvent extends IcsEvent {
  file: string;
}

export default function SchedulePane({ active }: { active: boolean }) {
  const [events, setEvents] = useState<LoadedEvent[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotes([]);
    try {
      const files: FileEntry[] = [];
      for (const dir of ["", "results"]) {
        const res = await window.api.listFiles(dir).catch(() => null);
        if (!res || res.error) continue;
        for (const e of res.entries) {
          if (e.type === "file" && /\.ics$/i.test(e.name)) files.push(e);
        }
      }
      if (files.length === 0) {
        setEvents([]);
        return;
      }

      const collected: LoadedEvent[] = [];
      const messages: string[] = [];
      for (const f of files.slice(0, MAX_FILES)) {
        const res = await window.api.readFile(f.path);
        if (res.kind !== "text") {
          messages.push(`${f.name}：读不出来（${res.error ?? res.kind}）`);
          continue;
        }
        const parsed = parseIcs(res.text ?? "");
        if (parsed.error) {
          messages.push(`${f.name}：${parsed.error}`);
          continue;
        }
        for (const ev of parsed.events) collected.push({ ...ev, file: f.name });
      }
      collected.sort((a, b) => a.start.localeCompare(b.start));
      setEvents(collected.slice(0, MAX_EVENTS));
      setNotes(messages);
      if (collected.length > MAX_EVENTS) {
        setNotes((prev) => [...prev, `事件太多，只显示前 ${MAX_EVENTS} 条`]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  return (
    <div className="sched">
      <div className="sched-head">
        <span>日程</span>
        <span className="sched-count">{events.length}</span>
        <span className="sched-spacer" />
        <button type="button" className="sched-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "扫描中…" : "刷新"}
        </button>
      </div>

      {error && <div className="dock-error">{error}</div>}
      {notes.map((n) => (
        <div className="dock-note" key={n}>
          {n}
        </div>
      ))}

      {!loading && events.length === 0 && !error && (
        <div className="dock-empty">
          <b>没有日程</b>
          <p>把 .ics 文件放到工作区根或 results/ 下，这里会按时间列出来（只读，不同步）。</p>
        </div>
      )}

      {events.length > 0 && (
        <ul className="sched-list">
          {events.map((ev, i) => (
            <li className="sched-item" key={`${ev.uid ?? ev.summary}-${i}`}>
              <span className="sched-time">{formatEventTime(ev)}</span>
              <span className="sched-title" title={ev.summary}>
                {ev.summary}
                {ev.recurring && <span className="sched-tag">重复</span>}
              </span>
              {ev.location && <span className="sched-where" title={ev.location}>{ev.location}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
