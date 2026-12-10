# M4 创作模式 · 验收（G4）

- 版本：0.8.5
- 日期：2026-12-08
- 计划：`docs/m4-plan.md`
- 自动化证据：`results/reports/m4-acceptance.json`（16 项）、`results/reports/m4-acceptance-electron.json`（14 项）

## 1. 六条出口标准

| # | 标准 | 结论 | 证据 |
|---|---|---|---|
| G4-1 | 素材：列出、缩略、原图、超限降级四态可用 | **通过** | G4-1a…G4-1m（16 项里 9 项） |
| G4-2 | 草稿：≥ 3 个变体并列 diff，采用可回溯 | **通过**（逻辑层） | G4-2a…G4-2e + 界面渲染未在 GUI 内点验 |
| G4-3 | 画布：5 个图层导出 PNG/PDF，几何与预览一致 | **通过** | G4-3a…G4-3c |
| G4-4 | 快照：恢复到新目录逐字节一致，原工作区零改动 | **通过** | G4-4a…G4-4f |
| G4-5 | 权限：所有写操作仍走既有审批门 | **部分通过** | 见 §3 |
| G4-6 | 发布：0.8.5 tag、安装包、许可清单、四模式截图 | **待发布** | 见 §4 |

## 2. 逐条证据

### G4-1 素材

| 检查 | 结果 |
|---|---|
| 只扫 `figures/` `results/` `data/processed/`，`data/raw/` 不进 | 17 条素材，扫过 19 个文件 |
| 排除表（`node_modules`、隐藏目录）生效 | `skipped=2` |
| 非图片不列、坏图仍列出 | `notes.txt` 不列；`broken.png` 在列 |
| 缩略图：长边 ≤ 320，单张 < 100 KB | 最大 1.0 KB |
| 缩略图带原始尺寸 | 4/4 可解码图有 `width/height` |
| 坏图返回 error 不抛异常 | `读不了这张图：figures/broken.png` |
| SVG 走 dataUrl 分支 | `300×180` |
| 原图返回真实尺寸 | `1280×720`，6,574 字节 |
| 越界路径被拒 | `路径不在工作区内` |

### G4-2 草稿与变体

| 检查 | 结果 |
|---|---|
| 同一 slug 连存三版 | `v1 v2 v3`，目录里三个文件都在 |
| 列表顺序稳定 | `1,2,3` |
| 按版本取回正文（diff 数据源） | v1/v3 内容各自正确 |
| 采用 → `results/drafts/引言.md` | 文件存在 |
| 再采用 → 旧稿转 `.bak` | `.bak` 里是上一版内容 |
| 并排 diff（`draft-diff.ts`） | 7 个单测通过（含增/删/改/退化分支） |
| `omcp:draft` 围栏解析 | 结构错 → 原文当代码块显示（与 `omcp:doc` 同一口径） |

**没做到的**：没有在真实 GUI 里点一遍「存为变体 → 并排列 → 采用」的动线，
只有逻辑层与单测证据；界面渲染需要人工过一遍。

### G4-3 画布导出

| 检查 | 结果 |
|---|---|
| PNG 像素 = 画布声明尺寸 | 声明 `1200×1600` → 导出 `1200×1600`，`resampled=false`（0.8.9 修复） |
| PDF 页面尺寸 = 画布尺寸 | `MediaBox 900×1200 pt` = `1200×1600 px × 0.75` |
| PDF 内嵌中文字体 | `YaHei` 命中，35.3 KB |
| 中文可提取 | 用 `pdf_read` 读回：「盐胁迫下芦苇根际碳组分变化 Figure 1 · CK / LS / MS / HS」 |
| 缺图层降级 | 图读不到时渲染「缺图：路径」占位，不整页空白 |

### G4-4 快照

| 检查 | 结果 |
|---|---|
| 第一份快照 | 22 个文件 / 24,249 字节 |
| 第二次快照差异 | `added=1 changed=1 removed=1` |
| 恢复到新目录 | 22 个文件写出 |
| 逐字节一致 | 17 个基线文件哈希全部一致 |
| 原工作区零改动 | 15 个未触碰文件 mtime 全部未变 |
| 目标已存在 | 直接拒绝，目标里原有文件没被动过 |
| 路径越界 | 清单里的 `../escape.txt` 被标「路径越界」 |

## 3. 已知限制与未覆盖项

1. **G4-5 权限**：写操作都在主进程 IPC 里，草稿保存/采用、快照创建/恢复、画布导出都会写审计
   （`demo`：`draft:save` / `draft:adopt` / `canvas:export-png` / `canvas:export-pdf` /
   `snapshot:create` / `snapshot:restore`）。**画布保存（`canvas:save`）不写审计**——
   它是 900 ms 防抖的自动保存，逐次写会把审计刷成流水账。
   这一条只做到了代码路径核对，**没有在 GUI 里制造一次真实审批**。
2. ~~PNG 重采样~~（0.8.9 已修）：根因不是显示缩放，而是**首次导出时窗口高度被工作区钳制**（1600 → 1019 DIP），
   旧代码再拉伸回 1600，图会被竖向拉长。现改为「先建小窗 → `setContentSize` → `capturePage(rect)`」，
   导出 `resampled=false`；G4-3d 用顶部红、底部蓝的探针确认纵向未裁切/拉伸。
3. **中文渲染依赖系统字体**：用 `Microsoft YaHei`，不内嵌字体子集；换到没有雅黑的机器上会回落。
4. **GUI 动线未点验**：素材网格滚动加载、画布拖拽/缩放手感、草稿并列 diff 的滚动同步、
   快照「浏览…」选目录，都只过了类型检查与构建，没有真人点过。
5. **画布 v1 不含自由绘制**：只有图片层与文字层（按 §1 决策）。

## 4. 发布清单（G4-6）

- [x] `CHANGELOG.md` 0.8.5 段
- [x] `docs/release-notes-0.8.5.md`
- [x] 版本号 0.8.5（`package.json`、`apps/desktop/package.json`）
- [x] 许可清单（`scripts/license-scan.mjs`）
- [x] 安装包 + SHA-256
- [ ] 四模式截图
- [x] git tag `v0.8.5` + push
- [x] GitHub Release：https://github.com/sumeiyuya/oh-my-coding-pi/releases/tag/v0.8.5

安装包（本地构建，未签名）：

| 项 | 值 |
|---|---|
| 文件 | `apps/desktop/release-0.8.5/oh my coding pi Setup 0.8.5.exe` |
| 大小 | 141,091,846 字节 |
| SHA-256 | `39b33dcc54fc85836a148d38eb9cc2172c4b19fa58952c21401aee61e4d943d1` |
| 构建 | `electron-builder --win nsis`（输出目录 `release-0.8.5`，因为 `release/win-unpacked.tmp` 被占用触发 EBUSY） |

**没有**执行：在干净机器上装一遍、四模式截图。

发布信息：tag `v0.8.5` → `0f535f9`，资产 `oh.my.coding.pi.Setup.0.8.5.exe`（141,091,846 字节）
与 `SHA256SUMS.txt`；release notes 取自 `docs/release-notes-0.8.5.md`。

## 5. 怎么复跑

```bash
# 逻辑层（无需 Electron）：素材索引、草稿、快照
node scripts/m4-acceptance.mjs

# 需要 Electron（nativeImage / printToPDF / capturePage）
node scripts/m4-acceptance-electron.mjs

# 单测
node --test apps/desktop/test/{asset-index,draft-store,canvas-store,canvas-edit,draft-diff,snapshot-service}.test.ts
```

两份 JSON 分别落在 `results/reports/m4-acceptance.json` 与
`results/reports/m4-acceptance-electron.json`，时间戳取自运行时刻。
