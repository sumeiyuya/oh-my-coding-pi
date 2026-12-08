/**
 * M4 验收（G4-1 缩略图/原图/坏图降级 + G4-3 画布导出）——需要在 Electron 里跑。
 *
 * 用法：node scripts/m4-acceptance-electron.mjs
 *
 * 它做两件事：
 *   1. 用 tsc 把 asset-service / canvas-export 编到 out/acceptance/（node --test 跑不了 nativeImage）；
 *   2. 起一个隐藏的 Electron，建 fixture → 读缩略图与原图 → 导出 PNG/PDF → 打 JSON。
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const desktop = join(root, "apps", "desktop");
const outDir = join(desktop, "out", "acceptance");
mkdirSync(outDir, { recursive: true });

const tsc = join(desktop, "node_modules", "typescript", "bin", "tsc");
const compileArgs = [
  tsc,
  "--ignoreConfig",
  join(desktop, "src", "main", "asset-index.ts"),
  join(desktop, "src", "main", "asset-service.ts"),
  join(desktop, "src", "main", "canvas-export.ts"),
  "--outDir",
  outDir,
  "--module",
  "commonjs",
  "--target",
  "ES2022",
  "--moduleResolution",
  "bundler",
  "--allowImportingTsExtensions",
  "--rewriteRelativeImportExtensions",
  "--skipLibCheck",
  "--esModuleInterop",
];

try {
  execFileSync(process.execPath, compileArgs, { stdio: "pipe" });
} catch (err) {
  const msg = String(err.stdout ?? "") + String(err.stderr ?? "");
  // TS5108 之类只是警告性的选项提示；只要产物在就继续
  if (!msg.includes("TS5108")) {
    console.error(msg);
    process.exit(1);
  }
}

const require = createRequire(import.meta.url);
const electronPath = require(join(desktop, "node_modules", "electron"));

const driver = join(root, "scripts", "m4-acceptance-electron.cjs");
const result = execFileSync(electronPath, [driver, outDir, root], { stdio: "inherit" });
writeFileSync(join(root, "results", "reports", "m4-acceptance-electron.log"), `exit=${result ?? 0}\n`);
