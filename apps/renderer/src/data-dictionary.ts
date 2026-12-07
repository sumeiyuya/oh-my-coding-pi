import { fmtNumber, type TableStats } from "./column-stats.ts";

/**
 * 数据字典导出（M1-08）。
 *
 * 只把当前面板已经算好的统计写成 Markdown，不重新读文件、不重新推断类型——
 * 面板上看到什么，导出的就是什么，避免两处口径不一致。
 *
 * 单位列留空：单位没法从数据里推出来，宁可让使用者补，也不猜一个看起来合理的。
 */

const KIND_LABEL: Record<string, string> = {
  numeric: "数值",
  date: "日期",
  text: "文本",
  empty: "全空",
};

export interface DictionaryMeta {
  /** 数据源路径（工作区相对） */
  source: string;
  /** 导出时间，默认现在 */
  exportedAt?: Date;
}

/** 表格里的竖线与换行会破坏 Markdown 表格，必须转义。 */
function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function percent(rate: number): string {
  const pct = rate * 100;
  if (pct === 0) return "0%";
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

/** 每列的“摘要”一栏：数值列给范围与中心，其余给高频值。 */
function summaryOf(col: TableStats["columns"][number]): string {
  if (col.kind === "numeric" && col.numeric) {
    const n = col.numeric;
    return [
      `${fmtNumber(n.min)} ~ ${fmtNumber(n.max)}`,
      `中位数 ${fmtNumber(n.median)}`,
      `均值 ${fmtNumber(n.mean)}`,
      `sd ${fmtNumber(n.sd)}`,
    ].join("；");
  }
  if (col.kind === "empty") return "整列没有值";
  const top = col.top
    .slice(0, 3)
    .map((t) => `${cell(t.value)}×${t.count}`)
    .join("、");
  const mixed = col.mixed ? `；另有 ${col.offType} 个值不属此类` : "";
  return top ? `${top}${mixed}` : `无频次${mixed}`;
}

function timestamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 从路径取文件名，用于标题。 */
function baseName(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name || path;
}

export function buildDictionary(stats: TableStats, meta: DictionaryMeta): string {
  const at = meta.exportedAt ?? new Date();
  const lines: string[] = [];

  lines.push(`# 数据字典：${baseName(meta.source)}`);
  lines.push("");
  lines.push(`- 来源：\`${meta.source}\``);
  lines.push(`- 导出时间：${timestamp(at)}`);
  lines.push(`- 规模：${stats.rows} 行 × ${stats.columns.length} 列`);
  lines.push(
    `- 统计范围：前 ${stats.rows} 行、前 ${stats.columns.length} 列${stats.truncated ? "（文件更大，已截断）" : ""}`,
  );
  lines.push("");
  lines.push("| 列名 | 类型 | 单位 | 非空 | 缺失率 | 唯一值 | 摘要 |");
  lines.push("|---|---|---|---|---|---|---|");

  for (const col of stats.columns) {
    lines.push(
      [
        cell(col.name),
        KIND_LABEL[col.kind] ?? col.kind,
        "—",
        String(col.filled),
        percent(col.missingRate),
        String(col.unique),
        summaryOf(col),
      ].join(" | ").replace(/^/, "| ").concat(" |"),
    );
  }

  lines.push("");
  lines.push("> 缺失按空串 / `NA` / `N/A` / `null` / `NaN` 识别；类型为整列判定，混入其它类型时在摘要里标注。");
  lines.push("> 单位列留空，由使用者按实际测量补填。");
  lines.push("");
  return lines.join("\n");
}

/** 导出时用的默认文件名：`ch4.dict.md` */
export function dictionaryFileName(source: string): string {
  const name = baseName(source);
  const cut = name.lastIndexOf(".");
  const stem = cut > 0 ? name.slice(0, cut) : name;
  return `${stem || "data"}.dict.md`;
}
