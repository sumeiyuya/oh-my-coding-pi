# 发布说明 0.8.6

- 日期：2026-12-08
- 安装包：`oh my coding pi Setup 0.8.6.exe`
- 平台：Windows 10/11 x64（按当前用户安装，不需要管理员）
- 上一版：0.8.5（2026-12-08）
- 验收：`docs/m5-acceptance.md`（G5，23 项自动化检查）

## 一句话

0.8.6 把技能从「工作区里的一堆 Markdown」做成了**技能中心**：三种来源、按模式只加载该用的那些、
内置 20 个、能编辑能导入导出——**但依然不联网安装，技能正文永远是你自己 review 过的**。

## 1. 三种来源

| 来源 | 位置 | 可写 | 生效条件 |
|---|---|---|---|
| 本项目 | `<workspace>/.agents/skills/<name>/SKILL.md` | 是 | 信任本项目 + 启用 |
| 用户级 | `%USERPROFILE%\.agents\skills\<name>\` | 是 | 启用 |
| 内置 | 随包 `builtin-skills/<mode>/` | 否 | 启用 + 命中当前模式 |

同名时 **项目 > 用户 > 内置**；被覆盖的条目仍然列出并标「被覆盖」——
你写了个跟内置同名的技能却没生效，这件事必须看得见。

## 2. 按模式只加载该用的

- 内置技能的模式由**目录包**决定（`builtin-skills/research/` 就只在科研模式出现）；
- 项目/用户级技能按 frontmatter 的 `modes:` 决定，**不写就是全模式**（老技能行为不变）；
- 启动 pi 时用 `--no-skills --skill <dir>…`：`--no-skills` 挡住自动发现，
  用户目录里的技能不会绕过模式过滤；
- 未信任本项目时，项目级技能**一个都不加载**（ADR-036 不变）。

切换模式时若技能集真的变了，会重启 pi 的对话进程（Python/R 内核不受影响）；
正在流式回复时延后到下次启动，不打断。

## 3. 内置 20 个

| 模式 | 技能 |
|---|---|
| 科研 6 | `describe-stats` `mixed-model` `ordination-nmds` `fig-pub` `caption-bilingual` `literature-share` |
| 开发 4 | `commit-message` `code-review` `test-gap` `release-notes` |
| 办公 5 | `weekly-report` `meeting-notes` `mail-draft` `docx-format` `slides-outline` |
| 创作 5 | `figure-layout` `palette-pick` `alt-text` `draft-variants` `snapshot-note` |

正文写的是本项目真实约定：目录落位、FDR、效应量、双语图注、只读 git、`.eml` 不发送。

## 4. 编辑器

- 三个结构化字段：`name`（只读，改名要另存为）、`description`、`modes`（勾选）；
- 正文等宽文本域，实时校验（红 = 存不了，黄 = 能存但要注意）；
- 保存前留 `.bak`；内置技能拒绝直接保存，提示「另存为项目技能」；
- 保存/启停后技能集变了会自动让 pi 重新读。

## 5. 导入导出

- **导入**：选目录（技能目录或含多个技能目录的父目录）→ 预览每个技能的校验结果与文件数 →
  确认后才拷进本项目；同名目录已存在就拒绝，**不覆盖**。
- **导出**：选目标目录 → 整份复制（含 `scripts/`、`references/`、`assets/`）。
- 不做 zip，不联网。

## 6. 已知限制

- 内置技能只读，改动只能另存为项目技能，升级不跟随；
- 编辑器不支持改名、不支持富文本预览；
- 技能中心的界面动线没有在真机上点验过（逻辑与构建已验证）；
- 切换模式可能触发 pi 重启（技能索引只在启动时读）；
- 导入只做静态校验（frontmatter/体积/文件数），不审正文内容——**正文是别人的指令，用前自己读一遍**。

## 7. 升级说明

- 覆盖安装即可，数据目录不变；
- 新增文件：`%APPDATA%\omcp\skills-state.json`（启停状态）、`resources/builtin-skills/`（随包只读）；
- 已存在的项目技能文件名/内容不动；行为变化只有一处：默认由技能中心按模式接管加载，
  可在技能面板里关掉「按模式接管技能加载」回到 0.8.x 的「pi 自己发现」。
