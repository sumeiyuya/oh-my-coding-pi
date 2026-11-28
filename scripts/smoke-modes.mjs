#!/usr/bin/env node
/**
 * 四模式切换 GUI 冒烟（M0-09）。
 *
 * 直接对着跑起来的应用做，不 mock：
 *   1) 逐个点击模式，检查 data-mode / 选中态 / chips / 无刷新；
 *   2) 切换前后会话板（session key、slot、state）不变；
 *   3) Python 内核变量在切换后仍存在（证明内核未重启）；
 *   4) 有可滚动转写时检查 scrollTop 不变；否则 SKIP。
 *
 * 用法：
 *   1) 独立 userData 启动：
 *      cd apps/desktop
 *      ./node_modules/electron/dist/electron.exe . --remote-debugging-port=9333 \
 *        --user-data-dir=D:/desktop/coding/oh-my-coding-pi/sandbox/omcp-smoke-profile
 *   2) node scripts/smoke-modes.mjs            # 默认连 127.0.0.1:9333
 */
import playwright from "../apps/desktop/node_modules/playwright-core/index.js";

const CDP = process.env.OMCP_SMOKE_CDP ?? "http://127.0.0.1:9333";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];

function record(name, status, detail = "") {
  results.push({ name, status, detail });
  const mark = status === "pass" ? "PASS" : status === "skip" ? "SKIP" : "FAIL";
  console.log(`[${mark}] ${name}${detail ? " — " + detail : ""}`);
}

const browser = await playwright.chromium.connectOverCDP(CDP);
const page = browser.contexts()[0].pages()[0];
await page.waitForLoadState("domcontentloaded");
await page.waitForSelector(".mode-switch button", { timeout: 30_000 });

const pageErrors = [];
page.on("pageerror", (err) => pageErrors.push(String(err)));

const expected = [
  { label: "科研", mode: "research", chip: "py" },
  { label: "开发", mode: "developer", chip: "@文件" },
  { label: "办公", mode: "office", chip: "文档" },
  { label: "创作", mode: "creative", chip: "图片" },
];

async function snapshot() {
  return page.evaluate(async () => {
    const board = await window.api.getSessionBoard();
    const active = document.querySelector('.mode-switch [aria-checked="true"]');
    return {
      mode: document.documentElement.dataset.mode ?? null,
      theme: document.documentElement.dataset.theme ?? null,
      active: (active?.textContent ?? "").trim(),
      chips: [...document.querySelectorAll(".mode-chip")].map((el) => (el.textContent ?? "").trim()),
      marker: window.__modeSmokeMarker ?? null,
      board,
      scroll: (() => {
        const list = document.querySelector(".list");
        return list ? { top: list.scrollTop, height: list.scrollHeight, client: list.clientHeight } : null;
      })(),
    };
  });
}

const before = await snapshot();
await page.evaluate(() => {
  window.__modeSmokeMarker = 20261128;
});
record(
  "S0 模式根属性已应用",
  before.mode ? "pass" : "fail",
  `data-mode=${before.mode ?? "null"} data-theme=${before.theme ?? "null"}`,
);

// S1 逐模式切换：属性、选中态、chips、无刷新
for (let i = 0; i < expected.length; i++) {
  const exp = expected[i];
  await page.locator(".mode-switch button").nth(i).click();
  await sleep(250);
  const s = await snapshot();
  const ok =
    s.mode === exp.mode &&
    s.active === exp.label &&
    s.chips.includes(exp.chip) &&
    s.marker === 20261128;
  record(
    `S1.${i + 1} 切到${exp.label}`,
    ok ? "pass" : "fail",
    `mode=${s.mode} active=${s.active} chips=${s.chips.join("/")} marker=${s.marker}`,
  );
}

// S2 会话板不变（key / slot / state / active）
const afterModes = await snapshot();
const s0 = before.board.sessions[0];
const s1 = afterModes.board.sessions[0];
const sessionSame =
  Boolean(s0 && s1) &&
  s0.key === s1.key &&
  s0.slotId === s1.slotId &&
  s0.active === s1.active &&
  s0.state === s1.state;
record("S2 切换后会话未被切换/重建", sessionSame ? "pass" : "fail",
  s0 && s1 ? `key=${s1.key.split(/[\/]/).pop()} slot=${s1.slotId} state=${s1.state}` : "无会话");

// S3 内核未重启：切模式前后 Python 变量仍在
let kernelDetail = "";
let kernelOk = false;
try {
  const ready = (await page.evaluate(() => window.api.getKernelStatus())).find(
    (k) => k.language === "python" && k.ready,
  );
  if (!ready) {
    const started = await page.evaluate(() => window.api.restartKernel("python"));
    await sleep(2500);
    kernelDetail = started ? "已启动 Python" : "Python 启动失败";
  }
  const runId = `mode-smoke-${Date.now()}`;
  const accepted = await page.evaluate(
    ([id]) => window.api.runCell(id, "mode_smoke_keep = 41", "python"),
    [runId],
  );
  await sleep(1200);
  const varsBefore = await page.evaluate(() => window.api.getVariables("python"));
  await page.locator(".mode-switch button").nth(0).click(); // 科研
  await sleep(250);
  const varsAfter = await page.evaluate(() => window.api.getVariables("python"));
  kernelOk = Boolean(accepted) && varsBefore.includes("mode_smoke_keep") && varsAfter.includes("mode_smoke_keep");
  kernelDetail = `accepted=${accepted} before=${varsBefore.includes("mode_smoke_keep")} after=${varsAfter.includes("mode_smoke_keep")}`;
} catch (err) {
  kernelDetail = String(err?.message ?? err);
}
record("S3 切换后 Python 内核未重启", kernelOk ? "pass" : "fail", kernelDetail);

// S4 滚动位置：真实转写可滚动就直接测；空会话则注入一段临时内容，
// 只验证 .list 滚动容器在模式切换前后不被重置。
const scrollState = (await snapshot()).scroll;
let injected = false;
if (!scrollState || scrollState.height <= scrollState.client + 20) {
  injected = await page.evaluate(() => {
    const list = document.querySelector(".list");
    if (!list) return false;
    const probe = document.createElement("div");
    probe.id = "__mode_scroll_probe";
    probe.style.height = "1600px";
    list.appendChild(probe);
    list.scrollTop = 300;
    return list.scrollHeight > list.clientHeight + 20;
  });
}
const topBefore = await page.evaluate(() => document.querySelector(".list")?.scrollTop ?? 0);
await page.locator(".mode-switch button").nth(1).click();
await sleep(250);
const topAfter = await page.evaluate(() => document.querySelector(".list")?.scrollTop ?? 0);
const scrollOk = Math.abs(topAfter - topBefore) <= 1;
record("S4 转写滚动位置保持", scrollOk ? "pass" : "fail",
  `before=${topBefore} after=${topAfter}${injected ? "（注入临时滚动内容）" : ""}`);
if (injected) {
  await page.evaluate(() => document.getElementById("__mode_scroll_probe")?.remove());
}

// S5 队列：没有运行中会话就 SKIP
const anyBusy = before.board.sessions.some((s) => s.busy);
record("S5 运行中会话/队列保持", "skip",
  anyBusy ? "本轮未自动断言队列（需长任务）" : "没有运行中会话（空转写）");

// S6 页面错误
record("S6 切换过程无页面异常", pageErrors.length === 0 ? "pass" : "fail", pageErrors.join(" | "));

const failed = results.filter((r) => r.status === "fail").length;
console.log(`\n${failed === 0 ? "MODE_SMOKE_OK" : "MODE_SMOKE_FAIL"} pass=${results.filter(r=>r.status==="pass").length} skip=${results.filter(r=>r.status==="skip").length} fail=${failed}`);
process.exit(failed === 0 ? 0 : 1);
