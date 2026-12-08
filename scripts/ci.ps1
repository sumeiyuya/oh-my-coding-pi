param()
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "[1/9] pnpm install"
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "pnpm install failed" }

Write-Host "[2/9] typecheck"
pnpm typecheck
if ($LASTEXITCODE -ne 0) { throw "typecheck failed" }

Write-Host "[3/9] policy + version unit tests"
node scripts/check-test-inventory.mjs
if ($LASTEXITCODE -ne 0) { throw "test inventory check failed" }
node --test packages/shared/test/policy.test.ts packages/shared/test/version.test.ts packages/shared/test/modes.test.ts packages/shared/test/transcript.test.ts apps/desktop/test/risk.test.ts apps/desktop/test/policy-risk.test.ts apps/desktop/test/permission-resolve.test.ts apps/renderer/test/chat-preview.test.ts apps/renderer/test/time-format.test.ts apps/renderer/test/submit-gate.test.ts apps/renderer/test/attachments.test.ts apps/renderer/test/scroll-stick.test.ts apps/renderer/test/context-meter.test.ts apps/desktop/test/model-probe.test.ts apps/desktop/test/browser-helpers.test.ts apps/desktop/test/updater.test.ts apps/desktop/test/plan-approval.test.ts apps/desktop/test/serial-queue.test.ts apps/desktop/test/model-env.test.ts apps/desktop/test/mcp-service.test.ts apps/desktop/test/session-runtime.test.ts apps/desktop/test/runtime-manager.test.ts apps/desktop/test/service-hub.test.ts apps/desktop/test/kernel-manager.test.ts apps/desktop/test/kernel-broker.test.ts apps/desktop/test/artifact-service.test.ts apps/desktop/test/policy-runtime.test.ts apps/desktop/test/mcp-policy.test.ts apps/desktop/test/mcp-permission.test.ts apps/desktop/test/model-preflight.test.ts apps/desktop/test/model-registry-sync.test.ts apps/desktop/test/kernel-diagnose.test.ts apps/desktop/test/artifact-ledger.test.ts apps/desktop/test/git-service.test.ts apps/desktop/test/doc-export.test.ts apps/desktop/test/task-store.test.ts apps/desktop/test/asset-index.test.ts apps/desktop/test/draft-store.test.ts apps/desktop/test/canvas-store.test.ts apps/desktop/test/canvas-edit.test.ts apps/desktop/test/draft-diff.test.ts apps/desktop/test/snapshot-service.test.ts apps/desktop/test/session-title.test.ts apps/renderer/test/artifact-preview.test.ts apps/renderer/test/column-stats.test.ts apps/renderer/test/table-scan.test.ts apps/renderer/test/figure-refs.test.ts apps/renderer/test/analysis-summary.test.ts apps/renderer/test/figure-caption.test.ts apps/renderer/test/data-dictionary.test.ts apps/renderer/test/unified-diff.test.ts apps/renderer/test/file-refs.test.ts apps/renderer/test/commit-draft.test.ts apps/renderer/test/doc-card.test.ts apps/renderer/test/ics.test.ts apps/renderer/test/mail-draft.test.ts apps/renderer/test/test-summary.test.ts apps/renderer/test/queue.test.ts apps/renderer/test/tool-rebuild.test.ts apps/renderer/test/model-error.test.ts apps/renderer/test/ui-state.test.ts apps/renderer/test/mode-registry.test.ts apps/renderer/test/mode-shortcuts.test.ts apps/renderer/test/skills-client.test.ts apps/desktop/test/skill-center.test.ts apps/desktop/test/agent-center.test.ts apps/desktop/test/handoff.test.ts apps/renderer/test/mode-tokens.test.ts apps/renderer/test/theme-mode.test.ts apps/renderer/test/dock-panels.test.ts apps/renderer/test/tool-summary.test.ts apps/renderer/test/approval-hint.test.ts apps/renderer/test/error-view.test.ts apps/desktop/test/turn-trace.test.ts apps/desktop/test/event-pump.test.ts apps/desktop/test/upload-service.test.ts apps/desktop/test/session-meta.test.ts apps/desktop/test/session-registry.test.ts apps/desktop/test/slot-pool.test.ts apps/desktop/test/session-locate.test.ts apps/desktop/test/session-index.test.ts apps/desktop/test/projects.test.ts apps/desktop/test/budget-ledger.test.ts apps/desktop/test/transcript-hub.test.ts apps/desktop/test/subagent-gate.test.ts packages/subagent-ext/test/agents.test.ts
if ($LASTEXITCODE -ne 0) { throw "policy tests failed" }

Write-Host "[4/9] audit + grants checks"
node scripts/p40-checks.mjs
if ($LASTEXITCODE -ne 0) { throw "audit/grants checks failed" }

Write-Host "[5/9] diagnostics checks"
node scripts/p42-checks.mjs
if ($LASTEXITCODE -ne 0) { throw "diagnostics checks failed" }

Write-Host "[6/9] provider catalog 一致性"
node scripts/build-provider-catalog.mjs --check
if ($LASTEXITCODE -ne 0) { throw "provider-catalog 与 pi 数据不一致：跑 node scripts/build-provider-catalog.mjs 并提交" }

Write-Host "[7/9] contract schema"
python docs/check_contract.py
if ($LASTEXITCODE -ne 0) { throw "schema validation failed" }

Write-Host "[8/9] permission extension typecheck"
pnpm --filter @oh-my-coding-pi/desktop exec tsc -p ../../packages/permission-ext --noEmit
if ($LASTEXITCODE -ne 0) { throw "permission extension typecheck failed" }

Write-Host "[9/9] electron build"
pnpm build
if ($LASTEXITCODE -ne 0) { throw "electron build failed" }

# 内核验收（可选）：需要真解释器，所以不进默认流水线。
# 用法：$env:OMCP_ACCEPT_PYTHON="C:\Program Files\Python314\python.exe"
#       $env:OMCP_ACCEPT_R="C:\Program Files\R\R-4.6.2\bin\Rscript.exe"
if ($env:OMCP_ACCEPT_PYTHON) {
  Write-Host "[kernel] 内核验收（F1–F11）"
  node scripts/kernel-acceptance.mjs --driver $env:OMCP_ACCEPT_PYTHON --python $env:OMCP_ACCEPT_PYTHON --r "$env:OMCP_ACCEPT_R"
  if ($LASTEXITCODE -ne 0) { throw "kernel acceptance failed" }
} else {
  Write-Host "[kernel] 跳过验收（未设 OMCP_ACCEPT_PYTHON）"
}

Write-Host "CI OK"
