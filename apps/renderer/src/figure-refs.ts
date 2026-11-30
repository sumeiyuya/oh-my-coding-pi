/**
 * 从工具结果里找“这次产出了哪些图”（M1-02 图表内联的地基）。
 *
 * pi 的 `run_code` 结果通常是文本，图片本身不随结果返回。常见的三种写法：
 *   图已保存到 figures/ch4_flux.png
 *   ![混合模型残差](figures/ch4_resid.png)
 *   Saved: "figures/图 1.png"
 *
 * 这里只做路径抽取与规范化，不读文件、不判断存在性：
 * - 只认 png / jpg / jpeg / webp / svg；
 * - 只认工作区内的路径（绝对路径会按 root 切成相对路径，切不掉就丢掉）；
 * - URL、node_modules、超长路径一律丢弃；
 * - 去重按小写比较（Windows 大小写不敏感），但保留原大小写用于显示。
 */

const IMAGE_EXT = /\.(png|jpe?g|webp|svg)$/i;

/** 引用号包裹的路径：允许空格与括号，但不跨行。 */
const RE_QUOTED = /["'`]([^"'`\r\n]+?\.(?:png|jpe?g|webp|svg))["'`]/gi;

/** 裸路径：只吃“安全字符”，避免把整句话吞进来；前面允许 Windows 盘符。 */
const RE_BARE = /(?<![\w.\-/\\])((?:[A-Za-z]:)?[A-Za-z0-9_\-.\u4e00-\u9fa5/\\]+\.(?:png|jpe?g|webp|svg))/gi;

const MAX_PATH = 300;

export interface FigureRef {
  /** 工作区相对路径，正斜杠分隔 */
  path: string;
  /** 文件名（路径最后一段），用于缩略图标题 */
  name: string;
}

function normalizeRoot(root?: string): string {
  return (root ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/**
 * 把一个候选字符串规范成工作区相对路径；不合格返回 null。
 *
 * @param raw  正则捕获到的原文
 * @param root 工作区绝对路径（可选）；给了才能把绝对路径切成相对路径
 */
export function normalizeFigurePath(raw: string, root?: string): string | null {
  let p = raw.trim();
  if (!p || p.length > MAX_PATH) return null;
  if (/^[a-z]+:\/\//i.test(p)) return null;

  // 统一分隔符、去掉开头的 ./ 与多余的斜杠
  p = p.replace(/\\/g, "/").replace(/^\.\//, "");

  const lowerRoot = normalizeRoot(root);
  if (lowerRoot) {
    const lower = p.toLowerCase();
    const withSlash = `${lowerRoot}/`;
    if (lower.startsWith(withSlash)) {
      p = p.slice(withSlash.length);
    } else if (lower === lowerRoot) {
      return null;
    }
  }

  // 到这里还带盘符或前导 / 的，说明不在工作区内
  if (/^[a-z]:\//i.test(p) || p.startsWith("/")) return null;

  // 目录穿越与依赖目录直接丢
  if (p.split("/").includes("..")) return null;
  if (/(^|\/)node_modules(\/|$)/i.test(p)) return null;

  if (!IMAGE_EXT.test(p)) return null;

  const segments = p.split("/").filter(Boolean);
  if (segments.length === 0) return null;
  return segments.join("/");
}

/**
 * @param text 工具结果原文
 * @param root 工作区绝对路径（可选）
 * @param max  最多返回几个，默认 3
 */
export function extractFigureRefs(text: string, root?: string, max = 3): FigureRef[] {
  if (!text || max <= 0) return [];

  const hits: Array<{ at: number; raw: string }> = [];
  /** 已被引号匹配覆盖的字符区间：裸路径不要再从里面抠一段（否则 "图 1.png" 会多出一个 1.png） */
  const covered: Array<[number, number]> = [];

  const quoted = new RegExp(RE_QUOTED.source, RE_QUOTED.flags);
  let qm: RegExpExecArray | null;
  while ((qm = quoted.exec(text)) !== null) {
    const raw = qm[1] ?? "";
    const at = qm.index + qm[0].indexOf(raw);
    hits.push({ at, raw });
    covered.push([at, at + raw.length]);
    if (qm[0].length === 0) quoted.lastIndex++;
  }

  const bare = new RegExp(RE_BARE.source, RE_BARE.flags);
  let bm: RegExpExecArray | null;
  while ((bm = bare.exec(text)) !== null) {
    const raw = bm[1] ?? "";
    const at = bm.index + bm[0].indexOf(raw);
    const inside = covered.some(([s, e]) => at >= s && at < e);
    if (!inside) hits.push({ at, raw });
    if (bm[0].length === 0) bare.lastIndex++;
  }

  hits.sort((a, b) => a.at - b.at);

  const seen = new Set<string>();
  const out: FigureRef[] = [];
  for (const hit of hits) {
    const path = normalizeFigurePath(hit.raw, root);
    if (!path) continue;
    const key = path.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ path, name: path.split("/").pop() ?? path });
    if (out.length >= max) break;
  }
  return out;
}
