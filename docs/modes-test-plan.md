# 模式系统测试计划（M0）

- 版本：M0 模式基座（目标 0.8.0）
- 日期：2026-11-28
- 范围：M0-01 ~ M0-11 的模式类型、registry、令牌、切换器、右坞、chips、权限默认、首次提示
- 状态：单元与 GUI 冒烟已跑；S5 运行态队列需人工补测

---

## 1. 单元与静态检查

CI 入口：`scripts/ci.ps1`。截至本计划，测试文件 **60 个**，全部注册，**495 pass / 0 fail**。

| 测试文件 | 覆盖 |
|---|---|
| `packages/shared/test/modes.test.ts` | 四模式 ID、默认权限、非法值回落、协议版本 |
| `apps/renderer/test/mode-registry.test.ts` | label/en/accent/dockTabs/chips/skillPack；四套差异 |
| `apps/renderer/test/mode-shortcuts.test.ts` | Ctrl/⌘+1..4；方向键/Home/End；Alt/越界拒绝 |
| `apps/renderer/test/mode-tokens.test.ts` | 四个 data-mode 块、23 个令牌、accent 对齐、明暗声明 |
| `apps/renderer/test/theme-mode.test.ts` | auto → 模式默认主题；显式主题原样写入；经典两档仍在 |
| `apps/renderer/test/dock-panels.test.ts` | 核心页签顺序、未知回落、未来面板文案 |
| `apps/renderer/test/ui-state.test.ts` | mode/themeMode 持久化、旧键清理、dock 页签回落、首次提示状态 |
| `apps/desktop/test/permission-resolve.test.ts` | 覆盖 > 模式默认 > 应用默认 |
| `apps/desktop/test/session-meta.test.ts` | mode 写入/读回/非法保留/null 删除 |
| `apps/renderer/test/error-view.test.ts` | 本轮补注册（此前遗漏） |

运行：

```bash
pnpm typecheck
node --test <file>
powershell -ExecutionPolicy Bypass -File scripts/ci.ps1
```

---

## 2. GUI 冒烟

脚本：`scripts/smoke-modes.mjs`，根命令 `pnpm smoke:modes`。

启动隔离 profile（不要用真实 userData）：

```bash
cd apps/desktop
./node_modules/electron/dist/electron.exe . --remote-debugging-port=9333 \
  --user-data-dir=D:/desktop/coding/oh-my-coding-pi/sandbox/omcp-smoke-profile
```

| 步骤 | 检查 | 最近结果 |
|---|---|---|
| S0 | `data-mode` 已应用 | PASS |
| S1 | 四模式点击：属性/选中态/chips/无刷新 | PASS ×4 |
| S2 | session key / slot / state 不变 | PASS |
| S3 | Python 变量跨切换保留（内核未重启） | PASS |
| S4 | `scrollTop` 跨切换保持（空会话注入内容） | PASS |
| S5 | busy 会话 + 队列保持 | **SKIP**（隔离 profile 无有效模型） |
| S6 | 无 `pageerror` | PASS |

最近一次：`pass=9 skip=1 fail=0`，日志 `results/reports/20-四模式实施计划/logs/mode-smoke.log`。

---

## 3. G0 前必须人工补测

S5 无法在无模型凭据的隔离 profile 里制造，发版前用有效模型跑一遍：

1. 新建会话，发一条耗时任务（例如让模型分多轮数数/写长文）。
2. 运行中依次切换四个模式。
3. 确认：
   - 会话仍在跑（状态点 / 停止按钮）；
   - 切回后输出未丢；
   - 向忙碌会话发一句，确认进入队列；
   - 队列在切换模式后仍存在；
   - 内核变量不丢。
4. 有真实长转写后，再跑一次 S4（不注入内容）。

---

## 4. 视觉与发布

- 四模式截图：1600×1000；至少两张 1280×800（M0-13）。
- 检查：侧栏/顶栏/右坞/输入区/状态栏在四套令牌下无不可读文字、无破边框。
- 四套主题（静墨 / 驾驶舱 / 暖纸 / 深空）各自切换后重启，仍保持。
- 把配色钉到某套后切模式，配色不变，右坞与 chips 跟着模式变。
- 经典深色/浅色：设置里切换后重启，仍保持。
- 权限：新模式建会话 → effective 符合 `MODE_PERMISSION`；已有会话切模式不变；显式覆盖仍优先。

## 4.1 科研面板（M1 / 0.8.1–0.8.2）

- 数据面板：真实 CSV → 列类型/缺失/描述统计与 pandas 一致；空文件、只有表头不崩。
- 图表内联：工具结果含 `figures/x.png` → 缩略图出现；图删掉后显示「图片已不存在」。
- 产物联动：点缩略图 → 右坞切「产物」并选中；返回列表后再点同一张仍能打开。
- 复现信息：新产出显示模型/权限/内核/时间；0.8.2 之前的条目显示「—」并注明。
- 文献面板：中文 PDF 能渲染、可翻页、不缺字；md 里的 DOI 可点。
- 图注：空输入框插入带图路径；已有文字时追加不覆盖。
- 数据字典：导出后 `data/processed/` 有 md，列数与面板一致；取消对话框不写文件。
- 会话摘要：`run_code` 输出含 n / R² 时卡片出现；纯画图会话显示「未识别」。

---

## 5. 已知边界

- S4 使用注入内容；真实长转写未覆盖。
- S5 未覆盖运行中队列。
- 未做真机安装包冒烟（开发版 + CDP）。
- `error-view.test.ts` 是本轮补注册，之前不在 CI 列表。

---

## 6. 视觉回归（M0-13）

脚本：

- `scripts/visual-modes.mjs`：连接已启动的应用（建议端口 9334 + 独立 profile），
  截 4 模式 × 2 尺寸到 `results/reports/20-四模式实施计划/screenshots/visual/`，
  并写 `manifest.json`（尺寸/模式/sha256）。
- `scripts/visual-diff.py`：与基线逐像素比较；默认 `Δ>12` 记为差异，
  差异像素 `>0.5%` 判失败；diff 掩码输出到 `visual/diff/`。

命令：

```bash
# 启动 visual profile
cd apps/desktop
./node_modules/electron/dist/electron.exe . --remote-debugging-port=9334 \
  --user-data-dir=D:/desktop/coding/oh-my-coding-pi/sandbox/omcp-visual-profile

# 截图
pnpm visual:modes

# 与基线比较
pnpm visual:diff -- ../results/reports/20-四模式实施计划/screenshots/visual-baseline \
  ../results/reports/20-四模式实施计划/screenshots/visual
```

当前基线：`screenshots/visual-baseline/`；当前截图：`screenshots/visual/`。
首次验收时两次运行逐像素差异为 0；之后任何 UI 改动都应先跑 diff，再决定是否更新基线。

1280×800 下主区约 680px，状态栏改为不换行 + 横向滚动（隐藏滚动条），
避免底栏被撑成两行；这是 M0-13 的视觉修正。
