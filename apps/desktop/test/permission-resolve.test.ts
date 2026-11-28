import test from "node:test";
import assert from "node:assert/strict";

import { effectivePermission } from "../src/main/permission-resolve.ts";

test("无会话元数据 → 应用默认", () => {
  assert.equal(effectivePermission(undefined, "ask-risky"), "ask-risky");
  assert.equal(effectivePermission({}, "allow-all"), "allow-all");
});

test("创建模式默认优先于应用默认", () => {
  assert.equal(effectivePermission({ mode: "research" }, "allow-all"), "deny-risky");
  assert.equal(effectivePermission({ mode: "developer" }, "deny-risky"), "ask-risky");
  assert.equal(effectivePermission({ mode: "office" }, "allow-all"), "deny-risky");
  assert.equal(effectivePermission({ mode: "creative" }, "allow-all"), "deny-risky");
});

test("用户显式覆盖优先于创建模式", () => {
  assert.equal(
    effectivePermission({ mode: "research", permissionMode: "allow-all" }, "deny-risky"),
    "allow-all",
  );
  assert.equal(
    effectivePermission({ mode: "developer", permissionMode: "deny-risky" }, "allow-all"),
    "deny-risky",
  );
});
