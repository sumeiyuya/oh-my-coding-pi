/**
 * 草稿变体的并列对比（M4-04）。
 *
 * 不用 `git diff`：两份草稿不在同一个版本库里，也不是文件形态的统一 diff。
 * 这里做最朴素的 LCS 行对齐，产出「左删右增」的并排行——
 * 对“第 2 版把第三段改了一句话”这种问题，看得比统一 diff 更直接。
 */

export type Side = "same" | "add" | "del";

export interface SideRow {
  /** 左侧（旧版）行号与内容；没有就是空行占位 */
  left?: { no: number; text: string; kind: Side };
  right?: { no: number; text: string; kind: Side };
}

/** 行切分：保留空行（草稿的空行有排版意义），尾部换行不额外造一行。 */
export function splitLines(text: string): string[] {
  const normalized = String(text ?? "").replace(/\r\n?/g, "\n");
  if (normalized === "") return [];
  const lines = normalized.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * LCS 表。行数超过 1200 时退化成「整段替换」，避免 O(n²) 吃满内存 ——
 * 草稿变体通常几十行，退化只在有人塞进整本书时发生。
 */
function lcsTable(a: string[], b: string[]): number[][] {
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  return table;
}

/**
 * 并列对齐。相同行左右并排；左边多的行右侧留空（删除），右边多的行左侧留空（新增）。
 */
export function alignSideBySide(oldText: string, newText: string): SideRow[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  if (a.length > 1200 || b.length > 1200) {
    const rows: SideRow[] = [];
    a.forEach((text, i) => rows.push({ left: { no: i + 1, text, kind: "del" } }));
    b.forEach((text, i) => rows.push({ right: { no: i + 1, text, kind: "add" } }));
    return rows;
  }

  const table = lcsTable(a, b);
  const rows: SideRow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      rows.push({
        left: { no: i + 1, text: a[i]!, kind: "same" },
        right: { no: j + 1, text: b[j]!, kind: "same" },
      });
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      rows.push({ left: { no: i + 1, text: a[i]!, kind: "del" } });
      i += 1;
    } else {
      rows.push({ right: { no: j + 1, text: b[j]!, kind: "add" } });
      j += 1;
    }
  }
  while (i < a.length) {
    rows.push({ left: { no: i + 1, text: a[i]!, kind: "del" } });
    i += 1;
  }
  while (j < b.length) {
    rows.push({ right: { no: j + 1, text: b[j]!, kind: "add" } });
    j += 1;
  }
  return rows;
}

export function countRows(rows: SideRow[]): { same: number; added: number; removed: number } {
  let same = 0;
  let added = 0;
  let removed = 0;
  for (const row of rows) {
    if (row.left?.kind === "same" && row.right?.kind === "same") same += 1;
    if (row.right?.kind === "add") added += 1;
    if (row.left?.kind === "del") removed += 1;
  }
  return { same, added, removed };
}
