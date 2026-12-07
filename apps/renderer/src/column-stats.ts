import type { ParsedTable } from "./delimited";

/**
 * 列统计（M1-01 的数据面板地基）。
 *
 * 只做“看见数据长什么样”，不做清洗、不做插补、不做类型转换：
 * - 缺失值按一组固定标记识别，其余都算有值；
 * - 类型推断是**整列**判定，混进一个非数值就判文本，并记下混进来几个；
 * - 描述统计只对能完整解析为有限数的值做；
 * - 所有结果都是纯数据，格式化留给 UI。
 *
 * 口径写在这里，是为了让面板脚注和测试引用同一份定义。
 */

/** 被视为缺失的原始标记（大小写不敏感，去首尾空白后比较）。 */
const MISSING_MARKS = new Set(["", "na", "n/a", "null", "nan"]);

export type ColumnKind = "numeric" | "date" | "text" | "empty";

export interface NumericStats {
  min: number;
  max: number;
  mean: number;
  /** 样本标准差（n-1）；n < 2 时为 0 */
  sd: number;
  median: number;
  /** 线性插值分位数（R 的 type 7） */
  q1: number;
  q3: number;
}

export interface ColumnStats {
  /** 从 0 开始的列序号 */
  index: number;
  /** 表头；没有表头或表头为空时回退为「第 N 列」 */
  name: string;
  kind: ColumnKind;
  /** 参与统计的数据行数（不含表头） */
  total: number;
  /** 非空单元格数 */
  filled: number;
  missing: number;
  /** missing / total；total 为 0 时是 0 */
  missingRate: number;
  /** 去重后的非空值个数 */
  unique: number;
  /** kind === "numeric" 时非空 */
  numeric: NumericStats | null;
  /** 频次最高的前 5 个非空值（text / date 列用；numeric 列为空数组） */
  top: Array<{ value: string; count: number }>;
  /** 非空、但无法按当前判定类型解析的单元格数（类型混合的证据） */
  offType: number;
  /**
   * 真的“混”在一起：既有本类型的值、也有别类型的值。
   * 纯文本列里 8 个值全都不是数字，那是文本，不算混合，不该在界面上报警。
   */
  mixed: boolean;
}

export interface TableStats {
  /** 实际参与统计的数据行数 */
  rows: number;
  /** 文件原始行数（parseDelimited 给的，含被截断的） */
  totalRows: number;
  /** 行或列被截断过 */
  truncated: boolean;
  columns: ColumnStats[];
}

export function isMissing(raw: string): boolean {
  return MISSING_MARKS.has(raw.trim().toLowerCase());
}

/** 严格数值解析：`Number("12abc")` 是 NaN，不会像 parseFloat 那样悄悄截断。 */
function asNumber(raw: string): number | null {
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : null;
}

const DATE_PATTERNS = [/^\d{4}-\d{1,2}-\d{1,2}/, /^\d{4}\/\d{1,2}\/\d{1,2}/, /^\d{4}-\d{2}-\d{2}T/];

function looksLikeDate(raw: string): boolean {
  return DATE_PATTERNS.some((re) => re.test(raw.trim()));
}

/** R type 7：pos = (n-1) * p，落在两点之间线性插值。 */
export function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  if (sorted.length === 1) return sorted[0]!;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo]!;
  if (lo === hi) return a;
  const b = sorted[hi]!;
  return a + (b - a) * (pos - lo);
}

function numericStats(values: number[]): NumericStats {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((s, v) => s + v, 0);
  const mean = sum / n;
  let variance = 0;
  if (n > 1) {
    const ss = sorted.reduce((s, v) => s + (v - mean) ** 2, 0);
    variance = ss / (n - 1);
  }
  return {
    min: sorted[0]!,
    max: sorted[n - 1]!,
    mean,
    sd: Math.sqrt(variance),
    median: quantile(sorted, 0.5),
    q1: quantile(sorted, 0.25),
    q3: quantile(sorted, 0.75),
  };
}

/** 取频次前 5，同频按首次出现顺序（稳定，便于截图对照）。 */
function topValues(values: string[]): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([value, count]) => ({ value, count }));
}

/** 数字太长会把面板撑破：大数走科学计数，其余最多 3 位小数。 */
export function fmtNumber(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1e5 || abs < 1e-3) return n.toExponential(2);
  return String(Number(n.toFixed(3)));
}

/** 表头清洗：空名回退「第 N 列」，重名追加 #2、#3。 */
function headerName(raw: string | undefined, index: number, seen: Map<string, number>): string {
  const base = (raw ?? "").trim() || `第 ${index + 1} 列`;
  const hit = seen.get(base) ?? 0;
  seen.set(base, hit + 1);
  return hit === 0 ? base : `${base}#${hit + 1}`;
}

/**
 * @param table      parseDelimited 的结果（rows 第一行是表头）
 * @param hasHeader  默认 true；false 时第一行也算数据，列名回退为「第 N 列」
 */
export function tableStats(table: ParsedTable, hasHeader = true): TableStats {
  const width = table.width;
  const body = hasHeader ? table.rows.slice(1) : table.rows;
  const headerRow = hasHeader ? (table.rows[0] ?? []) : [];
  const seen = new Map<string, number>();

  const columns: ColumnStats[] = [];
  for (let c = 0; c < width; c++) {
    const rawValues: string[] = [];
    for (const row of body) rawValues.push((row[c] ?? "").trim());

    const filledRaw = rawValues.filter((v) => !isMissing(v));
    const missing = rawValues.length - filledRaw.length;

    // 先试数值：全部非空值都能解析成有限数才算数值列
    const numbers: number[] = [];
    let numericOk = true;
    for (const v of filledRaw) {
      const n = asNumber(v);
      if (n === null) {
        numericOk = false;
        break;
      }
      numbers.push(n);
    }

    const dateOk = !numericOk && filledRaw.length > 0 && filledRaw.every(looksLikeDate);

    const kind: ColumnKind =
      filledRaw.length === 0 ? "empty" : numericOk ? "numeric" : dateOk ? "date" : "text";

    let offType = 0;
    if (kind === "numeric") {
      offType = 0;
    } else if (kind === "text") {
      offType = filledRaw.filter((v) => asNumber(v) === null).length;
    } else if (kind === "date") {
      offType = filledRaw.filter((v) => !looksLikeDate(v)).length;
    }

    columns.push({
      index: c,
      name: headerName(headerRow[c], c, seen),
      kind,
      total: body.length,
      filled: filledRaw.length,
      missing,
      missingRate: body.length === 0 ? 0 : missing / body.length,
      unique: new Set(filledRaw).size,
      numeric: kind === "numeric" ? numericStats(numbers) : null,
      top: kind === "numeric" ? [] : topValues(filledRaw),
      offType,
      // 有本类型的值、也有别类型的值，才叫混合
      mixed: kind !== "numeric" && kind !== "empty" && offType > 0 && offType < filledRaw.length,
    });
  }

  return {
    rows: body.length,
    totalRows: table.totalRows,
    truncated: table.truncatedRows || table.truncatedCols,
    columns,
  };
}
