import { useCallback, useEffect, useState } from "react";
import type { SnapshotListResult, SnapshotSummary } from "@oh-my-coding-pi/shared";

/**
 * 快照面板（M4-10）。
 *
 * 只有两件事：**记一个快照**、**把它复制到一个新目录**。
 * 没有「回滚」按钮 —— 回滚会覆盖当前工作，那是另一个量级的风险，
 * 这里坚持「新目录」：错了就删那个目录，原工作区从头到尾没被碰过。
 */

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function stampLabel(ts: string): string {
  // 20261207-090503 → 2026-12-07 09:05:03
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(ts);
  if (!m) return ts;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`;
}

export default function SnapshotsPane({ active }: { active: boolean }) {
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [report, setReport] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = (await window.api.listSnapshots()) as SnapshotListResult;
      setSnapshots(res.snapshots);
      if (res.error) setError(res.error);
      setPicked((cur) => (cur && res.snapshots.some((s) => s.ts === cur) ? cur : (res.snapshots[0]?.ts ?? null)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const flash = useCallback((text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? "" : cur)), 3000);
  }, []);

  const create = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const res = (await window.api.createSnapshot(label.trim() || undefined)) as {
        ok: boolean;
        summary?: SnapshotSummary;
        error?: string;
      };
      if (!res.ok) {
        setError(res.error ?? "快照失败");
        return;
      }
      flash(
        `已记快照 ${res.summary?.ts}：${res.summary?.files ?? 0} 个文件 · ${formatSize(res.summary?.bytes ?? 0)}${
          res.summary?.unstored ? ` · ${res.summary.unstored} 个只记哈希` : ""
        }`,
      );
      setLabel("");
      await load();
    } finally {
      setBusy(false);
    }
  }, [label, flash, load]);

  const browse = useCallback(async () => {
    const res = (await window.api.pickDirectory()) as { path: string | null };
    if (res.path) setTarget(res.path);
  }, []);

  const restore = useCallback(async () => {
    if (!picked) return;
    const value = target.trim();
    if (!value) {
      setError("先填一个**不存在**的新目录");
      return;
    }
    setBusy(true);
    setError("");
    setReport("");
    try {
      const res = (await window.api.restoreSnapshot({ ts: picked, target: value })) as {
        ok: boolean;
        written: number;
        failures: { path: string; error: string }[];
        error?: string;
      };
      if (res.error) {
        setError(res.error);
        return;
      }
      const failed = res.failures.length;
      setReport(
        `写出 ${res.written} 个文件${failed > 0 ? `，${failed} 个失败：${res.failures.slice(0, 5).map((f) => `${f.path}（${f.error}）`).join("；")}` : ""}`,
      );
      await load();
    } finally {
      setBusy(false);
    }
  }, [picked, target, load]);

  if (!active) return <div className="snapshots" />;

  return (
    <div className="snapshots">
      <div className="snapshots-head">
        <span>快照</span>
        <span className="snapshots-count">{snapshots.length}</span>
        <span className="snapshots-spacer" />
        <button type="button" className="snapshots-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "读取中…" : "刷新"}
        </button>
      </div>

      <div className="snapshots-new">
        <input
          className="snapshots-input"
          value={label}
          maxLength={120}
          placeholder="备注（可选），如「投稿前」"
          onChange={(e) => setLabel(e.target.value)}
          spellCheck={false}
        />
        <button type="button" className="snapshots-btn primary" onClick={() => void create()} disabled={busy}>
          记快照
        </button>
      </div>

      {note && <div className="assets-note">{note}</div>}
      {error && <div className="dock-error">{error}</div>}

      {snapshots.length === 0 && !loading && (
        <div className="dock-empty">
          <b>还没有快照</b>
          <p>快照会把工作区文件清单、哈希与内容副本存到 .omcp/snapshots/，之后能原样复制到一个新目录核对。</p>
        </div>
      )}

      <ul className="snapshots-list">
        {snapshots.map((s) => (
          <li key={s.ts}>
            <button
              type="button"
              className={`snapshots-row${s.ts === picked ? " active" : ""}`}
              onClick={() => setPicked(s.ts)}
              title={s.ts}
            >
              <span className="snapshots-row-time">{stampLabel(s.ts)}</span>
              <span className="snapshots-row-label">{s.label ?? ""}</span>
              <span className="snapshots-delta">
                {s.added > 0 && <span className="add">+{s.added}</span>}
                {s.changed > 0 && <span className="chg">~{s.changed}</span>}
                {s.removed > 0 && <span className="del">−{s.removed}</span>}
              </span>
              <span className="snapshots-meta">
                {s.files} 文件 · {formatSize(s.bytes)}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {picked && (
        <div className="snapshots-restore">
          <div className="snapshots-restore-title">恢复到新目录</div>
          <div className="snapshots-restore-row">
            <input
              className="snapshots-input"
              value={target}
              placeholder="绝对路径，且必须不存在"
              onChange={(e) => setTarget(e.target.value)}
              spellCheck={false}
            />
            <button type="button" className="snapshots-btn" onClick={() => void browse()}>
              浏览…
            </button>
          </div>
          <div className="snapshots-restore-actions">
            <button type="button" className="snapshots-btn primary" onClick={() => void restore()} disabled={busy}>
              恢复 {picked}
            </button>
            <span className="snapshots-hint">原工作区不会被改动；目标已存在会直接拒绝。</span>
          </div>
          {report && <div className="snapshots-report">{report}</div>}
        </div>
      )}
    </div>
  );
}
