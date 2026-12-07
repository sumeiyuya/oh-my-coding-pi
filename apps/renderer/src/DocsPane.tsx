import { useCallback, useEffect, useState } from "react";
import type { FileEntry, FileReadResult } from "@oh-my-coding-pi/shared";

import Markdown from "./Markdown";
import { copyText } from "./clipboard";

/**
 * 文档面板（M3-04）。
 *
 * 列工作区 `results/reports/` 下最近的文档（md / docx / pdf），点开能预览 Markdown。
 * docx 与 pdf 不在应用内渲染：前者需要解析库，后者留给系统的阅读器——
 * 这里只给路径与大小，不假装能看。
 */

const DOC_EXT = /\.(md|markdown|docx|pdf|txt)$/i;
const MAX_DOCS = 10;

function extOf(path: string): string {
  const name = path.split("/").pop() ?? path;
  const cut = name.lastIndexOf(".");
  return cut > 0 ? name.slice(cut + 1).toLowerCase() : "";
}

function formatSize(bytes: number | null | undefined): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function timeOf(entry: FileEntry): string {
  if (!entry.mtime) return "";
  const d = new Date(entry.mtime);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default function DocsPane({ active }: { active: boolean }) {
  const [docs, setDocs] = useState<FileEntry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<FileEntry | null>(null);
  const [file, setFile] = useState<FileReadResult | null>(null);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);
  /** M3-09：.omcp/templates/ 下的模板，点了复制内容 */
  const [templates, setTemplates] = useState<FileEntry[]>([]);
  const [tplNote, setTplNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await window.api.listFiles("results/reports");
      if (res.error) {
        setError(res.error);
        setDocs([]);
        return;
      }
      const list = res.entries
        .filter((e) => e.type === "file" && DOC_EXT.test(e.name))
        .sort((a, b) => String(b.mtime ?? "").localeCompare(String(a.mtime ?? "")))
        .slice(0, MAX_DOCS);
      setDocs(list);
    } catch (err) {
      setError((err as Error).message);
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    const res = await window.api.listFiles(".omcp/templates").catch(() => null);
    if (!res || res.error) {
      setTemplates([]);
      return;
    }
    setTemplates(res.entries.filter((e) => e.type === "file" && /\.(md|markdown|txt)$/i.test(e.name)));
  }, []);

  const useTemplate = useCallback(async (entry: FileEntry) => {
    const res = await window.api.readFile(entry.path);
    if (res.kind !== "text") {
      setTplNote(`读不出模板：${res.error ?? res.kind}`);
      return;
    }
    await copyText(res.text ?? "");
    setTplNote(`已复制模板：${entry.name}`);
    setTimeout(() => setTplNote(""), 2500);
  }, []);

  useEffect(() => {
    if (active) {
      void load();
      void loadTemplates();
    }
  }, [active, load, loadTemplates]);

  const open = useCallback(async (entry: FileEntry) => {
    setSelected(entry);
    setFile(null);
    setFileError("");
    const ext = extOf(entry.path);
    if (ext !== "md" && ext !== "markdown" && ext !== "txt") {
      setFileError("这个格式不在应用内预览；用系统程序打开它。");
      return;
    }
    setBusy(true);
    try {
      const res = await window.api.readFile(entry.path);
      if (res.kind !== "text") setFileError(res.error || "读不出这个文件");
      else setFile(res);
    } catch (err) {
      setFileError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  if (selected) {
    return (
      <div className="docs">
        <div className="docs-head">
          <button type="button" className="docs-back" onClick={() => setSelected(null)} title="返回文档列表">
            ← 列表
          </button>
          <span className="docs-name" title={selected.path}>
            {selected.name}
          </span>
          <span className="docs-meta">{formatSize(selected.size)}</span>
        </div>
        <div className="docs-body">
          {busy && <div className="dock-note">读取中…</div>}
          {fileError && <div className="dock-note">{fileError}</div>}
          {!busy && !fileError && file?.kind === "text" && (
            <div className="docs-md">
              <Markdown text={file.text ?? ""} />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="docs">
      <div className="docs-head">
        <span>最近文档</span>
        <span className="docs-count">{docs.length}</span>
        <span className="docs-spacer" />
        <button type="button" className="docs-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "扫描中…" : "刷新"}
        </button>
      </div>

      {error && <div className="dock-error">{error}</div>}

      {templates.length > 0 && (
        <div className="docs-tpl">
          <span className="docs-tpl-label">模板</span>
          {templates.map((t) => (
            <button
              key={t.path}
              type="button"
              className="docs-tpl-btn"
              title={`复制模板内容：${t.path}`}
              onClick={() => void useTemplate(t)}
            >
              {t.name.replace(/\.(md|markdown|txt)$/i, "")}
            </button>
          ))}
          {tplNote && <span className="docs-tpl-note">{tplNote}</span>}
        </div>
      )}

      {!loading && docs.length === 0 && !error && (
        <div className="dock-empty">
          <b>还没有文档</b>
          <p>把文档卡导出到 results/reports/ 之后，这里会按时间列出最近 10 个。</p>
        </div>
      )}

      {docs.length > 0 && (
        <ul className="docs-list">
          {docs.map((d) => (
            <li key={d.path}>
              <button type="button" className="docs-row" title={d.path} onClick={() => void open(d)}>
                <span className="docs-kind">{extOf(d.path).toUpperCase()}</span>
                <span className="docs-row-name">{d.name}</span>
                <span className="docs-meta">{timeOf(d)}</span>
                <span className="docs-meta">{formatSize(d.size)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
