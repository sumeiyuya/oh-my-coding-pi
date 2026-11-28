#!/usr/bin/env node
/**
 * 测试清单守卫（M0-12）：
 * packages/**、apps/desktop/test、apps/renderer/test 下所有 *.test.ts
 * 必须出现在 scripts/ci.ps1 里；遗漏就失败。
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ci = readFileSync(join(root, "scripts", "ci.ps1"), "utf8");

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

const files = [
  ...walk(join(root, "packages")),
  ...walk(join(root, "apps", "desktop", "test")),
  ...walk(join(root, "apps", "renderer", "test")),
]
  .map((p) => relative(root, p).split("\\").join("/"))
  .sort();

const missing = files.filter((p) => !ci.includes(p));
if (missing.length) {
  console.error("TEST_INVENTORY_FAIL 以下测试未注册到 scripts/ci.ps1：");
  for (const p of missing) console.error("  " + p);
  process.exit(1);
}
console.log(`TEST_INVENTORY_OK ${files.length} test files registered`);
