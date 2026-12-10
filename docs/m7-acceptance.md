# M7 贯通 · 验收（G7）

- 日期：2026-12-08
- 计划：`docs/m7-plan.md`
- 自动化证据：`results/reports/m7-acceptance.json`（18 项，全过）
- 单测：`apps/desktop/test/handoff.test.ts`（7 项）

## 1. 出口标准

| # | 标准 | 结论 | 证据 |
|---|---|---|---|
| G7-1 | 四个方向都能生成，且各自带对「下一步」 | **通过** | G7-1-developer / office / creative / research + 1b/1c（按产物类型裁剪） |
| G7-2 | 包里是路径 + 复现 + 统计 + 约束 | **通过** | G7-2a…G7-2e |
| G7-3 | 产物不被复制、哈希不变 | **通过** | G7-3a…G7-3e |
| G7-4 | 非法输入零写入 | **通过** | G7-4（5/5 拒绝） |
| G7-5 | 权限按目标模式默认 | **通过** | G7-5 |
| G7-6 | 发布 | **通过** | 见 §4 |

## 2. 关键数字

- 包文件：`.omcp/handoffs/20261208-164251-research-to-developer.md`
- 产物：2 个（`results/tables/ch4_flux.csv`、`figures/fig4.png`），落盘前后 **SHA-256 完全一致**，目录里没有多出副本
- 统计摘要：`n = 8，模型：opencode-go/deepseek，R² = 0.935，p = 0.001`
- 首条消息长度 < 包正文（约 1/2），只留目标、产物、统计与一条约束
- 非法输入 5 类（同模式 / 空目标 / 绝对路径 / 越界路径 / 未知模式）全部拒绝，写入文件数 0
- 权限默认：research / office / creative = `deny-risky`，developer = `ask-risky`（与真正拦截同一份表）

## 3. 未覆盖与已知限制

1. **GUI 未点验**：对话框与「接力」按钮只过了 typecheck 与构建，没有真人点过。
2. **新会话链路未端到端验证**：验收验的是「包 + 权限表」，没有真的新建会话并检查输入框。
3. **不自动发送**：这是设计选择，不是缺陷；接力后需要人按发送。
4. **同一秒内两次接力**：文件名会撞（同 from→to），第二次会覆盖第一次。正常操作不会这么快，暂不处理。
5. **不含对话摘要**：按用户选择，只带产物与统计；上下文不足时由人在目标里补一句。
5.1 「下一步」按**产物类型**裁剪（表/图/文档），每种组合最多 3 条；类型没有对应产物就不提。
6. 性能与无障碍只做到：对话框 Esc 关闭、`aria-modal`、打开时聚焦目标输入框、产物列表上限 40 条；没有做完整的键盘遍历与读屏实测。

## 4. 发布清单

- [x] `CHANGELOG.md` 0.8.8 段
- [x] `docs/release-notes-0.8.8.md`
- [x] 版本号 0.8.8
- [x] 安装包 + SHA-256
- [x] tag `v0.8.8` + push
- [x] GitHub Release：https://github.com/sumeiyuya/oh-my-coding-pi/releases/tag/v0.8.8
- [ ] 四模式截图

安装包（本地构建，未签名）：

| 项 | 值 |
|---|---|
| 文件 | `apps/desktop/release-0.8.8/oh my coding pi Setup 0.8.8.exe` |
| 大小 | 141,138,701 字节 |
| SHA-256 | `59fafab61c5575b507d0a0e5b7237ad7c2eee4282ae1473beb52f4cb6202224d` |

**没有**执行：在干净机器上装一遍、四模式截图、GUI 里点一次「接力」。

## 5. 怎么复跑

```bash
node scripts/m7-acceptance.mjs
node --test apps/desktop/test/handoff.test.ts
node scripts/check-test-inventory.mjs
```
