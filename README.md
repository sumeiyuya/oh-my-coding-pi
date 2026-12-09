# oh-my-coding-pi

Windows 桌面科研分析工具：**一个窗口做完「读数据 → 统计与建模 → 出图 → 写结果」**。
内置 **pi** 负责模型与工具循环，本项目提供 Electron 外壳、Python/R 常驻内核、四模式界面、技能中心、权限门与审计。

> ### 开始之前必读
>
> 1. **权限不是安全边界。** 应用与 pi 以你的用户权限在本机直跑，没有沙箱；审批门用于防误操作，挡不住恶意程序，也能被同用户进程绕过（ADR-004）。
> 2. **数据会离开本机。** 对话内容、工具读取到的文件内容、`run_code` 的代码与输出都会发送给你配置的模型 provider。不要用它处理未发表数据，除非你接受这一点。
> 3. **pi 已内置，只需配好凭据。** 安装包自带 pi 1.5.2，不需要预装 `pi` 或 Node；模型凭据仍要你自己提供（`~/.pi/agent/auth.json`，与系统 pi 共用）。
>
> 完整边界见 [`docs/known-limits.md`](docs/known-limits.md)；安全问题见 [`SECURITY.md`](SECURITY.md)。

## 当前版本

- 版本：**0.8.8**（2026-12-08）
- 安装包：[Release v0.8.7](https://github.com/sumeiyuya/oh-my-coding-pi/releases/tag/v0.8.8) —— `oh.my.coding.pi.Setup.0.8.8.exe` + `SHA256SUMS.txt`
- 发布说明：[`docs/release-notes-0.8.6.md`](docs/release-notes-0.8.6.md) · 变更日志：[`CHANGELOG.md`](CHANGELOG.md)
- 平台：Windows 10/11 x64（按当前用户安装，不需要管理员）；安装包未签名

## 四种模式，四套默认值

模式不是四个应用，而是四条工作流的默认值：外观、默认右坞、输入区快捷入口、新会话的权限档。
**切换只改默认值**：不切换已有会话、不重启内核、不改当前会话权限。

| 模式 | 右坞面板 | 输入区快捷入口 | 新会话默认权限 |
|---|---|---|---|
| **科研** Lab | 文件 / 数据 / 文献 / 笔记本 / 产物 / 运行 / 技能 | py · R · 数据 · 引用 · 出图 · 图注 | 自动拦截 |
| **开发** Forge | 文件 / 变更 / 日志 / 运行 / 产物 / 笔记本 / 技能 | @文件 · 终端 · 运行 · 测试 | 请求批准 |
| **办公** Desk | 文件 / 文档 / 任务 / 日程 / 数据 / 产物 / 技能 | 文档 · 表格 · 邮件 · 语音 | 自动拦截 |
| **创作** Muse | 素材 / 画布 / 草稿 / 快照 / 产物 / 文件 / 技能 | 图片 · 画布 · 语音 · 引用 | 自动拦截 |

`Ctrl/⌘ + 1..4` 切换；四套配色（静墨留白 / 驾驶舱 / 暖纸 / 深空玻璃）与模式解耦，可钉死任意一套。
细节见 [`docs/modes.md`](docs/modes.md)。

## 功能

### 对话与执行

- **常驻内核**：Python / R 各一个内核跟着会话走，这一轮读进来的数据框下一轮还在；串行执行队列、变量面板，图片自动落 `figures/`。
- **笔记本**：cell 执行与输出、语言切换；只读模式下可配置是否允许执行。
- **流式与排队**：工具调用按连续段折叠成组，左边参数右边结果，产出里的图片直接渲染缩略图；运行中可排队或立刻转向。
- **会话**：标签=会话、进程=可回收的槽；切走不停、满员挂起最久未用、切回自动 resume；会话树与 fork。
- **子任务**：`subagent` 单发 / 并行（≤8，同时 ≤4）/ 串行链；跨进程并发闸，领不到名额会明确拒绝。
- **上传**：输入框 `＋` 上传文件 / 图片 / 数据；工作区内直接引用，工作区外复制到 `.omcp/uploads`。

### 科研模式

- **数据面板**：列出工作区表格，给出每列类型、缺失率、唯一值数与描述统计，可切原始表格；列统计一键导出数据字典。
- **文献面板**：内嵌渲染 `literature/` 下的 PDF（pdfjs，中文 cMap），Markdown 笔记带 DOI 跳转。
- **产物账本**：工具产出的图/表/文档自动记账；每条带**复现信息**（模型、权限档、内核、时间），点开可核对当时依据。
- **图表与图注**：工具结果里的工作区图片渲染成缩略图；「图注」一键把中英双语图注要求插进输入框，自动带上最近一张图的路径、n、模型与 R²。
- **会话摘要卡**：从最近一次 `run_code` 输出里抄出模型、样本量、R²、p；抽不到就明说，不猜数字。
- **分析路线与方案门**：路线记录在会话元数据里；`.omcp/plans/` 未批准时非只读工具一律拒绝。

### 开发模式

- **只读 git**：分支、ahead/behind、工作树变更；子命令白名单、15 秒超时、4 MB 输出上限，不走 shell。
- **diff 与测试**：增绿删红、hunk 行号按 `@@` 推算；认 `node --test` / vitest / jest / pytest 四种测试汇总，认不出就写「未识别」。
- **运行日志**：本次会话工具调用倒序，`path:line` 可点跳转并高亮。
- **草稿不执行**：提交信息与 PR 草稿按变更形态生成文本，**不执行任何 git 写操作**。
- **工作区免询问**：显式开关，等效完全访问但只限本工作区，可随时关。

### 办公模式

- **文档卡**：模型用 `omcp:doc` 围栏输出文档，界面渲染成卡片；结构不对就把原文当代码块显示，不吞内容。
- **导出**：docx（`docx` 包）与 PDF（Chromium `printToPDF`），中文正常、表格不跨页断开。
- **文档面板**：`results/reports/` 下最近 10 个文档；`.omcp/templates/` 模板一键复制。
- **任务与日程**：`.omcp/tasks.json`（原子写、`.bak`、上限 500）；ICS 只读导入，只认 `VEVENT`，`RRULE` 不展开。
- **邮件草稿**：生成 `.eml`（中文主题 RFC 2047 编码），**不接 SMTP、不发送**。

### 创作模式

- **素材库**：扫 `figures/` `results/` `data/processed/` 的图片，网格缩略图、目录筛选、文件名过滤；超 64 MB 标 `too-large`，坏图仍列出。
- **画布 v1（拼版）**：图片层 + 文字层，拖拽/缩放/层级/对齐，30 步撤销；900 ms 自动存 `.omcp/canvas/`；导出 **PNG**（像素 = 声明尺寸）与 **PDF**（页面 = 画布尺寸）。
- **草稿与变体**：`omcp:draft` 围栏 → `.omcp/drafts/<slug>/v<n>.md`，同 slug 不覆盖；两版**并排 diff**；「采用」写 `results/drafts/`，旧稿转 `.bak`。
- **工作区快照**：清单 + SHA-256 + 内容副本写 `.omcp/snapshots/`，与上一份比出 `+新增/~修改/−删除`；**只能恢复到不存在的新目录**，原工作区零改动。

### 技能中心（0.8.6 新增）

- **三种来源**：本项目 `.agents/skills/`、用户级 `~/.agents/skills/`、随包只读 `builtin-skills/<mode>/`。
  同名优先级 **项目 > 用户 > 内置**，被覆盖的仍然列出。
- **按模式加载**：pi 启动用 `--no-skills --skill <dir>…`，开发技能不会出现在科研会话里；
  项目/用户级技能用 frontmatter 的 `modes:` 指定（缺省 = 全模式）；未信任本项目时项目技能一个都不加载。
- **内置 20 个**：科研 6（描述统计 / 混合模型 / 排序与 PERMANOVA / 投稿图 / 双语图注 / 文献推荐）、
  开发 4（提交信息 / 自查 / 测试缺口 / 发布说明）、办公 5（周报 / 纪要 / 邮件 / docx / 提纲）、
  创作 5（拼版 / 配色 / 替代文本 / 文案变体 / 快照说明）。
- **编辑器**：`name` / `description` / `modes` 结构化字段 + 正文，实时校验；内置只读，可「另存为项目技能」。
- **导入导出**：普通目录；导入先预览校验与文件数，同名不覆盖；导出整份目录（含 `scripts/`、`references/`）。

### 子代理中心（0.8.7 新增）

- **三来源名册**：内置（每模式 3 个，共 12）/ 项目 `.omcp/agents/` / 用户 `%APPDATA%/omcp/agents/`；
  同名优先级 **项目 > 用户 > 内置**。
- **按模式**：内置按目录包分模式，项目/用户按 `modes:`；未信任本项目时项目子代理不加载。
- **工具不超父级**：子代理工具 = 名册声明 ∩ 父会话激活工具；非「完全访问」档只给只读工具，
  被裁掉的在运行记录里写明——子进程没有审批通道，不能成为绕过审批的后门。
- **递归一层**：子进程带 `OMCP_SUBAGENT_DEPTH=1`，扩展不注册 `subagent`，子代理拿不到再派的工具。
- **运行记录**：每次子任务写一条审计（耗时、轮数、成本、被裁工具），面板留最近 100 条。

### 跨模式接力（0.8.8 新增）

- **一份接力包**：写进 `.omcp/handoffs/`，内容只有四样——目标、产物清单（含模型/权限档/内核）、
  统计摘要（n、R²、p）、三条约束（不重跑上游、不复制文件、缺口径先说明）。
- **不复制、不搬对话**：只写工作区相对路径；文件哈希与目录在验收里核对过，一个字节都没动。
- **新会话接力**：切到目标模式 → 新建会话（权限按目标模式默认）→ 首条消息填进输入框，**不自动发送**。
- 每个目标模式带一句具体的「下一步」：开发=封脚本、办公=写报告、创作=拼版、科研=核对口径。

### 权限、审计与诊断

- **三档权限**：自动拦截 `deny-risky` / 请求批准 `ask-risky`（默认）/ 完全访问 `allow-all`。
- **只读策略**：`read / grep / find / ls / glob` 放行，`run_code` 直接拒；审批超时（默认 120 秒）按拒绝处理。
- **审计**：工作区 `.omcp/logs/audit.jsonl`；应用错误 `%APPDATA%\oh-my-coding-pi\logs\app.jsonl`；审计可查询、可导出。
- **诊断**：回合级 `perf.jsonl`、错误分类、诊断包导出、内部自检模式。

### 模型与 MCP

- **模型注册表**：provider / 模型列表、发送前预检（凭据 / 地址 / 模型是否存在）、连接信息确认，密钥进本机安全存储。
- **图片**：纯文本模型可开启「图片转述」走独立视觉端点；不开就把图作为附件随消息发送（若模型支持）。
- **MCP**：本地/远程服务器管理、密钥安全存储、状态检查与 OAuth 登录、只读工具与审批适配。

## 安装

1. 从 [Release v0.8.7](https://github.com/sumeiyuya/oh-my-coding-pi/releases/tag/v0.8.8) 下载 `oh.my.coding.pi.Setup.0.8.8.exe` 与 `SHA256SUMS.txt`。
2. 双击安装；默认装到 `%LOCALAPPDATA%\Programs\oh my coding pi\`。
3. 静默安装（PowerShell）：

```powershell
Start-Process "oh my coding pi Setup 0.8.8.exe" -ArgumentList "/S" -Wait
# 指定目录：/D 必须放最后，且不能加引号
Start-Process "oh my coding pi Setup 0.8.8.exe" -ArgumentList '/S', '/D=C:\Tools\oh my coding pi' -Wait
```

> 不要在 Git Bash 里直接传 `/S`，MSYS 会把它当路径。用 PowerShell。
> 安装包未签名，SmartScreen 可能提示“未知发布者”。

## 首次使用

1. **准备凭据**：应用与系统 pi 默认共用 `~/.pi/agent/auth.json`；也可在「设置 → 模型注册表」添加 provider 与密钥。
2. **启动**：首次启动 pi 要加载扩展，界面显示“pi 正在启动…”并禁用发送；就绪后自动恢复。
3. **打开工作区**：自动创建标准科研目录（`data/raw`、`data/processed`、`analysis/scripts`、`results/`、`figures/`）与 `.omcp/`。
4. **选模型并发送**：发送前做本地预检，不联网验证密钥有效性。

可选环境变量（开发/诊断用）：

| 变量 | 作用 |
|---|---|
| `PI_PROVIDER` / `PI_MODEL` | 覆盖默认 provider / 模型 |
| `OMCP_PERF_TRACE=0` | 关闭回合时序写盘 |
| `OMCP_EVENT_PUMP=0` | 关闭事件合并，退回逐条转发 |
| `OMCP_MAX_RUNTIMES` | 最多同时保留的 runtime 数（1–4，默认 2） |
| `OMCP_RUNTIME_IDLE_MINUTES` | 后台 runtime 空闲多少分钟后停 pi（默认 30） |
| `OMCP_KERNEL_PREWARM=python\|r` | 打开工作区后预热对应内核 |
| `P1_SELFTEST=1` | 内部自检，正常使用不要设置 |

## 数据出站

应用联网只发生在调用模型、检查更新（可选）与图片转述（可选）时。

| 会发送 | 不会发送 |
|---|---|
| 你的对话消息 | `auth.json` 里的密钥（pi 自己用） |
| 模型主动通过工具读取的文件内容 | 授权文件、审计日志 |
| `run_code` 的代码、stdout/stderr 与图片（作为上下文回传） | 工作区里未被工具读取的文件 |
| 图片转述开启时，图片会发往你配置的视觉端点 | 应用没有遥测、没有账号体系 |

## 目录

```
apps/
  desktop/          # Electron 主进程（pi 监督、权限、审计、内核、打包）
  renderer/         # React UI（对话 / 笔记本 / 四模式面板 / 技能中心）
packages/
  shared/           # 协议、类型、策略引擎（纯函数）
  science-ext/      # run_code 扩展
  permission-ext/   # 工具调用审批钩子
  plugin-ext/       # 插件：浏览器、记忆等
  kernel-sidecar/   # Python/R 内核桥（jupyter_client + ZMQ）
vendor/             # 内置 pi（不入库）
apps/desktop/resources/builtin-skills/   # 20 个内置技能（随包只读）
docs/               # 范围、权限、内核、验收、决策、发布说明
scripts/            # CI、安装包、验收脚本
```

## 开发

```bash
pnpm install
pnpm approve-builds --all   # 首次安装若提示 ERR_PNPM_IGNORED_BUILDS
pnpm typecheck
pnpm build
pnpm dev
```

测试与 CI：

```powershell
# 全量：install → typecheck → 单测 → 契约 schema → 扩展 typecheck → build
powershell -File scripts/ci.ps1

# M4 / M5 验收（临时 fixture，不碰真实项目）
node scripts/m4-acceptance.mjs
node scripts/m4-acceptance-electron.mjs
node scripts/m5-acceptance.mjs
node scripts/m6-acceptance.mjs
node scripts/m7-acceptance.mjs
```

打包（Windows 安装包）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1
powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1 -Sign
```

发布流程：改版本号 → 更新 `CHANGELOG.md` 与 `docs/release-notes-<版本>.md` → 构建并记录 SHA-256 →
提交、打附注标签 `v<版本>` → `git push origin main --tags` → `gh release create v<版本> <安装包> <SHA256SUMS.txt> --notes-file …`。

## 文档

| 主题 | 文档 |
|---|---|
| 安装与运行 | [`docs/installation.md`](docs/installation.md) |
| 四种模式 | [`docs/modes.md`](docs/modes.md) |
| 技能中心 | [`docs/skills.md`](docs/skills.md) |
| 权限、审批、审计 | [`docs/permissions.md`](docs/permissions.md) · [`docs/p3-bypass-drill.md`](docs/p3-bypass-drill.md) |
| 内核（Python / R） | [`docs/r-kernel.md`](docs/r-kernel.md) |
| 验收记录 | [`docs/m4-acceptance.md`](docs/m4-acceptance.md) · [`docs/m5-acceptance.md`](docs/m5-acceptance.md) · [`docs/m6-acceptance.md`](docs/m6-acceptance.md) · [`docs/m7-acceptance.md`](docs/m7-acceptance.md) |
| 里程碑计划 | [`docs/m4-plan.md`](docs/m4-plan.md) · [`docs/m5-plan.md`](docs/m5-plan.md) · [`docs/m6-plan.md`](docs/m6-plan.md) · [`docs/m7-plan.md`](docs/m7-plan.md) |
| 已知限制 | [`docs/known-limits.md`](docs/known-limits.md) |
| 决策记录 | [`docs/decisions.md`](docs/decisions.md) |
| 第三方与许可 | [`docs/third-party.md`](docs/third-party.md) |

## 已知限制（摘要）

- 没有沙箱/容器；权限门不是安全边界。
- 安装包未签名；更新检查只支持公开仓库，且没有自动更新。
- 一个应用实例只有一个当前工作区；会话目录在工作区 `.omcp/sessions`，换机器需手动带走。
- 笔记本只保存 cell 代码，输出不落盘，重开需重跑。
- 审批超时按拒绝；长时间任务在用户离开时会被挡住。
- 画布 v1 只做拼版（图片 + 文字层），无自由绘制；PNG 在非 100% 缩放下会重采样回声明尺寸。
- 快照只能恢复到新目录，不做原地回滚；内置技能只读，改动需另存为项目技能。
- 技能与子代理不做在线安装，也不联网校验来源。

完整列表见 [`docs/known-limits.md`](docs/known-limits.md)。

## 许可

本项目 MIT，见 [`LICENSE`](LICENSE)。内置 pi 及其第三方组件遵循各自许可，
见 [`docs/third-party.md`](docs/third-party.md) 与安装包内 `NOTICE-pi.md` / `LICENSES-pi.md`。
