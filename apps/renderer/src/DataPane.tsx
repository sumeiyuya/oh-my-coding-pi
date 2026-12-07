import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileEntry } from "@oh-my-coding-pi/shared";

import { parseDelimited, type ParsedTable } from "./delimited";
import { fmtNumber, tableStats, type TableStats } from "./column-stats";
import { displayName, pickScanStep, sortTables } from "./table-scan";
import { buildDictionary, dictionaryFileName } from "./data-dictionary";

/**
 * 数据面板（M1-01）。
 *
 * 只做三件事：选一个 CSV/TSV、看列统计、看原始表格。
 * 不做清洗、不做排序筛选、不做导出——那些进 backlog。
 *
 * 数据源不用产物账本（它只扫 figures/ 与 results/），而是从工作区根做有界广度优先，
 * 覆盖 `data/raw`、`data/processed` 这类科研数据目录。规则见 `table-scan.ts`。
 */

const MAX_ROWS = 200;
const MAX_COLS = 30;
const SHOW_ROWS = 60;
const MAX_SOURCES = 12;
const MAX_DEPTH = 3;
const MAX_DIRS = 80;

function extOf(path: string): string {
  const name = path.split("/").pop() ?? path;
  const cut = name.lastIndexOf(".");
  return cut > 0 ? name.slice(cut + 1).toLowerCase() : "";
}

function fmtPercent(rate: number): string {
  const pct = rate * 100;
  if (pct === 0) return "0";
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

const KIND_LABEL: Record<string, string> = {
  numeric: "数值",
  date: "日期",
  text: "文本",
  empty: "全空",
};

/** 有界广度优先：最多列 MAX_DIRS 个目录，最多下探 MAX_DEPTH 层。 */
async function scanTables(): Promise<{ files: FileEntry[]; error: string }> {
  const queue: string[] = [""];
  const seen = new Set<string>();
  const files: FileEntry[] = [];
  let error = "";
  let listed = 0;

  while (queue.length > 0 && listed < MAX_DIRS) {
    const dir = queue.shift()!;
    if (seen.has(dir)) continue;
    seen.add(dir);
    listed++;

    let res;
    try {
      res = await window.api.listFiles(dir);
    } catch (err) {
      error = (err as Error).message;
      continue;
    }
    if (res.error) {
      error = res.error;
      continue;
    }
    const step = pickScanStep(res.entries, dir, MAX_DEPTH);
    files.push(...step.files);
    queue.push(...step.dirs);
  }

  return { files: sortTables(files), error };
}

export default function DataPane({ active }: { active: boolean }) {
  const [sources, setSources] = useState<FileEntry[]>([]);
  const [scanError, setScanError] = useState("");
  const [selected, setSelected] = useState<string>("");
  const [table, setTable] = useState<ParsedTable | null>(null);
  const [view, setView] = useState<"stats" | "table">("stats");
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const loadSources = useCallback(async () => {
    const { files, error: scanErr } = await scanTables();
    const shown = files.slice(0, MAX_SOURCES);
    setSources(shown);
    setScanError(scanErr);
    setSelected((cur) => (cur && shown.some((f) => f.path === cur) ? cur : (shown[0]?.path ?? "")));
  }, []);

  // 只在面板真的可见时扫盘，避免每切一次页签都走一遍工作区
  useEffect(() => {
    if (active) void loadSources();
  }, [active, loadSources]);

  const open = useCallback(async (path: string) => {
    setLoading(true);
    setError("");
    setTable(null);
    try {
      const res = await window.api.readFile(path);
      if (res.kind === "too-large" || res.kind === "binary") {
        setError(res.error || "无法读取这个文件");
        return;
      }
      const sep = extOf(path) === "tsv" ? "\t" : ",";
      const parsed = parseDelimited(res.text ?? "", sep, { maxRows: MAX_ROWS, maxCols: MAX_COLS });
      if (parsed.rows.length === 0) {
        setError("文件是空的");
        return;
      }
      setTable(parsed);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selected) void open(selected);
  }, [selected, open]);

  const stats: TableStats | null = useMemo(() => (table ? tableStats(table) : null), [table]);

  // M1-08：导出当前列的统计为数据字典；路径由系统保存对话框决定
  const exportDictionary = useCallback(async () => {
    if (!stats || !selected) return;
    const res = await window.api.saveTextFile({
      defaultName: dictionaryFileName(selected),
      content: buildDictionary(stats, { source: selected }),
      extensions: ["md"],
    });
    if (res.path) setSaved(`已保存：${res.path}`);
    else if (res.error) setSaved(`保存失败：${res.error}`);
    else setSaved("");
  }, [stats, selected]);

  if (!sources.length) {
    return (
      <div className="data-pane">
        <div className="dock-empty">
          <b>还没有可分析的表</b>
          <p>工作区里出现 .csv / .tsv 后，这里会按修改时间列出来。</p>
        </div>
        {scanError && <div className="dock-note">扫描失败：{scanError}</div>}
      </div>
    );
  }

  return (
    <div className="data-pane">
      <div className="data-sources" role="group" aria-label="选择数据文件">
        {sources.map((s) => (
          <button
            key={s.path}
            type="button"
            className={`data-source${s.path === selected ? " on" : ""}`}
            title={s.path}
            onClick={() => setSelected(s.path)}
          >
            {displayName(s)}
          </button>
        ))}
      </div>

      {loading && <div className="dock-note">读取中…</div>}
      {error && <div className="dock-error">{error}</div>}

      {stats && table && (
        <>
          <div className="data-bar">
            <span className="data-meta">
              {stats.rows} 行 × {table.width} 列
              {stats.truncated && ` · 只取前 ${stats.rows} 行`}
            </span>
            <button
              type="button"
              className="data-export"
              onClick={() => void exportDictionary()}
              title="把列统计导出为 Markdown 数据字典"
            >
              导出字典
            </button>
            <span className="data-view" role="group" aria-label="查看方式">
              <button
                type="button"
                className={view === "stats" ? "on" : ""}
                aria-pressed={view === "stats"}
                onClick={() => setView("stats")}
              >
                统计
              </button>
              <button
                type="button"
                className={view === "table" ? "on" : ""}
                aria-pressed={view === "table"}
                onClick={() => setView("table")}
              >
                表格
              </button>
            </span>
          </div>

          {saved && <div className="dock-note">{saved}</div>}

          {view === "stats" ? (
          <div className="data-cols">
            {stats.columns.map((c) => (
              <div key={c.index} className="data-col" title={c.name}>
                <div className="data-col-head">
                  <span className="data-col-name">{c.name}</span>
                  <span className={`data-kind ${c.kind}`}>{KIND_LABEL[c.kind] ?? c.kind}</span>
                </div>
                <div className="data-col-sub">
                  {c.filled} 值
                  {c.missing > 0 && ` · ${fmtPercent(c.missingRate)} 缺失`}
                  {c.kind !== "empty" && ` · ${c.unique} 种`}
                </div>
                {c.numeric ? (
                  <>
                    <div className="data-row">
                      <span>min</span>
                      <b>{fmtNumber(c.numeric.min)}</b>
                      <span>med</span>
                      <b>{fmtNumber(c.numeric.median)}</b>
                      <span>max</span>
                      <b>{fmtNumber(c.numeric.max)}</b>
                    </div>
                    <div className="data-row">
                      <span>mean</span>
                      <b>{fmtNumber(c.numeric.mean)}</b>
                      <span>sd</span>
                      <b>{fmtNumber(c.numeric.sd)}</b>
                    </div>
                  </>
                ) : (
                  c.top.length > 0 && (
                    <div className="data-top">
                      {c.top.slice(0, 3).map((t) => (
                        <span key={t.value} className="data-top-item" title={t.value}>
                          {t.value} <i>×{t.count}</i>
                        </span>
                      ))}
                    </div>
                  )
                )}
                {c.mixed && <div className="data-col-warn">{c.offType} 个值不属此类</div>}
              </div>
            ))}
          </div>
          ) : (
          <>
          <div className="data-table-wrap">
            <table className="data-table">
              <tbody>
                {table.rows.slice(0, SHOW_ROWS).map((row, i) => (
                  <tr key={i} className={i === 0 ? "head" : ""}>
                    {Array.from({ length: table.width }, (_, j) => (
                      <td key={j}>{row[j] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {table.rows.length > SHOW_ROWS && (
            <div className="dock-note">
              表里只画前 {SHOW_ROWS} 行（统计用了前 {table.rows.length} 行）
            </div>
          )}
          </>
          )}
        </>
      )}
    </div>
  );
}
