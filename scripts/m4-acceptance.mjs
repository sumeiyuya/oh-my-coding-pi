#!/usr/bin/env node
/**
 * M4 验收（G4-1 / G4-4 的自动化部分）。
 *
 * 做三件事，全部在**临时 fixture 工作区**里，不碰任何真实项目：
 *   1. 素材索引：约定目录才扫、排除表生效、深度上限、坏图仍列出；
 *   2. 快照：两次快照的差异、恢复到新目录后逐字节一致、原工作区零改动、目标已存在被拒；
 *   3. 把结果打成一份 JSON，供 docs/m4-acceptance.md 引用。
 *
 * 缩略图与原图解码需要 Electron（nativeImage），在 scripts/m4-acceptance-thumbs.cjs 里跑。
 *
 * 用法：node scripts/m4-acceptance.mjs
 */
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { scanAssetIndex } from "../apps/desktop/src/main/asset-index.ts";
import { adoptDraft, listDrafts, readDraft, saveDraft } from "../apps/desktop/src/main/draft-store.ts";
import { listSnapshots, createSnapshot, restoreSnapshot } from "../apps/desktop/src/main/snapshot-service.ts";

/* ---------------------------------------------------------------- fixture */

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** 生成一张真实可解码的 PNG（纯色 + 一道竖杠，方便肉眼看出缩略图没串味）。 */
function makePng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const at = row + 1 + x * 3;
      const stripe = x > width / 2;
      raw[at] = stripe ? Math.min(255, rgb[0] + 40) : rgb[0];
      raw[at + 1] = stripe ? Math.min(255, rgb[1] + 40) : rgb[1];
      raw[at + 2] = stripe ? Math.min(255, rgb[2] + 40) : rgb[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function write(root, rel, data) {
  const abs = join(root, rel);
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, data);
  return abs;
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function buildFixture() {
  const root = mkdtempSync(join(tmpdir(), "omcp-m4-accept-"));
  const palette = [
    [63, 138, 30],
    [148, 190, 74],
    [222, 238, 109],
    [255, 224, 93],
    [42, 182, 227],
    [243, 161, 137],
    [234, 89, 37],
    [192, 31, 31],
    [120, 90, 200],
    [40, 160, 120],
    [220, 120, 40],
    [90, 110, 200],
  ];
  palette.forEach((rgb, i) => {
    write(root, `figures/fig${String(i + 1).padStart(2, "0")}.png`, makePng(320 + i * 20, 200 + i * 10, rgb));
  });
  write(root, "figures/sub/a.png", makePng(160, 160, [200, 60, 90]));
  write(root, "figures/vector.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#eee"/></svg>\n');
  write(root, "figures/broken.png", "这不是一张图");
  write(root, "figures/notes.txt", "不是素材");
  write(root, "figures/node_modules/pkg/x.png", makePng(40, 40, [10, 10, 10]));
  write(root, "figures/.hidden/y.png", makePng(40, 40, [10, 10, 10]));
  write(root, "results/tables/t.csv", "a,b\n1,2\n");
  write(root, "results/page.png", makePng(500, 400, [130, 130, 130]));
  write(root, "data/processed/p.png", makePng(120, 90, [60, 60, 200]));
  write(root, "data/raw/should-not-scan.png", makePng(120, 90, [60, 60, 200]));
  return root;
}

/* ---------------------------------------------------------------- 检查 */

const results = [];
function check(id, name, pass, detail) {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}${detail ? " — " + detail : ""}`);
}

const root = buildFixture();

/* G4-1：素材索引 */
const index = scanAssetIndex(root);
const paths = index.entries.map((e) => e.path);
check("G4-1a", "约定目录才扫（data/raw、src 不进）", !paths.some((p) => p.startsWith("data/raw/")), `${index.entries.length} 条，扫过 ${index.scanned} 个文件`);
check("G4-1b", "排除表生效（node_modules / 隐藏目录）", !paths.some((p) => p.includes("node_modules") || p.includes("/.")), `skipped=${index.skipped}`);
check("G4-1c", "非图片不列、坏图仍列出", paths.includes("figures/broken.png") && !paths.includes("figures/notes.txt"), "broken.png 在列且标 unreadable 由缩略图层回报");
check("G4-1d", "按大小标 too-large（这里验证尺寸字段存在）", index.entries.every((e) => typeof e.bytes === "number" && e.bytes > 0), `${index.entries.length} 条都有 bytes`);
const bySource = index.entries.reduce((acc, e) => ((acc[e.source] = (acc[e.source] ?? 0) + 1), acc), {});
check("G4-1e", "来源分组正确", bySource.figures === 15 && bySource.results === 1 && bySource.data === 1, JSON.stringify(bySource));

/* G4-2：草稿三个变体 + 并列 diff 素材 + 采用 */
const d1 = saveDraft(root, { title: "引言", text: ["第一段：盐胁迫抑制芦苇生长。", "第二段：根际碳组分发生变化。"].join("\n") });
const d2 = saveDraft(root, { title: "引言", text: ["第一段：盐胁迫显著抑制芦苇生长。", "第二段：根际碳组分发生变化。"].join("\n") });
const d3 = saveDraft(root, {
  title: "引言",
  text: ["第一段：盐胁迫显著抑制芦苇生长。", "第二段：根际碳组分向腐殖化方向偏移。", "第三段：甲烷排放随之下降。"].join("\n"),
});
check("G4-2a", "同一 slug 连存三版，版本号 1/2/3", d1.ok && d2.ok && d3.ok && d3.version === 3, `v${d1.version} v${d2.version} v${d3.version}`);
const listed = listDrafts(root).drafts.find((d) => d.slug === "引言");
check("G4-2b", "列表里三版都在且顺序稳定", listed?.variants.map((v) => v.version).join(",") === "1,2,3", listed?.variants.map((v) => v.version).join(",") ?? "");
check("G4-2c", "正文按版本取回（diff 的数据来源）", readDraft(root, "引言", 3).text.includes("腐殖化"), readDraft(root, "引言", 1).text.slice(0, 12) + "…");

const adopted = adoptDraft(root, { slug: "引言", version: 3 });
const target = join(root, "results", "drafts", "引言.md");
check("G4-2d", "采用后 results/drafts 有文件", adopted.ok && existsSync(target), adopted.path ?? "");
adoptDraft(root, { slug: "引言", version: 1 });
const backupOk = existsSync(`${target}.bak`) && readFileSync(`${target}.bak`, "utf8").includes("腐殖化");
check("G4-2e", "再采用一次，旧稿转 .bak 不丢", backupOk, `${target}.bak`);

/* G4-4：快照 */
const before = Object.fromEntries(
  paths.map((rel) => [rel, { hash: sha256(join(root, rel)), mtime: statSync(join(root, rel)).mtimeMs }]),
);

const first = createSnapshot(root, "基线");
check("G4-4a", "第一份快照成功", first.ok && first.summary.files > 0, `${first.summary?.files} 个文件 / ${first.summary?.bytes} 字节`);

write(root, "figures/fig01.png", makePng(320, 200, [1, 2, 3]));
write(root, "results/tables/new.csv", "x\n1\n");
rmSync(join(root, "results/tables/t.csv"));
const second = createSnapshot(root, "改了图");
check(
  "G4-4b",
  "第二份快照的差异正确（+1 改 1 −1）",
  second.ok && second.summary.added >= 1 && second.summary.changed >= 1 && second.summary.removed >= 1,
  `added=${second.summary?.added} changed=${second.summary?.changed} removed=${second.summary?.removed}`,
);

const restored = join(mkdtempSync(join(tmpdir(), "omcp-m4-restore-")), "out");
const back = restoreSnapshot(root, first.summary.ts, restored);
check("G4-4c", "恢复到新目录成功", back.ok && back.written === first.summary.files, `${back.written} 个文件`);

let mismatches = [];
for (const entry of first.summary ? listSnapshots(root).snapshots : []) void entry;
for (const [rel, meta] of Object.entries(before)) {
  const target = join(restored, rel);
  if (!existsSync(target)) {
    mismatches.push(`${rel} 缺失`);
    continue;
  }
  if (sha256(target) !== meta.hash) mismatches.push(`${rel} 哈希不一致`);
}
check("G4-4d", "恢复后逐字节一致", mismatches.length === 0, mismatches.length ? mismatches.slice(0, 3).join("；") : `${Object.keys(before).length} 个文件全部一致`);

// 只核对**验收过程没碰过**的文件：上面故意改了 fig01、删了 t.csv、加了 new.csv
const touched = new Set(["figures/fig01.png", "results/tables/t.csv"]);
const afterMtime = Object.entries(before).filter(
  ([rel, meta]) => !touched.has(rel) && existsSync(join(root, rel)) && statSync(join(root, rel)).mtimeMs !== meta.mtime,
);
check(
  "G4-4e",
  "快照不修改原工作区（未触碰文件 mtime 不变）",
  afterMtime.length === 0,
  afterMtime.length ? afterMtime.map(([r]) => r).join(",") : `${Object.keys(before).length - touched.size} 个未触碰文件 mtime 全部未变`,
);

const existing = join(tmpdir(), "omcp-m4-existing-target");
mkdirSync(existing, { recursive: true });
writeFileSync(join(existing, "keep.txt"), "别删");
const refused = restoreSnapshot(root, first.summary.ts, existing);
check("G4-4f", "目标已存在直接拒绝且不动它", !refused.ok && readFileSync(join(existing, "keep.txt"), "utf8") === "别删", refused.error ?? "");
rmSync(existing, { recursive: true, force: true });

/* 汇总 */
const failed = results.filter((r) => !r.pass);
const report = {
  at: new Date().toISOString(),
  fixture: root,
  checks: results,
  pass: failed.length === 0,
};
writeFileSync("results/reports/m4-acceptance.json", JSON.stringify(report, null, 2) + "\n");
console.log(`\n${report.pass ? "全部通过" : `${failed.length} 项失败`}：results/reports/m4-acceptance.json`);
process.exit(report.pass ? 0 : 1);
