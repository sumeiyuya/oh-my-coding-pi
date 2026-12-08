# M5 · 技能中心（0.9.0）

- 版本：M5，目标版本 0.8.6（roadmap 原写 0.9.0，发布时按用户指定改为 0.8.6）
- 日期：2026-12-08
- 上游：`docs/product-overview.md` §4.7（技能中心：每个模式一套技能包，只加载当前模式可见的那些）
- 现状：`docs/skills.md` 是 P5.1（0.5.0）的工作区级实现——扫描 `.agents/skills/`、读、启停、新建；无用户级、无内置、无编辑、无导入导出。

## 1. 已定决策

| 决策点 | 取值 | 说明 |
|---|---|---|
| 20 个内置 | **只读随包** | `resources/builtin-skills/<mode>/<name>/SKILL.md`；启用时用 pi 的 `--skill <dir>` 显式加载，不复制进工作区 |
| 导入导出 | **普通目录** | 导出=复制目录到用户选的位置；导入=选目录 → 预览（正文 + 校验 + 文件数）→ 确认后才拷贝 |
| 编辑器 | **源码 + 结构化字段** | 顶部 `name` / `description` / `modes` 三个字段，正文等宽文本域，实时校验，保存后按需重启 pi |

## 2. 协议（`skill-spec.ts`）

沿用 Agent Skills 规范（pi 的 `docs/skills.md`），只多一个可选字段：

```markdown
---
name: mixed-model
description: 拟合混合模型并给诊断。用户说“重复测量”“随机效应”时使用。
modes: research
---

# 混合模型
…
```

- `name`：`^[a-z0-9-]{1,64}$`，必须与目录名一致（不一致记 **error**）；
- `description`：必填，≤ 1024；
- `modes`：逗号或方括号列表，取值 `research|developer|office|creative`；**缺省 = 全模式**（保证老技能行为不变）；
- 其他 frontmatter 字段原样保留但不解释；
- 问题分两级：`errors[]`（不可用）与 `warnings[]`（可用但提示）。

## 3. 来源与优先级

| 来源 | 位置 | 可写 | 生效条件 |
|---|---|---|---|
| `builtin` | `resources/builtin-skills/<mode>/<name>/` | 否 | 状态里启用 + 命中当前模式 |
| `project` | `<workspace>/.agents/skills/<name>/` | 是 | **信任本项目** 且启用 |
| `user` | `%USERPROFILE%\.agents\skills\<name>/` | 是 | 启用 |

重名时优先级 `project > user > builtin`，被遮蔽的条目仍在列表里显示为「被覆盖」。

## 4. 按模式加载（`skills-for-mode.ts`）

pi 启动参数改为：

```
--no-skills --skill <dir1> --skill <dir2> …
```

- `--no-skills` 关掉自动发现，避免用户目录里的技能绕过模式过滤；
- 只有 `builtin` 的 mode 来自目录包，`project` / `user` 的 mode 来自 frontmatter（缺省全模式）；
- `trustProject=false` 时**不传**任何 project 技能（ADR-036 不变）；
- 开关在设置里：`skills.manage`（默认开）。关掉就回到 M4 行为（pi 自己发现）。

切换模式时：若技能集变化且当前没有在跑，重启 pi；**正在跑就等到下次启动**，不打断。

## 5. 任务表

| id | 主题 | 产物 | 依赖 |
|---|---|---|---|
| M5-01 | 协议与校验 | `skill-spec.ts` + 测试 | — |
| M5-02 | 多来源扫描 | `skill-index.ts`（builtin/project/user、优先级、遮蔽） + 测试 | M5-01 |
| M5-03 | 启用状态 | `skill-state.ts`（`userData/skills-state.json`，原子写） + 测试 | — |
| M5-04 | 按模式选技能 | `skills-for-mode.ts` + 测试 | M5-02/03 |
| M5-05 | pi 启动接线 | `supervisor.setSkillPaths()`、`--no-skills`、设置开关 | M5-04 |
| M5-06 | 技能中心面板 | `SkillsPane.tsx`（右坞，四模式共享）：来源徽标、校验红点、启停、模式开关 | M5-02/03 |
| M5-07 | 编辑器 | 源码 + 结构化字段 + 实时校验 + 保存（builtin 只读 → 「另存为项目技能」） | M5-06 |
| M5-08 | 新建与模板 | 四类模板（分析 / 代码 / 办公 / 创作），slug 校验 | M5-07 |
| M5-09 | 导入 | 选目录 → 预览（校验 + 正文 + 文件清单）→ 确认后拷入项目级 | M5-02 |
| M5-10 | 导出 | 选目标目录 → 复制技能目录（含 scripts / references / assets） | M5-02 |
| M5-11 | 20 个内置 | research 6 / developer 4 / office 5 / creative 5，随包只读 | M5-01 |
| M5-12 | G5 验收与发布 | 验收脚本、`m5-acceptance.md`、release notes、0.9.0 | 全部 |

## 6. 20 个内置技能

| 模式 | 技能 |
|---|---|
| research（6） | `describe-stats`、`mixed-model`、`ordination-nmds`、`fig-pub`、`caption-bilingual`、`literature-share` |
| developer（4） | `commit-message`、`code-review`、`test-gap`、`release-notes` |
| office（5） | `weekly-report`、`meeting-notes`、`mail-draft`、`docx-format`、`slides-outline` |
| creative（5） | `figure-layout`、`palette-pick`、`alt-text`、`draft-variants`、`snapshot-note` |

正文写**本项目真实约定**（目录落位、FDR、效应量、双语图注、只读 git、`.eml` 不发送），不写空话。

## 7. 落位

```
apps/desktop/resources/builtin-skills/
├── research/<name>/SKILL.md
├── developer/<name>/SKILL.md
├── office/<name>/SKILL.md
└── creative/<name>/SKILL.md

<workspace>/.agents/skills/<name>/SKILL.md        # 项目级（可写）
%USERPROFILE%\.agents\skills\<name>\SKILL.md      # 用户级（可写）
%APPDATA%\omcp\skills-state.json                   # 启用状态（全局）
```

## 8. 不做

- 在线技能市场 / 联网安装（`docs/skills.md` §5 的立场不变）；
- 技能里放可执行脚本的自动执行（脚本仍走审批门）；
- 富文本编辑、WYSIWYG；
- 技能版本管理 / 依赖解析。

## 9. G5 出口标准（草案，M5-12 定稿）

| # | 标准 |
|---|---|
| G5-1 | 三种来源都能列出、标出来源、显示校验问题 |
| G5-2 | 按模式过滤：同一工作区切到创作模式，pi 启动参数里只含 creative 包 + 项目的全模式技能 |
| G5-3 | 编辑器：改 description、加 modes、保存后列表立即刷新，非法值给 error 而不是写坏文件 |
| G5-4 | 导入：非法技能（缺 description）在预览阶段被拒，工作区零写入 |
| G5-5 | 导出：导出再导入回来，名称/正文/`modes` 一致 |
| G5-6 | 20 个内置全部通过校验，且只在各自模式出现 |
| G5-7 | 发布：0.9.0 tag、安装包、许可清单 |
