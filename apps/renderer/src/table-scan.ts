import type { FileEntry } from "@oh-my-coding-pi/shared";

/**
 * 数据面板的数据源发现（M1-01）。
 *
 * 为什么不复用产物账本：账本只扫 `figures/` 与 `results/`（见 artifact-ledger），
 * 而科研数据最常放在 `data/raw`、`data/processed`。这里改用 `fs:list` 做有界广度优先：
 * - 从工作区根开始，最多下探 `maxDepth` 层；
 * - 最多列 `maxDirs` 个目录，防止大仓库把面板拖死；
 * - 只收 `.csv` / `.tsv`，其余忽略。
 *
 * 纯函数只负责“从一层目录里挑出该收的文件与该继续下探的目录”，
 * IPC 循环留在组件里，这样规则可以单测。
 */

export const TABLE_EXT = /\.(csv|tsv)$/i;

/** 目录深度：根 "" 是 0，"data" 是 1，"data/raw" 是 2。 */
export function depthOf(path: string): number {
  const clean = path.trim().replace(/^\/+|\/+$/g, "");
  return clean === "" ? 0 : clean.split("/").filter(Boolean).length;
}

export function isTableName(name: string): boolean {
  return TABLE_EXT.test(name);
}

export interface ScanStep {
  /** 这一层里找到的表文件 */
  files: FileEntry[];
  /** 还没到深度上限、值得继续列的目录 */
  dirs: string[];
}

/**
 * @param entries  一层目录的条目（`fs:list` 返回）
 * @param dirPath  这一层的相对路径
 * @param maxDepth 允许下探的最大深度（含）
 */
export function pickScanStep(entries: FileEntry[], dirPath: string, maxDepth: number): ScanStep {
  const here = depthOf(dirPath);
  const files: FileEntry[] = [];
  const dirs: string[] = [];
  for (const e of entries) {
    if (e.type === "dir") {
      // 符号链接目录不下探：fs:read 会拒绝越界，没必要先列一遍
      if (!e.symlink && here + 1 <= maxDepth) dirs.push(e.path);
    } else if (isTableName(e.name)) {
      files.push(e);
    }
  }
  return { files, dirs };
}

/** 修改时间倒序；没有 mtime 的排最后，再按路径稳定排序。 */
export function sortTables(entries: FileEntry[]): FileEntry[] {
  return [...entries].sort((a, b) => {
    const ta = a.mtime ? Date.parse(a.mtime) : Number.NaN;
    const tb = b.mtime ? Date.parse(b.mtime) : Number.NaN;
    const va = Number.isNaN(ta) ? -Infinity : ta;
    const vb = Number.isNaN(tb) ? -Infinity : tb;
    if (va !== vb) return vb - va;
    return a.path.localeCompare(b.path);
  });
}

/** 给 UI 用的展示名：同名文件靠目录区分，避免两个 `ch4.csv` 分不清。 */
export function displayName(entry: FileEntry): string {
  const dir = entry.path.includes("/") ? entry.path.slice(0, entry.path.lastIndexOf("/")) : "";
  return dir ? `${entry.name} · ${dir}` : entry.name;
}
