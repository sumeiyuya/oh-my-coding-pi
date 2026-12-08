import { useCallback, useEffect, useMemo, useState } from "react";
import type { AgentInfo, SubagentRun } from "@oh-my-coding-pi/shared";

import { MODE_LABELS } from "./skills-client";

/**
 * 子代理中心（M6-07 / M6-08 / M6-10）。
 *
 * 上半部分是名册：三处来源、按模式、工具集与校验、启停、编辑。
 * 下半部分是运行记录：最近 100 次子任务的成功/失败、耗时、成本、被裁掉的工具。
 *
 * 名字只能「另存为」，原因与技能一致：文件名就是 `name`，改了名字目录就对不上。
 */

const SOURCE_LABEL: Record<string, string> = { project: "本项目", user: "用户级", builtin: "内置" };
const NAME_RE = /^[a-z0-9-]{1,64}$/;

function validate(name: string, description: string, prompt: string): string[] {
  const errors: string[] = [];
  if (!NAME_RE.test(name)) errors.push("name 只能是小写字母、数字与连字符");
  if (!description.trim()) errors.push("description 必填——模型靠它决定派不派");
  if (!prompt.trim()) errors.push("system prompt 不能为空");
  return errors;
}

function stamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

export default function AgentsPane({ active, mode }: { active: boolean; mode: string }) {
  const [list, setList] = useState<AgentInfo[]>([]);
  const [runs, setRuns] = useState<SubagentRun[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modeNames, setModeNames] = useState<string[]>([]);

  const [description, setDescription] = useState("");
  const [tools, setTools] = useState("");
  const [model, setModel] = useState("inherit");
  const [modes, setModes] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [saving, setSaving] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [newSlug, setNewSlug] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newMode, setNewMode] = useState(mode);

  const flash = useCallback((text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? "" : cur)), 3000);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [agents, history, forMode] = await Promise.all([
        window.api.listAgents() as Promise<AgentInfo[]>,
        window.api.subagentHistory() as Promise<SubagentRun[]>,
        window.api.agentsForMode(mode) as Promise<string[]>,
      ]);
      setList(Array.isArray(agents) ? agents : []);
      setRuns(Array.isArray(history) ? history : []);
      setModeNames(Array.isArray(forMode) ? forMode : []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  const selected = useMemo(() => list.find((a) => a.id === selectedId) ?? null, [list, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setDescription(selected.description);
    setTools(selected.tools.join(", "));
    setModel(selected.model || "inherit");
    setModes(selected.modes);
    void (async () => {
      const text = (await window.api.readAgent(selected.id)) as string | null;
      if (!text) return;
      const idx = text.indexOf("\n---", 3);
      setPrompt(idx >= 0 ? text.slice(idx + 4).replace(/^\s*\n/, "") : text);
    })();
  }, [selected?.id]);

  const errors = useMemo(
    () => (selected ? validate(selected.name, description, prompt) : []),
    [selected, description, prompt],
  );

  const counts = useMemo(() => {
    const out: Record<string, number> = { all: list.length, project: 0, user: 0, builtin: 0 };
    for (const a of list) out[a.source] = (out[a.source] ?? 0) + 1;
    return out;
  }, [list]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((a) => {
      if (filter !== "all" && a.source !== filter) return false;
      if (q && !a.name.includes(q) && !a.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [list, filter, query]);

  const toggle = useCallback(
    async (agent: AgentInfo) => {
      const ok = await window.api.setAgentEnabled(agent.id, !agent.enabled);
      if (!ok) {
        setError("启停失败：内置名册只读，或者文件被占用");
        return;
      }
      flash(`${agent.name} ${agent.enabled ? "已停用" : "已启用"}`);
      await refresh();
    },
    [flash, refresh],
  );

  const save = useCallback(async () => {
    if (!selected) return;
    setSaving(true);
    setError("");
    try {
      const res = (await window.api.saveAgent({
        id: selected.id,
        name: selected.name,
        description,
        tools: tools.split(/[,;\s]+/).map((t) => t.trim()).filter(Boolean),
        model,
        modes,
        systemPrompt: prompt,
      })) as { ok: boolean; error?: string; warnings?: string[] };
      if (!res.ok) setError(res.error ?? "保存失败");
      else {
        flash(`已保存 ${selected.name}${res.warnings?.length ? `（${res.warnings.length} 条提示）` : ""}`);
        await refresh();
      }
    } finally {
      setSaving(false);
    }
  }, [selected, description, tools, model, modes, prompt, flash, refresh]);

  const saveAsProject = useCallback(async () => {
    if (!selected) return;
    const res = (await window.api.saveBuiltinAgentAsProject(selected.id)) as {
      ok: boolean;
      name?: string;
      error?: string;
    };
    if (!res.ok) {
      setError(res.error ?? "另存失败");
      return;
    }
    flash(`已另存为项目子代理：${res.name}`);
    await refresh();
  }, [selected, flash, refresh]);

  const create = useCallback(async () => {
    const created = await window.api.createAgent(newSlug.trim(), newDesc.trim(), [newMode]);
    if (!created) {
      setError("新建失败：slug 只能是小写字母/数字/连字符，且不能重名");
      return;
    }
    flash(`已新建 ${created}`);
    setNewOpen(false);
    setNewSlug("");
    setNewDesc("");
    await refresh();
  }, [newSlug, newDesc, newMode, flash, refresh]);

  if (!active) return <div className="ag" />;

  return (
    <div className="ag">
      <div className="sk-head">
        <span>子代理</span>
        <span className="sk-count">{list.length}</span>
        <span className="sk-spacer" />
        <span className="sk-mode-loads" title={`当前模式「${MODE_LABELS[mode] ?? mode}」可派的子代理`}>
          本模式 {modeNames.length}
        </span>
        <button type="button" className="sk-btn" onClick={() => void refresh()} disabled={loading}>
          {loading ? "刷新中…" : "刷新"}
        </button>
      </div>

      <div className="sk-filters">
        {["all", "project", "user", "builtin"].map((key) => (
          <button
            key={key}
            type="button"
            className={`sk-chip${filter === key ? " active" : ""}`}
            onClick={() => setFilter(key)}
          >
            {key === "all" ? "全部" : SOURCE_LABEL[key]} {counts[key] ?? 0}
          </button>
        ))}
        <input
          className="sk-search"
          value={query}
          placeholder="筛选名称 / 描述"
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
      </div>

      {note && <div className="sk-note">{note}</div>}
      {error && <div className="dock-error">{error}</div>}

      {!loading && list.length === 0 && (
        <div className="dock-empty">
          <b>还没有子代理</b>
          <p>内置名册随包提供；项目名册放 `.omcp/agents/&lt;name&gt;.md`。也可以点下方「新建」。</p>
        </div>
      )}

      <ul className="sk-list">
        {filtered.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className={`sk-row${a.id === selectedId ? " active" : ""}${a.shadowed ? " shadowed" : ""}`}
              title={`${a.path}\n${a.description}`}
              onClick={() => setSelectedId(a.id === selectedId ? null : a.id)}
            >
              <span className={`sk-dot ${a.errors.length ? "err" : a.shadowed ? "warn" : a.enabled ? "ok" : ""}`} />
              <span className="sk-name">{a.name}</span>
              <span className="sk-badge">{SOURCE_LABEL[a.source]}</span>
              <span className="sk-modes">
                {a.modes.length === 0 ? "全模式" : a.modes.map((m) => MODE_LABELS[m] ?? m).join("/")}
              </span>
              <span className="ag-tools" title={a.tools.join(", ") || "只读集"}>
                {a.tools.length > 0 ? a.tools.length : "只读"}
              </span>
              <span
                role="switch"
                aria-checked={a.enabled}
                className={`sk-toggle${a.enabled ? " on" : ""}`}
                title={a.enabled ? "已启用" : "已停用"}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggle(a);
                }}
              >
                <span className="sk-knob" />
              </span>
            </button>
          </li>
        ))}
      </ul>

      {selected && (
        <div className="sk-editor">
          <div className="sk-editor-head">
            <span className="sk-name">{selected.name}</span>
            <span className="sk-badge">{SOURCE_LABEL[selected.source]}</span>
            {selected.readonly && <span className="sk-ro">只读</span>}
            <span className="sk-spacer" />
            <button type="button" className="sk-btn" onClick={() => setSelectedId(null)}>
              收起
            </button>
            {selected.readonly ? (
              <button type="button" className="sk-btn primary" onClick={() => void saveAsProject()}>
                另存为项目子代理
              </button>
            ) : (
              <button
                type="button"
                className="sk-btn primary"
                onClick={() => void save()}
                disabled={saving || errors.length > 0}
              >
                {saving ? "保存中…" : "保存"}
              </button>
            )}
          </div>

          <div className="sk-path" title={selected.path}>
            {selected.path}
          </div>

          {(selected.errors.length > 0 || selected.warnings?.length) && (
            <div className="sk-issues">
              {selected.errors.map((e, i) => (
                <div key={`e${i}`} className="sk-issue err">
                  {e}
                </div>
              ))}
              {(selected.warnings ?? []).map((w, i) => (
                <div key={`w${i}`} className="sk-issue warn">
                  {w}
                </div>
              ))}
            </div>
          )}

          <label className="sk-field">
            description
            <textarea
              value={description}
              rows={2}
              readOnly={selected.readonly}
              onChange={(e) => setDescription(e.target.value)}
              spellCheck={false}
            />
          </label>

          <div className="sk-modes-edit">
            <span className="sk-label">工具</span>
            <input
              className="sk-search ag-tools-input"
              value={tools}
              readOnly={selected.readonly}
              placeholder="read, grep, find（留空 = 只读集）"
              onChange={(e) => setTools(e.target.value)}
              spellCheck={false}
            />
            <span className="sk-label">模型</span>
            <input
              className="sk-search ag-model-input"
              value={model}
              readOnly={selected.readonly}
              placeholder="inherit"
              onChange={(e) => setModel(e.target.value)}
              spellCheck={false}
            />
          </div>

          <div className="sk-modes-edit">
            <span className="sk-label">模式</span>
            {(Object.keys(MODE_LABELS) as string[]).map((m) => (
              <label key={m} className="sk-check">
                <input
                  type="checkbox"
                  disabled={selected.readonly}
                  checked={modes.includes(m)}
                  onChange={(e) => setModes((cur) => (e.target.checked ? [...cur, m] : cur.filter((x) => x !== m)))}
                />
                {MODE_LABELS[m]}
              </label>
            ))}
            {modes.length === 0 && <span className="sk-hint">不勾 = 全模式</span>}
          </div>

          <textarea
            className="sk-body"
            value={prompt}
            rows={9}
            readOnly={selected.readonly}
            placeholder="system prompt：这个子代理的职责、工作方式、输出格式、禁区"
            onChange={(e) => setPrompt(e.target.value)}
            spellCheck={false}
          />

          {errors.length > 0 && (
            <div className="sk-issues">
              {errors.map((e, i) => (
                <div key={i} className="sk-issue err">
                  {e}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {newOpen ? (
        <div className="sk-import">
          <div className="sk-editor-head">
            <span>新建子代理</span>
            <span className="sk-spacer" />
            <button type="button" className="sk-btn" onClick={() => setNewOpen(false)}>
              取消
            </button>
            <button type="button" className="sk-btn primary" onClick={() => void create()}>
              创建
            </button>
          </div>
          <input
            className="sk-search"
            value={newSlug}
            placeholder="slug：小写字母/数字/连字符，如 lit-reader"
            onChange={(e) => setNewSlug(e.target.value)}
            spellCheck={false}
          />
          <input
            className="sk-search"
            value={newDesc}
            placeholder="description：写清什么时候该派它"
            onChange={(e) => setNewDesc(e.target.value)}
            spellCheck={false}
          />
          <div className="sk-modes-edit">
            <span className="sk-label">模式</span>
            <select value={newMode} onChange={(e) => setNewMode(e.target.value)} className="sk-select">
              {(Object.keys(MODE_LABELS) as string[]).map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <div className="sk-actions">
          <button type="button" className="sk-btn" onClick={() => setNewOpen(true)}>
            + 新建
          </button>
          <span className="sk-hint">工具不超父级：非「完全访问」档只给只读工具；子代理不能再派子代理</span>
        </div>
      )}

      <div className="ag-runs">
        <div className="ag-runs-head">
          <span>最近运行</span>
          <span className="sk-count">{runs.length}</span>
        </div>
        {runs.length === 0 ? (
          <div className="sk-hint">还没有运行记录。派一次子任务后，这里会显示耗时、轮数与被裁掉的工具。</div>
        ) : (
          <ul className="ag-run-list">
            {runs.slice(0, 20).map((r, i) => (
              <li key={`${r.at}-${i}`} className="ag-run">
                <span className={`sk-dot ${r.ok ? "ok" : "err"}`} />
                <span className="ag-run-agent">{r.agent}</span>
                <span className="ag-run-meta">{stamp(r.at)}</span>
                <span className="ag-run-meta">{(r.ms / 1000).toFixed(1)}s</span>
                <span className="ag-run-meta">{r.turns} 轮</span>
                <span className="ag-run-meta">${r.cost.toFixed(4)}</span>
                {r.dropped.length > 0 && (
                  <span className="ag-run-drop" title={r.dropped.join(", ")}>
                    裁 {r.dropped.length}
                  </span>
                )}
                {r.error && (
                  <span className="ag-run-error" title={r.error}>
                    {r.error.slice(0, 40)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
