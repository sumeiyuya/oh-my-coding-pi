# M6 · 子代理中心（0.8.7）

- 版本：M6，目标版本 0.8.7（roadmap 原写 0.9.1，发布时按用户指定改为 0.8.7）
- 日期：2026-12-08
- 上游：`docs/product-overview.md` §4.8
- 现状：`packages/subagent-ext` 已有 `subagent` 工具（single / parallel ≤8 / chain）、只读档下的工具裁剪、
  子进程 10 分钟墙钟与 50 KB 输出上限、主进程的全局并发闸 `subagent-gate.ts`。
  **没有**名册中心、没有内置子代理、没有按模式、没有运行审计、递归只靠「子进程不带扩展」。

## 1. 范围

| 决策 | 取值 |
|---|---|
| 名册来源 | 内置（随包，每模式 3 个）/ 项目（`.omcp/agents/*.md`）/ 用户（`%APPDATA%/omcp/agents/*.md`） |
| 优先级 | 项目 > 用户 > 内置（同名覆盖，被覆盖的仍列出） |
| 按模式 | 内置按目录包分模式；项目/用户按 frontmatter `modes:`（缺省 = 全模式） |
| 工具交集 | 子代理工具 = 名册声明 ∩ 父会话可用工具；父会话非 `allow-all` 时只给只读工具 |
| 递归 | 硬上限 **1 层**：子进程带 `OMCP_SUBAGENT_DEPTH=1`，扩展见到 >0 就不注册工具 |
| 审计 | 每次子任务一条记录：agent、任务摘要、耗时、轮数、成本、被裁工具、结果长度；写 `.omcp/logs/audit.jsonl` 并在面板留最近 100 条 |
| 不做 | 在线安装、子代理再派子代理、跨工作区共享名册、自动重试失败任务 |

## 2. 协议（`agent-spec.ts`）

```markdown
---
name: code-reviewer
description: 审一个 diff 的正确性与边界。用户说“审一下”“review”时使用。
tools: read, grep, find
model: inherit
modes: developer
---

你是代码审查者。只报有证据的问题，给出文件:行号与修法。
```

- `name`：`^[a-z0-9-]{1,64}$`，必须与文件名（去 `.md`）一致；
- `description`：必填，≤ 512；
- `tools`：逗号分隔；缺省 = 只读集；
- `model`：`inherit`（默认，沿用父会话）或 `provider/model`；
- `modes`：逗号或方括号；缺省 = 全模式；
- 正文 = 子代理的 system prompt，**必填**（空正文等于没有职责说明）。
- 校验分 `errors`（不可用）与 `warnings`（可用但提示）。

## 3. 位置

```
<app>/resources/builtin-agents/<mode>/<name>.md      # 内置，只读
<workspace>/.omcp/agents/<name>.md                   # 项目级，可写
%APPDATA%/omcp/agents/<name>.md                      # 用户级，可写
.omcp/logs/audit.jsonl                               # 审计（append）
```

## 4. 任务表

| id | 主题 | 产物 | 依赖 |
|---|---|---|---|
| M6-01 | 协议与校验 | `agent-spec.ts` + 测试 | — |
| M6-02 | 多来源扫描 | `agent-index.ts`（内置/项目/用户、优先级、遮蔽）+ 测试 | M6-01 |
| M6-03 | 按模式选 | `agents-for-mode.ts` + 测试 | M6-02 |
| M6-04 | 工具交集 | `toolsForAgent()`：声明 ∩ 父可用；只读档收窄 | M6-03 |
| M6-05 | 递归上限 | 子进程 `OMCP_SUBAGENT_DEPTH=1`；扩展 depth>0 不注册 | — |
| M6-06 | 运行审计 | gate `POST /subagent/record` + 主进程写审计 + 最近 100 条 | — |
| M6-07 | 名册面板 | `AgentsPane.tsx`：来源分组、模式、工具集、校验、启停 | M6-02 |
| M6-08 | 编辑器 | name/description/tools/model/modes + system prompt，保存留 `.bak` | M6-07 |
| M6-09 | 内置 12 个 | 科研 3 / 开发 3 / 办公 3 / 创作 3 | M6-01 |
| M6-10 | 运行记录 | 面板下半部分：最近子任务（成功/失败、耗时、成本、被裁工具） | M6-06 |
| M6-11 | 接线 | 右坞 `agents` 页签、四模式共享；扩展加内置库与 `OMCP_MODE` | M6-04/05/07 |
| M6-12 | G6 验收与发布 | 验收脚本、`m6-acceptance.md`、release notes、0.8.7 | 全部 |

## 5. 内置 12 个子代理

| 模式 | 子代理 |
|---|---|
| research | `literature-reader`（读文献取证）、`stats-checker`（复核统计口径）、`figure-auditor`（审图件规范） |
| developer | `code-reviewer`（审 diff）、`test-runner`（跑测试并归纳）、`repro-checker`（复现步骤核对） |
| office | `doc-summarizer`（长文压缩）、`meeting-extractor`（纪要→待办）、`mail-reviewer`（邮件措辞与口径） |
| creative | `copy-variants`（文案变体）、`layout-critic`（版式点评）、`caption-polisher`（图注润色） |

全部只读工具集：子代理不改文件、不做决定，只把结论带回来。

## 6. G6 出口标准（草案）

| # | 标准 |
|---|---|
| G6-1 | 三种来源都能列出、标源、显示校验；同名遮蔽可见 |
| G6-2 | 按模式过滤：创作模式只看到 creative 三个 + 全模式的项目代理 |
| G6-3 | 工具交集：父会话「自动拦截」时子代理拿不到 write/bash；`allow-all` 时才按声明给 |
| G6-4 | 递归：子进程里的 `subagent` 工具不可用（depth>0） |
| G6-5 | 审计：一次子任务后 `.omcp/logs/audit.jsonl` 多一条，字段齐全 |
| G6-6 | 12 个内置全部通过校验，且只在各自模式出现 |
| G6-7 | 发布：0.8.7 tag、安装包、许可清单 |
