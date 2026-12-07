/**
 * `path:line` 引用抽取（M2-06）。
 *
 * 工具输出和日志里最常见的定位写法就是 `src/a.ts:42`。这里只做**文本层面的切分**，
 * 不判断文件是否存在（渲染层查不了盘）；点开之后由 `fs:read` 去拒绝越界或不存在的路径。
 *
 * 刻意不匹配：
 * - URL（`https://host/a.png:80` 这种，前面是 `//`）；
 * - 没有行号的裸路径（那是另一件事，交给 Markdown 链接）；
 * - 行号超过 100 万的（多半是时间戳或端口号）。
 */

const EXT = "ts|tsx|js|jsx|mjs|cjs|py|r|rmd|qmd|md|mdx|json|csv|tsv|ya?ml|toml|sh|ps1|sql|css|scss|html|vue|svelte|java|go|rs|c|cpp|h|hpp";

const REF_RE = new RegExp(
  `(?<![\\w:/.-])((?:[\\w.\\-\\u4e00-\\u9fa5]+/)*[\\w.\\-\\u4e00-\\u9fa5]+\\.(?:${EXT})):(\\d{1,7})(?::(\\d{1,4}))?`,
  "g",
);
export interface FileRef {
  /** 相对路径（原样，可能带 ./ 前缀，已去掉） */
  path: string;
  line: number;
  /** 有列号时一并保留，界面暂不定位到列 */
  column?: number;
}

export interface RefSegment {
  text: string;
  ref?: FileRef;
}

function normalizePath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** 抽一行里的全部引用，按出现顺序。 */
export function extractFileRefs(line: string): FileRef[] {
  const out: FileRef[] = [];
  if (!line) return out;
  // 反斜杠换成斜杠再匹配：长度不变，索引仍对应原始行
  const scan = line.replace(/\\/g, "/");
  const re = new RegExp(REF_RE.source, REF_RE.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(scan)) !== null) {
    const path = normalizePath(m[1] ?? "");
    const lineNo = Number(m[2]);
    const col = m[3] ? Number(m[3]) : undefined;
    if (!path || !Number.isFinite(lineNo) || lineNo < 1 || lineNo > 1_000_000) continue;
    out.push({ path, line: lineNo, ...(col ? { column: col } : {}) });
  }
  return out;
}

/** 把一行切成「纯文本 / 引用」片段，供界面逐段渲染。 */
export function splitRefs(line: string): RefSegment[] {
  if (!line) return [{ text: "" }];
  const segments: RefSegment[] = [];
  const scan = line.replace(/\\/g, "/");
  const re = new RegExp(REF_RE.source, REF_RE.flags);
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(scan)) !== null) {
    const path = normalizePath(m[1] ?? "");
    const lineNo = Number(m[2]);
    if (!path || !Number.isFinite(lineNo) || lineNo < 1 || lineNo > 1_000_000) continue;
    if (m.index > last) segments.push({ text: line.slice(last, m.index) });
    segments.push({
      text: m[0],
      ref: { path, line: lineNo, ...(m[3] ? { column: Number(m[3]) } : {}) },
    });
    last = m.index + m[0].length;
  }
  if (last < line.length) segments.push({ text: line.slice(last) });
  return segments.length > 0 ? segments : [{ text: line }];
}
