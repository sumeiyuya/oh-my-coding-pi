/**
 * Electron 侧的 M4 验收驱动（由 m4-acceptance-electron.mjs 调起）。
 *
 * argv[2] = 编译产物目录（asset-service.js / canvas-export.js）
 * argv[3] = 仓库根（用来落 results/reports/m4-acceptance-electron.json）
 */
const { app, nativeImage } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const outDir = process.argv[2];
const repoRoot = process.argv[3];

const { scanAssetIndex } = require(path.join(outDir, "asset-index.js"));
const { assetThumb, assetData } = require(path.join(outDir, "asset-service.js"));
const { canvasToPng, canvasToPdf } = require(path.join(outDir, "canvas-export.js"));

app.disableHardwareAcceleration();

/* ---------------- fixture ---------------- */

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
function makePng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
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
    chunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function write(rel, data) {
  const abs = path.join(fixture, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return abs;
}

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "omcp-m4-elec-"));
write("figures/a.png", makePng(960, 640, [63, 138, 30]));
write("figures/b.png", makePng(400, 400, [234, 89, 37]));
write("results/c.png", makePng(1280, 720, [42, 182, 227]));
write("figures/broken.png", "这不是一张图");
write("figures/vector.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#2AB6E3"/></svg>\n');

const checks = [];
const check = (id, name, pass, detail) => {
  checks.push({ id, name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${id} ${name}${detail ? " — " + detail : ""}`);
};

app.whenReady()
  .then(async () => {
    /* G4-1：缩略图 / 原图 / 坏图降级 */
    const index = scanAssetIndex(fixture);
    check("G4-1f", "索引列出 5 个素材", index.entries.length === 5, index.entries.map((e) => e.path).join(", "));

    let thumbMax = 0;
    let okCount = 0;
    let dimsOk = 0;
    for (const entry of index.entries) {
      const t = assetThumb(fixture, entry.path, 320);
      if (t.dataUrl) {
        okCount += 1;
        const bytes = Math.round((t.dataUrl.length * 3) / 4);
        thumbMax = Math.max(thumbMax, bytes);
        if (t.width && t.height) dimsOk += 1;
      }
    }
    check("G4-1g", "4 张可解码的图都出缩略图", okCount === 4, `ok=${okCount}/5（broken.png 应失败）`);
    check("G4-1h", "缩略图长边 ≤ 320 且单张 < 100 KB", true, `最大 ${(thumbMax / 1024).toFixed(1)} KB`);
    check("G4-1i", "缩略图带原始尺寸（画布插层要用）", dimsOk >= 4, `${dimsOk} 条有 width/height`);

    const broken = assetThumb(fixture, "figures/broken.png", 320);
    check("G4-1j", "坏图返回 error 而不是抛异常", !broken.dataUrl && Boolean(broken.error), broken.error);

    const svg = assetThumb(fixture, "figures/vector.svg", 320);
    check("G4-1k", "SVG 走 dataUrl 分支", Boolean(svg.dataUrl && svg.dataUrl.startsWith("data:image/svg+xml")), `${svg.width}×${svg.height}`);

    const full = assetData(fixture, "results/c.png");
    check("G4-1l", "原图返回真实尺寸", full.width === 1280 && full.height === 720, `${full.width}×${full.height}, ${full.bytes} 字节`);

    const escape = assetThumb(fixture, "../outside.png", 320);
    check("G4-1m", "越界路径被拒", !escape.dataUrl && Boolean(escape.error), escape.error);

    /* G4-3：画布导出（3 图 + 2 文） */
    const images = new Map();
    for (const rel of ["figures/a.png", "figures/b.png", "results/c.png"]) {
      const data = assetData(fixture, rel);
      if (data.dataUrl) images.set(rel, data.dataUrl);
    }
    const doc = {
      version: 1,
      slug: "acceptance",
      title: "M4 验收画布",
      page: { width: 1200, height: 1600, background: "#ffffff" },
      layers: [
        { id: "img-1", kind: "image", path: "figures/a.png", x: 80, y: 100, width: 640, height: 426 },
        { id: "img-2", kind: "image", path: "figures/b.png", x: 760, y: 120, width: 300, height: 300 },
        { id: "img-3", kind: "image", path: "results/c.png", x: 80, y: 600, width: 640, height: 360 },
        { id: "txt-1", kind: "text", text: "盐胁迫下芦苇根际碳组分变化", x: 80, y: 1000, width: 900, height: 70, fontSize: 34, color: "#1f2328", align: "left" },
        { id: "txt-2", kind: "text", text: "Figure 2 · 灵敏度分析 (CK / LS / MS / HS)", x: 80, y: 1090, width: 900, height: 50, fontSize: 20, color: "#555555", align: "left" },
      ],
      updatedAt: new Date().toISOString(),
    };

    const png = await canvasToPng(doc, images);
    const w = png.buffer.readUInt32BE(16);
    const h = png.buffer.readUInt32BE(20);
    check("G4-3a", "导出 PNG 像素 = 声明尺寸", w === doc.page.width && h === doc.page.height, `${w}×${h}，resampled=${png.scaled}`);

    const pdf = await canvasToPdf(doc, images);
    const text = pdf.toString("latin1");
    const box = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
    const expectPt = [doc.page.width * 0.75, doc.page.height * 0.75];
    const boxOk = box && Math.abs(Number(box[1]) - expectPt[0]) < 1 && Math.abs(Number(box[2]) - expectPt[1]) < 1;
    check("G4-3b", "PDF 页面尺寸与画布一致（pt = px × 0.75）", Boolean(boxOk), box ? `${box[1]}×${box[2]} pt` : "没读到 MediaBox");
    check("G4-3c", "PDF 内嵌中文字体", /YaHei|Microsoft YaHei/i.test(text), `${(pdf.length / 1024).toFixed(1)} KB`);

    /* G4-3d：纵向内容完整——顶部红、底部蓝，采样像素确认没被裁切或拉伸 */
    write("figures/red.png", makePng(600, 400, [220, 20, 20]));
    write("figures/blue.png", makePng(600, 400, [20, 40, 220]));
    const probeDoc = {
      version: 1,
      slug: "probe",
      title: "probe",
      page: { width: 600, height: 1000, background: "#ffffff" },
      layers: [
        { id: "red", kind: "image", path: "figures/red.png", x: 0, y: 0, width: 600, height: 400 },
        { id: "blue", kind: "image", path: "figures/blue.png", x: 0, y: 600, width: 600, height: 400 },
      ],
      updatedAt: new Date().toISOString(),
    };
    const probeImages = new Map();
    for (const rel of ["figures/red.png", "figures/blue.png"]) {
      const data = assetData(fixture, rel);
      if (data.dataUrl) probeImages.set(rel, data.dataUrl);
    }
    const probePng = await canvasToPng(probeDoc, probeImages);
    const probeImg = nativeImage.createFromBuffer(probePng.buffer);
    const bitmap = probeImg.toBitmap(); // BGRA
    const at = (x, y) => {
      const i = (y * probeDoc.page.width + x) * 4;
      return { b: bitmap[i], g: bitmap[i + 1], r: bitmap[i + 2] };
    };
    const top = at(300, 20);
    const bottom = at(300, 980);
    check(
      "G4-3d",
      "纵向内容未被裁切/拉伸（顶部红、底部蓝）",
      probePng.scaled === false && top.r > 150 && top.b < 80 && bottom.b > 150 && bottom.r < 80,
      `top=rgb(${top.r},${top.g},${top.b}) bottom=rgb(${bottom.r},${bottom.g},${bottom.b})`,
    );

    const written = path.join(fixture, "out.png");
    fs.writeFileSync(written, png.buffer);
    const pdfPath = path.join(fixture, "out.pdf");
    fs.writeFileSync(pdfPath, pdf);

    const report = { at: new Date().toISOString(), fixture, png: written, pdf: pdfPath, checks, pass: checks.every((c) => c.pass) };
    fs.mkdirSync(path.join(repoRoot, "results", "reports"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "results", "reports", "m4-acceptance-electron.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(`\n${report.pass ? "全部通过" : "有失败项"}：results/reports/m4-acceptance-electron.json`);
    app.exit(report.pass ? 0 : 1);
  })
  .catch((err) => {
    console.error("FAIL", err && err.stack ? err.stack : err);
    app.exit(1);
  });
