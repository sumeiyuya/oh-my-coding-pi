import { useCallback, useEffect, useState } from "react";
import type { FileEntry, FileReadResult } from "@oh-my-coding-pi/shared";

import Markdown from "./Markdown";
import PdfView from "./PdfView";

/**
 * 文献面板（M1-06）。
 *
 * 只读列出工作区 `literature/` 下的文件；md 直接渲染，pdf 交给 PdfView 内嵌翻页。
 * DOI 从 md 正文里抽出来做成链接，走系统浏览器（主进程只放行 http/https）。
 */

const READABLE = /\.(pdf|md|markdown|txt)$/i;
const DOI = /\b(10\.\d{4,9}\/[^\s)"'<>\]]+)/g;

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

function doiList(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(DOI)) {
    // 去掉句末标点
    const doi = (m[1] ?? "").replace(/[.,;:]+$/, "");
    if (doi) found.add(doi);
  }
  return [...found].slice(0, 5);
}

export default function LiteraturePane({ active }: { active: boolean }) {
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<FileEntry | null>(null);
  const [file, setFile] = useState<FileReadResult | null>(null);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await window.api.listFiles("literature");
      if (res.error) {
        setError(res.error);
        setEntries([]);
        return;
      }
      const files = res.entries
        .filter((e) => e.type === "file" && READABLE.test(e.name))
        .sort((a, b) => String(b.mtime ?? "").localeCompare(String(a.mtime ?? "")));
      setEntries(files);
    } catch (err) {
      setError((err as Error).message);
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const open = useCallback(async (entry: FileEntry) => {
    setSelected(entry);
    setFile(null);
    setFileError("");
    setBusy(true);
    try {
      const res = await window.api.readFile(entry.path);
      if (res.kind === "too-large" || res.kind === "binary") {
        setFileError(res.error || "这个文件读不出来");
      } else {
        setFile(res);
      }
    } catch (err) {
      setFileError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  const openDoi = (doi: string) => {
    void window.api.openExternal(`https://doi.org/${doi}`);
  };

  if (selected) {
    const ext = extOf(selected.path);
    const dois = file?.kind === "text" ? doiList(file.text ?? "") : [];
    return (
      <div className="lit">
        <div className="lit-head">
          <button type="button" className="lit-back" onClick={() => setSelected(null)} title="返回列表">
            ← 列表
          </button>
          <span className="lit-name" title={selected.path}>
            {selected.name}
          </span>
          <span className="lit-meta">{formatSize(selected.size)}</span>
        </div>

        {dois.length > 0 && (
          <div className="lit-doi">
            {dois.map((doi) => (
              <button key={doi} type="button" className="lit-doi-link" onClick={() => openDoi(doi)}>
                {doi}
              </button>
            ))}
          </div>
        )}

        <div className="lit-body">
          {busy && <div className="dock-note">读取中…</div>}
          {fileError && <div className="dock-error">{fileError}</div>}
          {!busy && !fileError && file?.kind === "pdf" && file.dataBase64 && (
            <PdfView data={file.dataBase64} />
          )}
          {!busy && !fileError && file?.kind === "text" && (ext === "md" || ext === "markdown") && (
            <div className="lit-md">
              <Markdown text={file.text ?? ""} />
            </div>
          )}
          {!busy && !fileError && file?.kind === "text" && ext !== "md" && ext !== "markdown" && (
            <pre className="lit-text">{file.text ?? ""}</pre>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="lit">
      <div className="lit-list-head">
        <span>文献</span>
        <span className="lit-count">{entries.length}</span>
        <span className="lit-spacer" />
        <button type="button" className="lit-btn" onClick={() => void load()} disabled={loading}>
          {loading ? "扫描中…" : "刷新"}
        </button>
      </div>

      {error && <div className="dock-error">{error}</div>}

      {!loading && entries.length === 0 && !error && (
        <div className="dock-empty">
          <b>literature/ 里还没有文献</b>
          <p>把 PDF 或 Markdown 笔记放进工作区的 literature/ 目录，这里会按修改时间列出来。</p>
        </div>
      )}

      {entries.length > 0 && (
        <ul className="lit-list">
          {entries.map((e) => (
            <li key={e.path}>
              <button type="button" className="lit-row" title={e.path} onClick={() => void open(e)}>
                <span className="lit-row-name">{e.name}</span>
                <span className="lit-kind">{extOf(e.path).toUpperCase()}</span>
                <span className="lit-meta">{formatSize(e.size)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
