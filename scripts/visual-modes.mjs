#!/usr/bin/env node
/**
 * 四模式视觉回归（M0-13）。
 *
 * 对着已启动的应用（建议独立 profile）截图：
 *   1600×1000 与 1280×800，各 科研/开发/办公/创作 四张。
 *
 * 用法：
 *   1) 启动：
 *      cd apps/desktop
 *      ./node_modules/electron/dist/electron.exe . --remote-debugging-port=9334 \
 *        --user-data-dir=D:/desktop/coding/oh-my-coding-pi/sandbox/omcp-visual-profile
 *   2) node scripts/visual-modes.mjs [输出目录]
 *
 * 默认输出：../results/reports/20-四模式实施计划/screenshots/visual
 * 输出含 manifest.json（尺寸/模式/sha256）；差异比较见 scripts/visual-diff.py。
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import playwright from "../apps/desktop/node_modules/playwright-core/index.js";

const root = resolve(import.meta.dirname, "..");
const CDP = process.env.OMCP_VISUAL_CDP ?? "http://127.0.0.1:9334";
const OUT = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(root, "..", "results", "reports", "20-四模式实施计划", "screenshots", "visual");

const MODES = [
  { index: 0, id: "research", label: "科研" },
  { index: 1, id: "developer", label: "开发" },
  { index: 2, id: "office", label: "办公" },
  { index: 3, id: "creative", label: "创作" },
];

const SIZES = [
  { width: 1600, height: 1000 },
  { width: 1280, height: 800 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await playwright.chromium.connectOverCDP(CDP);
const page = browser.contexts()[0].pages()[0];
await page.waitForLoadState("domcontentloaded");
await page.waitForSelector(".mode-switch button", { timeout: 30_000 });

// 一次性说明会占用顶部；先标记已读并重载，避免每张图都等 4 秒
await page.evaluate(() => {
  try {
    localStorage.setItem("omcp.global.mode-intro-seen", "1");
  } catch {
    // 忽略 localStorage 不可用
  }
});
await page.reload();
await page.waitForSelector(".mode-switch button", { timeout: 30_000 });
await sleep(500);

const manifest = {
  generatedAt: new Date().toISOString(),
  cdp: CDP,
  sizes: {},
};

for (const size of SIZES) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await sleep(400);
  const dir = join(OUT, `${size.width}x${size.height}`);
  mkdirSync(dir, { recursive: true });
  const key = `${size.width}x${size.height}`;
  manifest.sizes[key] = [];

  for (const mode of MODES) {
    const button = page.locator(".mode-switch button").nth(mode.index);
    const active = await button.getAttribute("aria-checked");
    if (active !== "true") {
      await button.click();
      // 等 M0-10 的短提示自动消失，截图只保留稳定界面
      await page.waitForFunction(() => !document.querySelector(".notice"), { timeout: 6000 }).catch(() => {});
    }
    await sleep(250);
    const path = join(dir, `${mode.id}.png`);
    const buffer = await page.screenshot({ path, fullPage: false });
    manifest.sizes[key].push({
      mode: mode.id,
      label: mode.label,
      file: `${key}/${mode.id}.png`,
      bytes: buffer.length,
      sha256: createHash("sha256").update(buffer).digest("hex"),
    });
    console.log(`[shot] ${key}/${mode.id}.png  ${buffer.length} bytes`);
  }
}

writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`\nVISUAL_MODES_OK ${Object.values(manifest.sizes).reduce((n, a) => n + a.length, 0)} screenshots → ${OUT}`);
process.exit(0);
