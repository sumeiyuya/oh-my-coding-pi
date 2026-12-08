import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArtifactItem, HandoffStats } from "@oh-my-coding-pi/shared";

import { MODE_LABELS } from "./skills-client";

/**
 * 接力对话框（M7-04）。
 *
 * 选目标模式、勾产物、写一句目标 → 生成接力包 → 交给 App 新建会话并把首条消息填进输入框。
 * **不自动发送**：接力包会连同产物路径出现在输入框里，人看一眼再发。
 *
 * 无障碍：Esc 关闭、打开时聚焦目标输入、对话框带 aria-modal 与标题。
 */

export default function HandoffDialog({
  open,
  fromMode,
  stats,
  sessionFile,
  onClose,
  onReady,
}: {
  open: boolean;
  fromMode: string;
  stats?: HandoffStats;
  sessionFile?: string | null;
  onClose: () => void;
  onReady: (input: { prompt: string; toMode: string; path: string }) => void;
}) {
  const [toMode, setToMode] = useState<string>(fromMode === "research" ? "developer" : "office");
  const [goal, setGoal] = useState("");
  const [note, setNote] = useState("");
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const goalRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    void (async () => {
      try {
        const res = (await window.api.listArtifacts()) as { artifacts?: ArtifactItem[] };
        const list = (res.artifacts ?? []).filter((a) => a.exists).slice(0, 40);
        setArtifacts(list);
        // 默认勾上前 8 个（最近的在前）
        setPicked(new Set(list.slice(0, 8).map((a) => a.path)));
      } catch {
        setArtifacts([]);
      }
    })();
    const timer = setTimeout(() => goalRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const targets = useMemo(() => Object.keys(MODE_LABELS).filter((m) => m !== fromMode), [fromMode]);

  const toggle = useCallback((path: string) => {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const submit = useCallback(async () => {
    if (!goal.trim()) {
      setError("先写一句目标：接力过去要做什么");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const chosen = artifacts
        .filter((a) => picked.has(a.path))
        .map((a) => ({ path: a.path, kind: a.kind, ...(a.repro ? { repro: a.repro } : {}) }));
      const res = (await window.api.createHandoff({
        goal: goal.trim(),
        fromMode,
        toMode,
        artifacts: chosen,
        sourceSession: sessionFile ?? null,
        stats: stats ?? {},
        note: note.trim(),
      })) as { ok: boolean; path?: string; prompt?: string; error?: string };
      if (!res.ok || !res.prompt || !res.path) {
        setError(res.error ?? "生成失败");
        return;
      }
      onReady({ prompt: res.prompt, toMode, path: res.path });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, [goal, artifacts, picked, fromMode, toMode, sessionFile, stats, note, onReady]);

  if (!open) return null;

  return (
    <div className="handoff-backdrop" onClick={onClose} role="presentation">
      <div
        className="handoff"
        role="dialog"
        aria-modal="true"
        aria-label="跨模式接力"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="handoff-head">
          <span className="handoff-title">接力到另一个模式</span>
          <span className="handoff-from">来自：{MODE_LABELS[fromMode] ?? fromMode}</span>
          <span className="sk-spacer" />
          <button type="button" className="sk-btn" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>

        <div className="handoff-body">
          <label className="handoff-field">
            目标模式
            <select value={toMode} onChange={(e) => setToMode(e.target.value)} className="sk-select">
              {targets.map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </select>
            <span className="sk-hint">新会话按目标模式的默认权限创建</span>
          </label>

          <label className="handoff-field">
            目标（一句话）
            <textarea
              ref={goalRef}
              value={goal}
              rows={2}
              maxLength={600}
              placeholder="例：把第四章的通量表封成可重跑脚本"
              onChange={(e) => setGoal(e.target.value)}
              spellCheck={false}
            />
          </label>

          <div className="handoff-field">
            <span>带过去的产物（{picked.size}/{artifacts.length}）</span>
            <div className="handoff-artifacts">
              {artifacts.length === 0 && <span className="sk-hint">这个工作区还没有可用的产物</span>}
              {artifacts.map((a) => (
                <label key={a.path} className={`handoff-artifact${picked.has(a.path) ? " on" : ""}`}>
                  <input type="checkbox" checked={picked.has(a.path)} onChange={() => toggle(a.path)} />
                  <span className="handoff-artifact-path" title={a.path}>
                    {a.path}
                  </span>
                  <span className="handoff-artifact-kind">{a.kind}</span>
                </label>
              ))}
            </div>
            <span className="sk-hint">只写路径，不复制文件；复现信息随包带过去</span>
          </div>

          <label className="handoff-field">
            备注（可选）
            <input
              className="sk-search"
              value={note}
              maxLength={200}
              placeholder="例如：这批数据换过版本，注意 n"
              onChange={(e) => setNote(e.target.value)}
              spellCheck={false}
            />
          </label>

          {error && <div className="dock-error">{error}</div>}
        </div>

        <footer className="handoff-foot">
          <span className="sk-hint">包会写进 .omcp/handoffs/，首条消息填进输入框，不会自动发送</span>
          <span className="sk-spacer" />
          <button type="button" className="sk-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="sk-btn primary" onClick={() => void submit()} disabled={busy}>
            {busy ? "生成中…" : "生成并新建会话"}
          </button>
        </footer>
      </div>
    </div>
  );
}
