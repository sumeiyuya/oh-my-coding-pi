# M6 子代理中心 · 验收（G6）

- 版本：0.8.7
- 日期：2026-12-08
- 计划：`docs/m6-plan.md`
- 自动化证据：`results/reports/m6-acceptance.json`（16 项，全过）
- 单测：`agent-center.test.ts`（17 项）+ `packages/subagent-ext/test/agents.test.ts`（10 项）

## 1. 出口标准

| # | 标准 | 结论 | 证据 |
|---|---|---|---|
| G6-1 | 三种来源都能列出、标源、显示校验；同名遮蔽可见 | **通过**（逻辑层） | G6-1a |
| G6-2 | 按模式过滤：创作模式只有 creative 三个 | **通过** | G6-2a…G6-2d |
| G6-3 | 工具交集：非完全访问档拿不到写类工具 | **通过** | G6-3a…G6-3c |
| G6-4 | 递归：子代理不能再派子代理 | **通过**（行为级） | G6-4a/G6-4b |
| G6-5 | 审计：一次运行多一条记录 | **通过**（端点级） | G6-5a…G6-5c |
| G6-6 | 12 个内置全部通过校验，只在各自模式出现 | **通过** | G6-6a…G6-6c |
| G6-7 | 发布：0.8.7 tag、安装包 | **通过** | 见 §4 |

## 2. 关键数字

- 内置子代理 **12** 个：research / developer / office / creative 各 **3**，0 条校验错误
- 创作模式可派：`caption-polisher`、`copy-variants`、`layout-critic`
- 科研模式可派：`figure-auditor`、`literature-reader`、`stats-checker`（不含 `code-reviewer`）
- 工具交集：`allow-all` → 声明全给；`ask-risky` → 只留 `read`，`bash/write` 记入 dropped
- 递归：`OMCP_SUBAGENT_DEPTH=1` 时 `registerTool` 调用 0 次；`0` 时正常注册
- 并发闸：容量 1 时第二个租约 50 ms 超时返回 **429**
- 审计端点收下记录：agent / ms / turns / cost / dropped / resultChars / key 全部落位

## 3. 未覆盖与已知限制

1. **GUI 未点验**：子代理面板（列表、编辑器、运行记录）只过了 typecheck 与构建。
2. **真实子任务未跑**：验收验的是「工具会不会被正确裁剪、递归守卫是否生效、记录端点是否接收」，
   没有真的派一个子代理去读文件——那需要模型与凭据，属于人机联调。
3. **审计写盘**：`onRecord` 由主进程写 `audit.jsonl`，本次没在真实工作区里验证文件内容。
4. 运行记录只留最近 **100** 条，且不存结果正文（只存字符数）。
5. 项目子代理与技能共用「信任本项目」开关，不能分别授权。

## 4. 发布清单

- [x] `CHANGELOG.md` 0.8.7 段
- [x] `docs/release-notes-0.8.7.md`
- [x] 版本号 0.8.7
- [x] 12 个内置随包（`resources/builtin-agents`，`extraResources` 已配）
- [x] 安装包 + SHA-256
- [x] tag `v0.8.7` + push
- [x] GitHub Release：https://github.com/sumeiyuya/oh-my-coding-pi/releases/tag/v0.8.7
- [ ] 四模式截图

安装包（本地构建，未签名）：

| 项 | 值 |
|---|---|
| 文件 | `apps/desktop/release-0.8.7/oh my coding pi Setup 0.8.7.exe` |
| 大小 | 141,133,961 字节 |
| SHA-256 | `4847a02e832564182171ff6d1fb55f22f63e9e2bbb4077ed3bd59faf467fb931` |
| 随包资源 | `builtin-agents/` 12 个名册、`builtin-skills/` 20 个技能（已核对） |

**没有**执行：在干净机器上装一遍、四模式截图、真实派一次子任务。

## 5. 怎么复跑

```bash
node scripts/m6-acceptance.mjs
node --test apps/desktop/test/agent-center.test.ts packages/subagent-ext/test/agents.test.ts
node scripts/check-test-inventory.mjs
```
