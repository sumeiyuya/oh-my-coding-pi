# M4 · 创作模式（0.8.5）

- 版本：M4，目标版本 0.8.5
- 日期：2026-12-07
- 上游：`docs/product-overview.md` §10 版本路线（0.8.4 = M4 创作模式 / G4）
- 实际排序：0.8.1 外观 → 0.8.2 科研 → 0.8.3 开发 → 0.8.4 办公 → **0.8.5 创作**

## 1. 范围（已定）

用户在三处拍板，本文件按此执行，不再回头改写：

| 决策点 | 取值 | 说明 |
|---|---|---|
| 画布 v1 | **拼版式** | 拖放图片/文字块到一页，调位置、大小、层级；导出 PNG + PDF。**不做自由绘制**（无笔刷、无 SVG 路径编辑） |
| 快照 | **工作区文件快照** | `.omcp/snapshots/<时间戳>/`，清单 + 哈希 + 变更文件副本；只能「恢复到新目录」，**绝不覆盖原文件** |
| 草稿与变体 | **文件式** | `.omcp/drafts/<slug>/v<n>.md` + `meta.json`，并列 diff；采用后写入 `results/drafts/`，可被 git 看见 |

不做：图片生成（不接文生图）、音频/语音（chips 里的「语音」仍是占位）、画布协作、画布动画、导出 SVG/EPS。

## 2. 任务表

依赖顺序即执行顺序。上游产出的类型/函数名在下游直接引用。

| id | 主题 | 产物 | 依赖 |
|---|---|---|---|
| M4-01 | 素材索引服务 | `src/main/asset-service.ts`、`packages/shared` 类型、`assets:list` / `assets:thumb` / `assets:data`、`test/asset-service.test.ts` | — |
| M4-02 | 素材面板 | `src/renderer/src/AssetsPane.tsx`、dock 注册、点击插入画布 / 复制路径 | M4-01 |
| M4-03 | 草稿存储 | `src/main/draft-store.ts`（`v<n>.md` + `meta.json`，原子写、`.bak`）、`drafts:*` IPC、测试 | — |
| M4-04 | 草稿围栏与变体 | `src/renderer/src/draft-card.ts`（`omcp:draft` 解析）、`DraftsPane.tsx` 并列 diff | M4-03 |
| M4-05 | 采用与落盘 | 采用 → `results/drafts/<slug>.md`，原稿留 `.bak`，审计一行 | M4-03、M4-04 |
| M4-06 | 画布数据模型 | `src/main/canvas-store.ts`（`.omcp/canvas/<slug>.json`，v1 结构 + 校验）、测试 | — |
| M4-07 | 画布面板 | `src/renderer/src/CanvasPane.tsx`：拖放、移动、缩放、层级、吸附、对齐参考线 | M4-01、M4-06 |
| M4-08 | 画布导出 | `canvas:export-png`（隐藏窗口 + `capturePage`/离屏）、`canvas:export-pdf`（`printToPDF`） | M4-07 |
| M4-09 | 快照服务 | `src/main/snapshot-service.ts`（清单 + 哈希 + 变更副本，排除表，上限）、IPC、测试 | — |
| M4-10 | 快照面板 | `SnapshotsPane.tsx`、diff 摘要、「恢复到新目录」（新路径必填、存在即拒） | M4-09 |
| M4-11 | 创作模式接线 | `modes/registry.ts` 的 `dockTabs` / `chips`、`dock/panels.ts` 文案、首次提示 | M4-02、05、07、10 |
| M4-12 | G4 验收与发布 | `docs/m4-acceptance.md`、`docs/release-notes-0.8.5.md`、CHANGELOG、许可清单、安装包 | 全部 |

### 每条任务的验收口径

- **M4-01**：`figures/` 下 30 张图能一次列出；缩略图 ≤ 320 px、单张 < 100 KB；> 8 MB 的图不报错、标 `too-large`；索引带 mtime+size，文件改了下次刷新能看到。
- **M4-02**：网格视图 + 筛选（目录/扩展名）；点击「插入画布」后画布上出现该图；「复制路径」落剪贴板。
- **M4-03**：同一 slug 写第 2 版不覆盖第 1 版；`meta.json` 损坏从 `.bak` 恢复并回报 `recovered: true`。
- **M4-04**：模型输出 `omcp:draft` 围栏后出现草稿卡；≥ 2 个变体时并列 diff，增删行红绿；围栏结构不对就按原样当代码块显示。
- **M4-05**：采用后 `results/drafts/` 出现文件；若同名已存在，旧文件变 `.bak`；审计有 `draft:adopt` 一行。
- **M4-06**：`canvas.json` 里图层越界/类型错被丢弃而不是整份报废；空画布也能保存；上限 200 图层。
- **M4-07**：拖 3 张图 + 2 个文字块不卡；缩放保持比例；层级上下移；撤销（Ctrl+Z）至少 20 步。
- **M4-08**：导出的 PNG 像素尺寸 = 画布声明尺寸；PDF 中文不乱码、无裁切；页面与预览几何一致（误差 ≤ 1 px）。
- **M4-09**：造 3 处改动 → 快照 → 再改 → 恢复副本，哈希逐字节一致；原工作区 mtime 不变；`node_modules` / `.git` / `.omcp/snapshots` 不在清单里。
- **M4-10**：恢复目标路径已存在直接拒绝；恢复后给出「N 个文件、X 字节、逐条 ok/fail」的回报。
- **M4-11**：创作模式右坞首屏 = 素材/画布/产物；chips「图片」插入最近一张素材，「画布」切到画布面板，「引用」沿用图注模板。
- **M4-12**：G4 六条逐条给「通过 / 不通过 + 证据」。

## 3. G4 出口标准

| # | 标准 | 证据形式 |
|---|---|---|
| G4-1 | 素材：列出、缩略、原图、超限降级四态可用 | 30 张真实图的列表 + 一张 > 8 MB 的降级截图 |
| G4-2 | 草稿：≥ 3 个变体并列 diff，采用可回溯 | 三个变体的 diff 截图 + `results/drafts/` 目录列表 |
| G4-3 | 画布：5 个图层导出 PNG/PDF，几何与预览一致 | 预览与导出的并排对照 + 尺寸读数 |
| G4-4 | 快照：恢复到新目录逐字节一致，原工作区零改动 | 两棵目录的哈希清单对比 |
| G4-5 | 权限：所有写操作仍走既有审批门 | 审计日志里对应的 allow 记录 |
| G4-6 | 发布：0.8.5 tag、安装包、许可清单、四模式截图 | Release 链接 + SHA-256 |

不通过只修不加功能（沿用 §10 结尾的纪律）。

## 4. 数据落位

```
<workspace>/
├── .omcp/
│   ├── assets/index.json          # M4-01 索引缓存（可删，下次重建）
│   ├── drafts/<slug>/
│   │   ├── meta.json              # slug / title / 变体列表 / 采用记录
│   │   ├── v1.md
│   │   └── v2.md
│   ├── canvas/<slug>.json         # M4-06 画布文档
│   └── snapshots/<ts>/
│       ├── manifest.json          # 路径 → 哈希 / 大小 / mtime
│       └── files/…                # 只拷变更文件，保留相对路径
├── results/drafts/                # M4-05 采用后的成品
└── figures/                       # M4-01 素材来源之一（只读扫描）
```

## 5. 风险

| 风险 | 缓解 |
|---|---|
| 画布导出与预览像素不一致 | 导出走同一份渲染函数（`canvasToHtml`），预览与导出共用；对照验收 G4-3 |
| 快照把大目录拷爆 | 排除表 + 单文件上限 8 MB + 总上限 200 MB，超限降级成「只记哈希不拷内容」 |
| 草稿变体数量失控 | 单 slug 最多 20 个变体，超出拒绝并提示 |
| 素材扫描拖慢主进程 | 深度上限 4 层、上限 2000 条、索引缓存按 mtime+size 复用 |

## 6. 不做（M4 明确排除）

- 自由绘制、图层蒙版、滤镜；
- 文生图与图片编辑；
- 快照回滚到原工作区（只恢复到新目录，避免不可逆覆盖）；
- 语音、音频（chips 占位保留）。
