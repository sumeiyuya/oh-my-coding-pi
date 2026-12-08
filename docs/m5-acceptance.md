# M5 技能中心 · 验收（G5）

- 版本：0.8.6
- 日期：2026-12-08
- 计划：`docs/m5-plan.md`
- 自动化证据：`results/reports/m5-acceptance.json`（23 项，全过）
- 单测：`skill-center.test.ts`（18 项）、`skills-client.test.ts`（7 项）

## 1. 出口标准

| # | 标准 | 结论 | 证据 |
|---|---|---|---|
| G5-1 | 三种来源都能列出、标出来源、显示校验问题 | **通过**（逻辑层） | G5-1a + 列表字段 |
| G5-2 | 按模式过滤：切到创作模式只有 creative 包 | **通过** | G5-2a…G5-2e |
| G5-3 | 编辑器：改 description/modes 能读回，非法值给 error 不写坏文件 | **通过** | G5-3a…G5-3g |
| G5-4 | 导入：非法技能在预览阶段被拒，工作区零写入 | **通过** | G5-4a…G5-4e |
| G5-5 | 导出再导入回来，名称/正文/modes 一致 | **通过** | G5-5a…G5-5c |
| G5-6 | 20 个内置全部通过校验，只在各自模式出现 | **通过** | G5-6a…G5-6c |
| G5-7 | 发布：tag、安装包、许可清单 | **待发布** | 见 §4 |

## 2. 关键数字

- 内置技能 **20** 个：research 6 / developer 4 / office 5 / creative 5，**0 条校验错误、0 条警告**
- 科研模式加载集：6 个内置（`caption-bilingual`、`describe-stats`、`fig-pub`、`literature-share`、`mixed-model`、`ordination-nmds`）
- 创作模式加载集：5 个内置（`alt-text`、`draft-variants`、`figure-layout`、`palette-pick`、`snapshot-note`）
- 项目级同名技能覆盖内置：`project` 生效、内置标「被覆盖」，且**不进**加载集
- 未信任本项目：项目技能加载数 **0**
- 导入：2 个候选里 1 个非法 → 只导入合法的那 1 个；同名再导入被拒
- 编辑：内置技能保存被拒（提示另存为项目技能）；非法 `name` 被拒

## 3. 已知限制与未覆盖项

1. **GUI 未点验**：技能中心的列表/编辑器/导入预览只过了 typecheck 与构建，没有真人点过。
2. **pi 是否真的只加载了这些**：验收验的是「我们传给 pi 的 `--skill` 清单」，
   没有在真实会话里核对 pi 的系统提示词里出现了哪几个技能名。
   验证方法（待做）：开一个科研模式会话，让它 `use_skill` 一个开发技能，应当找不到。
3. **切换模式会重启 pi**：技能索引只在启动时读；若集合真的变了且当前没在流式回复，会重启对话进程
   （Python/R 内核不受影响）。正在流式回复时延后到下次启动。
4. **改名必须走「另存为」**：编辑器里改 `name` 会让目录名与 frontmatter 不一致，直接拒绝。
5. **内置技能只读**：要改只能「另存为项目技能」，之后升级不会跟随更新。
6. **没有联网安装**：`docs/skills.md` §5 的立场不变。

## 4. 发布清单

- [x] `CHANGELOG.md` 0.8.6 段
- [x] `docs/release-notes-0.8.6.md`
- [x] 版本号 0.8.6
- [x] 20 个内置随包（`apps/desktop/resources/builtin-skills`，`extraResources` 已配）
- [x] 安装包 + SHA-256
- [x] tag `v0.8.6` + push
- [x] GitHub Release：https://github.com/sumeiyuya/oh-my-coding-pi/releases/tag/v0.8.6
- [ ] 四模式截图

安装包（本地构建，未签名）：

| 项 | 值 |
|---|---|
| 文件 | `apps/desktop/release-0.8.6/oh my coding pi Setup 0.8.6.exe` |
| 大小 | 141,120,147 字节 |
| SHA-256 | `2c8fb63784256078826c7eb5c17398b703ee98d2931ff66a30e5b9aff00f9ac0` |
| 随包内置技能 | `resources/builtin-skills/` 下 20 个 SKILL.md（已核对） |

**没有**执行：在干净机器上装一遍、四模式截图、在真实 pi 会话里核对注入的技能索引。

## 5. 怎么复跑

```bash
node scripts/m5-acceptance.mjs
node --test apps/desktop/test/skill-center.test.ts apps/renderer/test/skills-client.test.ts
node scripts/check-test-inventory.mjs
```
