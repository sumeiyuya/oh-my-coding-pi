import { useCallback, useEffect, useMemo, useState } from "react";
import type { SkillImportPreview, SkillInfo } from "@oh-my-coding-pi/shared";

import { MODE_LABELS, headModes, headValue, splitSkillText, validateDraft, visibleInMode } from "./skills-client";

/**
 * 技能中心面板（M5-06～M5-10）。
 *
 * 一个列表 + 一个编辑器：
 * - 列表按来源分组（本项目 / 用户级 / 内置），标出校验红点、当前模式是否可见、是否被同名覆盖；
 * - 编辑器只有三个结构化字段 + 正文；内置只读，要改就「另存为项目技能」；
 * - 导入先预览（校验 + 正文 + 文件数），确认后才写；导出是普通目录复制。
 *
 * 不做在线安装：技能正文是**指令**，来源不明的技能等于让陌生人在你的分析里塞步骤。
 */

const SOURCE_LABEL: Record<string, string> = { project: "本项目", user: "用户级", builtin: "内置" };

function timeOf(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

export default function SkillsPane({
  active,
  mode,
  onChanged,
}: {
  active: boolean;
  mode: string;
  /** 技能集变了：App 用它决定是否让 pi 重新读技能 */
  onChanged?: () => void;
}) {
  /** 项目级技能是否生效取决于「信任本项目」；面板自己取，避免 App 再传一份可能过期的值 */
  const [trustProject, setTrustProject] = useState(false);
  const [list, setList] = useState<SkillInfo[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [managed, setManaged] = useState(true);
  const [modeNames, setModeNames] = useState<string[]>([]);

  const [desc, setDesc] = useState("");
  const [body, setBody] = useState("");
  const [modes, setModes] = useState<string[]>([]);
  const [dirName, setDirName] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [newSlug, setNewSlug] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newMode, setNewMode] = useState<string>(mode);
  const [newTpl, setNewTpl] = useState("analysis");

  const [preview, setPreview] = useState<SkillImportPreview | null>(null);
  const [previewDir, setPreviewDir] = useState("");

  const flash = useCallback((text: string) => {
    setNote(text);
    setTimeout(() => setNote((cur) => (cur === text ? "" : cur)), 3000);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const skills = (await window.api.listSkills()) as SkillInfo[];
      setList(Array.isArray(skills) ? skills : []);
      const forMode = (await window.api.skillsForMode(mode)) as { names: string[] };
      setModeNames(forMode.names ?? []);
      const detail = (await window.api.getSettingsDetail()) as { trustProject?: boolean };
      setTrustProject(detail?.trustProject === true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  const selected = useMemo(() => list.find((s) => s.id === selectedId) ?? null, [list, selectedId]);

  /** 选中后把原文拆成「结构化字段 + 正文」。 */
  useEffect(() => {
    if (!selected) return;
    setDirName(selected.path.split("/").slice(-2)[0] ?? selected.name);
    setDesc(selected.description);
    setModes(selected.modes);
    void (async () => {
      const text = (await window.api.readSkill(selected.id)) ?? "";
      const { head, body: raw } = splitSkillText(text);
      if (!head && !raw) {
        setBody("");
        return;
      }
      setDesc(headValue(head, "description") || selected.description);
      setModes(headModes(head).length > 0 ? headModes(head) : selected.modes);
      setBody(raw);
    })();
  }, [selected?.id]);

  const draftErrors = useMemo(
    () => (selected ? validateDraft({ name: selected.name, description: desc, modes, body }, dirName) : { errors: [], warnings: [] }),
    [selected, desc, modes, body, dirName],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((s) => {
      if (filter !== "all" && s.source !== filter) return false;
      if (q && !s.name.includes(q) && !s.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [list, filter, query]);

  const counts = useMemo(() => {
    const out: Record<string, number> = { all: list.length, project: 0, user: 0, builtin: 0 };
    for (const s of list) out[s.source] = (out[s.source] ?? 0) + 1;
    return out;
  }, [list]);

  const toggle = useCallback(
    async (skill: SkillInfo) => {
      const ok = await window.api.setSkillEnabled(skill.id, !skill.enabled);
      if (!ok) {
        setError("启停失败：文件可能被占用或不见了");
        return;
      }
      flash(`${skill.name} ${skill.enabled ? "已停用" : "已启用"}`);
      await refresh();
      onChanged?.();
    },
    [flash, refresh, onChanged],
  );

  const save = useCallback(async () => {
    if (!selected) return;
    setSaving(true);
    setError("");
    try {
      const res = (await window.api.saveSkill({
        id: selected.id,
        name: selected.name,
        description: desc,
        modes,
        body,
        disableModelInvocation: false,
      })) as { ok: boolean; error?: string; warnings?: string[] };
      if (!res.ok) setError(res.error ?? "保存失败");
      else {
        flash(`已保存 ${selected.name}${res.warnings?.length ? `（${res.warnings.length} 条提示）` : ""}`);
        await refresh();
        onChanged?.();
      }
    } finally {
      setSaving(false);
    }
  }, [selected, desc, modes, body, flash, refresh, onChanged]);

  const saveAsProject = useCallback(async () => {
    if (!selected) return;
    const res = (await window.api.saveBuiltinAsProject(selected.id)) as { ok: boolean; name?: string; error?: string };
    if (!res.ok) {
      setError(res.error ?? "另存失败");
      return;
    }
    flash(`已另存为项目技能：${res.name}`);
    await refresh();
    onChanged?.();
  }, [selected, flash, refresh, onChanged]);

  const create = useCallback(async () => {
    const created = await window.api.createSkill(newSlug.trim(), newDesc.trim(), [newMode]);
    if (!created) {
      setError("新建失败：slug 只能是小写字母/数字/连字符，且不能重名");
      return;
    }
    flash(`已新建 ${created}（模板：${newTpl}，模式：${MODE_LABELS[newMode] ?? newMode}）`);
    setNewOpen(false);
    setNewSlug("");
    setNewDesc("");
    await refresh();
    onChanged?.();
  }, [newSlug, newDesc, newMode, newTpl, flash, refresh, onChanged]);

  const pickImport = useCallback(async () => {
    const picked = (await window.api.pickDirectory()) as { path: string | null };
    if (!picked.path) return;
    const res = (await window.api.previewSkillImport(picked.path)) as SkillImportPreview;
    setPreview(res);
    setPreviewDir(picked.path);
  }, []);

  const confirmImport = useCallback(async () => {
    const res = (await window.api.importSkill(previewDir)) as { ok: boolean; imported?: string[]; error?: string };
    if (!res.ok) {
      setError(res.error ?? "导入失败");
    } else {
      flash(`已导入：${(res.imported ?? []).join(", ")}`);
      setPreview(null);
      await refresh();
      onChanged?.();
    }
  }, [previewDir, flash, refresh, onChanged]);

  const exportOne = useCallback(async () => {
    if (!selected) return;
    const picked = (await window.api.pickDirectory()) as { path: string | null };
    if (!picked.path) return;
    const res = (await window.api.exportSkill(selected.id, picked.path)) as { ok: boolean; error?: string };
    if (res.ok) flash(`已导出到 ${picked.path}`);
    else setError(res.error ?? "导出失败");
  }, [selected, flash]);

  const setManagedFlag = useCallback(
    async (value: boolean) => {
      const res = (await window.api.setSkillsManaged(value)) as { ok: boolean; error?: string };
      if (!res.ok) {
        setError(res.error ?? "切换失败");
        return;
      }
      setManaged(value);
      flash(value ? "技能由技能中心按模式接管" : "交给 pi 自己发现（不做模式过滤）");
      onChanged?.();
    },
    [flash, onChanged],
  );

  if (!active) return <div className="sk" />;

  return (
    <div className="sk">
      <div className="sk-head">
        <span>技能中心</span>
        <span className="sk-count">{list.length}</span>
        <span className="sk-spacer" />
        <span className="sk-mode-loads" title={`当前模式「${MODE_LABELS[mode] ?? mode}」会加载的技能`}>
          本模式 {modeNames.length}
        </span>
        <button type="button" className="sk-btn" onClick={() => void refresh()} disabled={loading}>
          {loading ? "刷新中…" : "刷新"}
        </button>
      </div>

      <div className="sk-managed">
        <label className="sk-check">
          <input type="checkbox" checked={managed} onChange={(e) => void setManagedFlag(e.target.checked)} />
          按模式接管技能加载
        </label>
        <span className="sk-hint">关掉就交给 pi 自己发现（不做模式过滤）</span>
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
          <b>还没有技能</b>
          <p>内置技能随安装包提供；项目技能放 `.agents/skills/&lt;name&gt;/SKILL.md`。也可以点下方「新建」。</p>
        </div>
      )}

      <ul className="sk-list">
        {filtered.map((s) => {
          const visible = visibleInMode(s, mode, trustProject);
          return (
            <li key={s.id}>
              <button
                type="button"
                className={`sk-row${s.id === selectedId ? " active" : ""}${s.shadowed ? " shadowed" : ""}${
                  visible ? " visible" : ""
                }`}
                title={`${s.path}\n${s.description}`}
                onClick={() => setSelectedId(s.id === selectedId ? null : s.id)}
              >
                <span className={`sk-dot ${s.errors.length ? "err" : s.shadowed ? "warn" : visible ? "ok" : ""}`} />
                <span className="sk-name">{s.name}</span>
                <span className="sk-badge">{SOURCE_LABEL[s.source]}</span>
                <span className="sk-modes">
                  {s.modes.length === 0 ? "全模式" : s.modes.map((m) => MODE_LABELS[m] ?? m).join("/")}
                </span>
                <span className="sk-row-actions">
                  <span
                    role="switch"
                    aria-checked={s.enabled}
                    className={`sk-toggle${s.enabled ? " on" : ""}`}
                    title={s.enabled ? "已启用（点击停用）" : "已停用（点击启用）"}
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggle(s);
                    }}
                  >
                    <span className="sk-knob" />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {selected && (
        <div className="sk-editor">
          <div className="sk-editor-head">
            <span className="sk-name">{selected.name}</span>
            <span className="sk-badge">{SOURCE_LABEL[selected.source]}</span>
            {selected.readonly && <span className="sk-ro">只读</span>}
            <span className="sk-spacer" />
            <button type="button" className="sk-btn" onClick={() => void exportOne()}>
              导出
            </button>
            {selected.readonly ? (
              <button type="button" className="sk-btn primary" onClick={() => void saveAsProject()}>
                另存为项目技能
              </button>
            ) : (
              <button
                type="button"
                className="sk-btn primary"
                onClick={() => void save()}
                disabled={saving || draftErrors.errors.length > 0}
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
              value={desc}
              rows={2}
              readOnly={selected.readonly}
              onChange={(e) => setDesc(e.target.value)}
              className={draftErrors.errors.some((e) => e.includes("description")) ? "bad" : ""}
              spellCheck={false}
            />
          </label>

          <div className="sk-modes-edit">
            <span className="sk-label">生效模式</span>
            {(Object.keys(MODE_LABELS) as string[]).map((m) => (
              <label key={m} className="sk-check">
                <input
                  type="checkbox"
                  disabled={selected.readonly}
                  checked={modes.includes(m)}
                  onChange={(e) =>
                    setModes((cur) => (e.target.checked ? [...cur, m] : cur.filter((x) => x !== m)))
                  }
                />
                {MODE_LABELS[m]}
              </label>
            ))}
            {modes.length === 0 && <span className="sk-hint">不勾 = 全模式可见</span>}
          </div>

          <textarea
            className="sk-body"
            value={body}
            rows={10}
            readOnly={selected.readonly}
            onChange={(e) => setBody(e.target.value)}
            spellCheck={false}
          />

          {draftErrors.errors.length > 0 && (
            <div className="sk-issues">
              {draftErrors.errors.map((e, i) => (
                <div key={i} className="sk-issue err">
                  {e}
                </div>
              ))}
            </div>
          )}
          {draftErrors.warnings.length > 0 && (
            <div className="sk-issues">
              {draftErrors.warnings.map((w, i) => (
                <div key={i} className="sk-issue warn">
                  {w}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {preview && (
        <div className="sk-import">
          <div className="sk-editor-head">
            <span>导入预览</span>
            <span className="sk-spacer" />
            <button type="button" className="sk-btn" onClick={() => setPreview(null)}>
              取消
            </button>
            <button
              type="button"
              className="sk-btn primary"
              disabled={!preview.skills.some((s) => s.errors.length === 0)}
              onClick={() => void confirmImport()}
            >
              确认导入
            </button>
          </div>
          <div className="sk-path" title={previewDir}>
            {previewDir}
          </div>
          {preview.error && !preview.ok && <div className="sk-issue err">{preview.error}</div>}
          {preview.skills.map((s, i) => (
            <div key={i} className="sk-import-item">
              <span className="sk-name">{s.name}</span>
              <span className="sk-modes">{s.files} 文件 · {Math.round(s.bytes / 1024)} KB</span>
              {s.errors.map((e, j) => (
                <div key={j} className="sk-issue err">
                  {e}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {newOpen ? (
        <div className="sk-import">
          <div className="sk-editor-head">
            <span>新建技能</span>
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
            placeholder="slug：小写字母/数字/连字符，如 desc-stats"
            onChange={(e) => setNewSlug(e.target.value)}
            spellCheck={false}
          />
          <input
            className="sk-search"
            value={newDesc}
            placeholder="description：写清「什么时候该用」"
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
            <span className="sk-label">模板</span>
            <select value={newTpl} onChange={(e) => setNewTpl(e.target.value)} className="sk-select">
              <option value="analysis">分析流程</option>
              <option value="code">代码流程</option>
              <option value="office">办公流程</option>
              <option value="creative">创作流程</option>
            </select>
          </div>
        </div>
      ) : (
        <div className="sk-actions">
          <button type="button" className="sk-btn" onClick={() => setNewOpen(true)}>
            + 新建
          </button>
          <button type="button" className="sk-btn" onClick={() => void pickImport()}>
            导入…
          </button>
          <span className="sk-hint">
            更新于 {timeOf()} · 导入只接受含 SKILL.md 的目录，不联网
          </span>
        </div>
      )}
    </div>
  );
}
