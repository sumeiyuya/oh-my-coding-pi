import { CORE_DOCK_PANEL_IDS, type DockPanelId } from "../ui-state.ts";

/** 右坞面板的显示元数据；面板组件本身仍由 App 传入，注册表只决定顺序与文案。 */
export interface DockPanelDef {
  id: DockPanelId;
  label: string;
  hint: string;
}

/**
 * 全部已命名面板。M0-07 只有前四个有组件；
 * data/terminal/… 是 M1–M4 的占位，先把文案和顺序定下来。
 */
export const DOCK_PANEL_DEFS: Record<string, DockPanelDef> = {
  files: { id: "files", label: "文件", hint: "浏览工作区（只读）" },
  notebook: { id: "notebook", label: "笔记本", hint: "Python / R 单元格" },
  artifacts: { id: "artifacts", label: "产物", hint: "账本 + figures/ 与 results/" },
  run: { id: "run", label: "运行", hint: "内核、方案门与本次会话" },
  data: { id: "data", label: "数据", hint: "数据预览与列统计（M1）" },
  literature: { id: "literature", label: "文献", hint: "literature/ 下的 PDF 与笔记（M1）" },
  terminal: { id: "terminal", label: "日志", hint: "本次会话的工具调用与输出（只读）" },
  changes: { id: "changes", label: "变更", hint: "工作树与 diff（M2）" },
  docs: { id: "docs", label: "文档", hint: "最近文档与模板（M3）" },
  tasks: { id: "tasks", label: "任务", hint: "待办与截止（M3）" },
  schedule: { id: "schedule", label: "日程", hint: "ICS 只读导入（M3）" },
  canvas: { id: "canvas", label: "画布", hint: "拼版画布：拖图与文字，导出 PNG / PDF（M4）" },
  assets: { id: "assets", label: "素材", hint: "figures/ 与 results/ 下的图片（M4）" },
  drafts: { id: "drafts", label: "草稿", hint: "变体与并排 diff，采用后落到 results/drafts/（M4）" },
  snapshots: { id: "snapshots", label: "快照", hint: "工作区文件快照；恢复只写新目录（M4）" },
  skills: { id: "skills", label: "技能", hint: "技能中心：来源、启停、编辑、导入导出（M5）" },
  agents: { id: "agents", label: "子代理", hint: "子代理中心：名册、工具交集、运行记录（M6）" },
};

/** M0-07 的默认页签顺序；M0-07 之后由模式 registry 决定子集。 */
export const CORE_DOCK_TABS: DockPanelDef[] = CORE_DOCK_PANEL_IDS.map(
  (id) => DOCK_PANEL_DEFS[id]!,
);

export function dockPanelLabel(id: DockPanelId): string {
  return DOCK_PANEL_DEFS[id]?.label ?? "文件";
}

export function dockPanelHint(id: DockPanelId): string {
  return DOCK_PANEL_DEFS[id]?.hint ?? "浏览工作区（只读）";
}
