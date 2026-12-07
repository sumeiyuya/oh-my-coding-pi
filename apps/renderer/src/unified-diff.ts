/**
 * unified diff 解析（M2-03）。
 *
 * 只做“把 git 的文本 diff 拆成可渲染的结构”，不做语法高亮、不做折叠。
 * 口径：
 * - 行号按 hunk 头 `@@ -a,b +c,d @@` 推算，`-` 只推进旧行号，`+` 只推进新行号；
 * - `\ No newline at end of file` 记成 note，不占行号；
 * - 二进制文件（`Binary files ... differ` 或 `GIT binary patch`）只标 binary，不尝试解析；
 * - 解析不了的头部信息（index、rename、similarity）直接跳过，不编造。
 */

export type DiffLineKind = "add" | "del" | "ctx" | "note";

export interface DiffLine {
  kind: DiffLineKind;
  /** 去掉行首 +/-/空格 之后的内容 */
  text: string;
  /** 旧文件行号；新增行为 null */
  oldLine: number | null;
  /** 新文件行号；删除行为 null */
  newLine: number | null;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  binary: boolean;
  hunks: DiffHunk[];
  added: number;
  removed: number;
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/** `a/path` / `b/path` / `/dev/null` → 去掉前缀的路径；新增/删除返回空串。 */
function stripPrefix(raw: string): string {
  const path = raw.trim().split("\t")[0] ?? "";
  if (!path || path === "/dev/null") return "";
  if (path.startsWith("a/") || path.startsWith("b/")) return path.slice(2);
  return path;
}

/** 从 `diff --git a/x b/y` 里兜底取路径（---/+++ 缺失时用）。 */
function pathsFromGitHeader(line: string): { oldPath: string; newPath: string } {
  const rest = line.slice("diff --git ".length);
  const idx = rest.indexOf(" b/");
  if (idx < 0) return { oldPath: "", newPath: "" };
  return { oldPath: stripPrefix(rest.slice(0, idx)), newPath: stripPrefix(rest.slice(idx + 1)) };
}

export function parseUnifiedDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;

  const flushHunk = () => {
    if (current && hunk) current.hunks.push(hunk);
    hunk = null;
  };
  const flushFile = () => {
    flushHunk();
    if (current) files.push(current);
    current = null;
  };

  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      flushFile();
      const { oldPath, newPath } = pathsFromGitHeader(line);
      current = { oldPath, newPath, binary: false, hunks: [], added: 0, removed: 0 };
      continue;
    }
    if (!current) continue;

    if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) {
      current.binary = true;
      flushHunk();
      continue;
    }

    if (line.startsWith("--- ")) {
      const p = stripPrefix(line.slice(4));
      if (p) current.oldPath = p;
      else current.oldPath = "";
      continue;
    }
    if (line.startsWith("+++ ")) {
      const p = stripPrefix(line.slice(4));
      current.newPath = p;
      continue;
    }

    if (line.startsWith("@@")) {
      flushHunk();
      const m = HUNK_RE.exec(line);
      if (!m) continue;
      oldNo = Number(m[1]);
      newNo = Number(m[3]);
      hunk = {
        header: line,
        oldStart: oldNo,
        oldCount: m[2] ? Number(m[2]) : 1,
        newStart: newNo,
        newCount: m[4] ? Number(m[4]) : 1,
        lines: [],
      };
      continue;
    }

    if (!hunk) continue;

    if (line.startsWith("\\")) {
      hunk.lines.push({ kind: "note", text: line.slice(1).trim(), oldLine: null, newLine: null });
      continue;
    }

    if (line.startsWith("+")) {
      hunk.lines.push({ kind: "add", text: line.slice(1), oldLine: null, newLine: newNo });
      newNo += 1;
      current.added += 1;
      continue;
    }
    if (line.startsWith("-")) {
      hunk.lines.push({ kind: "del", text: line.slice(1), oldLine: oldNo, newLine: null });
      oldNo += 1;
      current.removed += 1;
      continue;
    }
    if (line.startsWith(" ")) {
      hunk.lines.push({ kind: "ctx", text: line.slice(1), oldLine: oldNo, newLine: newNo });
      oldNo += 1;
      newNo += 1;
      continue;
    }
    // 其余（patch 末尾的空行、git 的元信息）不占行号，直接跳过。
    // 上下文里的空行在 git 输出里是 " "（带一个空格），不是 ""。
  }

  flushFile();
  return files;
}

/** 面板与状态栏共用的口径。 */
export function summarizeDiff(files: DiffFile[]): { files: number; added: number; removed: number } {
  return files.reduce(
    (acc, f) => ({ files: acc.files + 1, added: acc.added + f.added, removed: acc.removed + f.removed }),
    { files: 0, added: 0, removed: 0 },
  );
}

/** 展示用文件名：删除的文件用旧路径。 */
export function diffTitle(file: DiffFile): string {
  return file.newPath || file.oldPath || "(未知文件)";
}
