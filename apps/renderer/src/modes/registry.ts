import type { ModeId } from "@oh-my-coding-pi/shared";

import type { DockPanelId, ThemeId } from "../ui-state";

/**
 * 渲染层模式注册表（M0-02）。
 *
 * 这里是“模式长什么样”的唯一来源：标签、默认主题、图标、默认右坞、输入区 chips，
 * 以及 M5 要用的内置技能包 ID。App 只按 id 取配置，不在 JSX 里写死四套分支。
 *
 * 注意：dockTabs 目前只能引用已有的四个面板；M0-07 泛化 DockPanelId、M1–M4 加新面板后，
 * 这里再换成各模式的真实默认页签。
 */

export type ModeIcon = "flask" | "terminal" | "doc" | "spark";

export interface ComposerChip {
  /** 稳定标识；M0-08 接行为时用它分发，不用中文 label 当键 */
  id: string;
  label: string;
  /** 已接上行为时才写；没有这个字段的 chip 仍只做展示（M1-07 起） */
  action?: "caption" | "canvas" | "image";
}

export interface ModeUi {
  id: ModeId;
  /** 界面显示名：科研 / 开发 / 办公 / 创作 */
  label: string;
  /** 英文副名：Lab / Forge / Desk / Muse */
  en: string;
  /**
   * 该模式的默认配色主题（`data-theme`）。
   * 强调色不在这里重复声明：颜色只在 index.css 的主题块里出现。
   */
  defaultTheme: ThemeId;
  icon: ModeIcon;
  /** 当前模式默认右坞页签（顺序即默认优先级） */
  dockTabs: DockPanelId[];
  /** 输入区快捷入口；M0-08 才接行为 */
  chips: ComposerChip[];
  /**
   * M5 内置技能包 ID（如 builtin/research）。
   * M0 只占位，不扫描磁盘；M5 用它拼 `--skill` 参数。
   */
  skillPack: string;
}

export const MODE_UI: Record<ModeId, ModeUi> = {
  research: {
    id: "research",
    label: "科研",
    en: "Lab",
    defaultTheme: "quiet",
    icon: "flask",
    dockTabs: ["files", "data", "literature", "notebook", "artifacts", "run", "skills", "agents"],
    chips: [
      { id: "py", label: "py" },
      { id: "r", label: "R" },
      { id: "data", label: "数据" },
      { id: "cite", label: "引用" },
      { id: "plot", label: "出图" },
      { id: "caption", label: "图注", action: "caption" },
    ],
    skillPack: "builtin/research",
  },
  developer: {
    id: "developer",
    label: "开发",
    en: "Forge",
    defaultTheme: "cockpit",
    icon: "terminal",
    // 终端/变更面板在 M2 加入；先用 run 承接运行状态
    dockTabs: ["files", "changes", "terminal", "run", "artifacts", "notebook", "skills", "agents"],
    chips: [
      { id: "mention", label: "@文件" },
      { id: "terminal", label: "终端" },
      { id: "run", label: "运行" },
      { id: "test", label: "测试" },
    ],
    skillPack: "builtin/developer",
  },
  office: {
    id: "office",
    label: "办公",
    en: "Desk",
    defaultTheme: "paper",
    icon: "doc",
    // 文档/任务面板在 M3 加入；先把产物与文件放前面
    dockTabs: ["files", "docs", "tasks", "schedule", "data", "artifacts", "skills", "agents"],
    chips: [
      { id: "doc", label: "文档" },
      { id: "sheet", label: "表格" },
      { id: "mail", label: "邮件" },
      { id: "voice", label: "语音" },
    ],
    skillPack: "builtin/office",
  },
  creative: {
    id: "creative",
    label: "创作",
    en: "Muse",
    defaultTheme: "aurora",
    icon: "spark",
    // M4：素材 / 画布 / 草稿 / 快照 四个面板 + 产物与文件兜底
    dockTabs: ["assets", "canvas", "drafts", "snapshots", "artifacts", "files", "skills", "agents"],
    chips: [
      { id: "image", label: "图片", action: "image" },
      { id: "canvas", label: "画布", action: "canvas" },
      { id: "voice", label: "语音" },
      { id: "cite", label: "引用", action: "caption" },
    ],
    skillPack: "builtin/creative",
  },
};

/** 切换器与测试都用这个顺序；不要依赖 Object.keys 的插入顺序做产品排序。 */
export const MODE_UI_ORDER: ModeId[] = ["research", "developer", "office", "creative"];

export function getModeUi(id: ModeId): ModeUi {
  return MODE_UI[id];
}
