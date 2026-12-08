import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Notebook from "./Notebook";
import Permissions from "./Permissions";
import Settings from "./Settings";
import PermissionPill from "./PermissionPill";
import ModelPicker from "./ModelPicker";
import ThinkingPicker from "./ThinkingPicker";
import FileTree from "./FileTree";
import LangBadge from "./LangBadge";
import Sash from "./Sash";
import { MODE_UI } from "./modes/registry";
import ModeSwitcher from "./modes/ModeSwitcher";
import { modeFromShortcut } from "./modes/keyboard";
import { modeAttributes } from "./modes/theme";
import RightDock from "./RightDock";
import { DOCK_PANEL_DEFS, dockPanelLabel } from "./dock/panels";
import ArtifactsPane from "./ArtifactsPane";
import DataPane from "./DataPane";
import LiteraturePane from "./LiteraturePane";
import ChangesPane from "./ChangesPane";
import DocsPane from "./DocsPane";
import TasksPane from "./TasksPane";
import SchedulePane from "./SchedulePane";
import AssetsPane from "./AssetsPane";
import CanvasPane from "./CanvasPane";
import DraftsPane from "./DraftsPane";
import SnapshotsPane from "./SnapshotsPane";
import SkillsPane from "./SkillsPane";
import AgentsPane from "./AgentsPane";
import HandoffDialog from "./HandoffDialog";
import LogPane from "./LogPane";
import AnalysisCard from "./AnalysisCard";
import { buildCaptionPrompt } from "./figure-caption";
import { extractFigureRefs } from "./figure-refs";
import { parseTestSummary, summarizeTests } from "./test-summary";
import { latestRunCode, summarizeAnalysis } from "./analysis-summary";
import QueueBar from "./QueueBar";
import { EMPTY_QUEUE, flattenQueue, joinTakeBack, planRedirect, removeQueuedMessages, type QueueSnapshot } from "./queue";
import StatusBar from "./StatusBar";
import {
  CORE_DOCK_PANEL_IDS,
  UI_LIMITS,
  clampWidth,
  loadUiState,
  saveUiState,
  type DockPanelId,
  type ThemeMode,
} from "./ui-state";
import ProviderSetupDialog from "./ProviderSetupDialog";
import ContextMeter from "./ContextMeter";
import Route from "./Route";
import ApprovalModal from "./ApprovalModal";
import FilePreview from "./FilePreview";
import Markdown from "./Markdown";
import UploadMenu from "./UploadMenu";
import ToolCard from "./ToolCard";
import ToolGroup from "./ToolGroup";
import { applyPiEvent, messagesFromAgent } from "./tool-rebuild";
import { groupAdjacent, type ToolItem } from "./tool-summary";
import { copyText } from "./clipboard";
import { pickMessages } from "./chat-preview";
import { formatElapsed } from "./time-format";
import { bytesOfBase64, mergeImages, type PendingImage } from "./attachments";
import { isNearBottom, unreadAfter } from "./scroll-stick";
import { describeModelError, modelErrorLine, type ModelErrorInfo } from "./model-error";
import ErrorBanner from "./ErrorBanner";
import { presentAppError, presentModelError } from "./error-view";
import { applyMention, mentionInsert, mentionQueryParts, parseMention } from "./mention";
import { TABS_KEY, TABS_MAX, pruneTabs, pushTab, sanitizeTabs } from "./session-tabs";
import {
  MODE_PERMISSION,
  UPLOAD_IMAGE_MAX_BYTES,
  UPLOAD_IMAGE_MAX_COUNT,
  UPLOAD_IMAGE_TOTAL_BYTES,
} from "@oh-my-coding-pi/shared";
import type {
  GitStatus,
  AgentMessage,
  AppError,
  ApprovalRequest,
  ApprovalScope,
  BridgeStatus,
  BudgetStatus,
  ContentBlock,
  PiEvent,
  ModelInfo,
  ModeId,
  PiStreamItem,
  PolicyInfo,
  SessionMetaEntry,
  SessionStats,
  SessionSummary,
  SessionTreeResult,
  SessionTreeNode,
  ForkResult,
  PickedUpload,
  UploadKind,
  FileEntry,
  FileReadResult,
  FileStatResult,
  ImageAttachment,
  RuntimeView,
  SessionBoardView,
  SessionOpenView,
  SessionView,
  ChatItem,
  ThinkingLevel,
  WorkspaceInfo,
  WorkspaceIndexEntry,
} from "@oh-my-coding-pi/shared";

type UserImage = { id: string; data: string; mimeType: string };

const PERMISSION_SHORT: Record<string, string> = {
  "deny-risky": "自动拦截",
  "ask-risky": "请求批准",
  "allow-all": "完全访问",
};

type Msg = { id?: string } & (
  | {
      kind: "user";
      text: string;
      /** pi 没有接受这条消息 */
      failed?: boolean;
      /** 发送时附的图片；历史恢复也会带上 */
      attachments?: UserImage[];
      /** 发送时模型只收文本：图片已转述 */
      textOnly?: boolean;
    }
  | { kind: "assistant"; text: string }
  | {
      kind: "tool";
      id: string;
      name: string;
      args: string;
      done: boolean;
      result?: string;
      /** 起止时刻：用于一条、以及一组的耗时（缺一段就不算总数） */
      startedAt?: number;
      endedAt?: number;
      isError?: boolean;
      /** 被用户停下：不算失败 */
      interrupted?: boolean;
    }
  | { kind: "system"; text: string }
);

/** 提交阶段：只覆盖“用户按下发送 → 模型开始出字”这一段，出字后交给 busy/流式 */
import { phaseFor, sendBlockReason, type SubmitPhase } from "./submit-gate";

const SUBMIT_LABEL: Record<SubmitPhase, string> = {
  idle: "",
  submitting: "正在发送…",
  accepted: "正在检查预算…",
  preparing: "正在准备上下文（可能包含自动压缩）…",
  running: "模型处理中…",
  streaming: "",
};

let msgSeq = 0;
function nextMsgId(): string {
  msgSeq = (msgSeq + 1) % 1_000_000;
  return `m${Date.now().toString(36)}-${msgSeq.toString(36)}`;
}

/** 相对时间（修改 3）：2m / 3h / 2d；超过一周回落到日期 */
/** 字节数 → `0.4 MB`（输入区附件角的标注用；小于 0.1 MB 时说 KB） */
function formatMb(bytes: number): string {
  if (bytes < 100 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatRelative(iso: string | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  if (diff < 60_000) return "刚刚";
  const min = Math.floor(diff / 60_000);
  if (min < 60) return `${min}m`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}h`;
  const day = Math.floor(hour / 24);
  if (day <= 7) return `${day}d`;
  return new Date(t).toLocaleDateString();
}

/** 工作区显示名：最后一段目录；根路径兜底 */
function workspaceLabel(root: string | undefined): string {
  if (!root) return "未打开工作区";
  const parts = root.split(String.fromCharCode(92)).join("/").split("/").filter(Boolean);
  return parts[parts.length - 1] || root;
}

/** 文件树展开状态的存储键：路径太长，取短哈希避免 localStorage 键失控 */
function fileTreeKey(root: string): string {
  let hash = 5381;
  for (let i = 0; i < root.length; i++) hash = ((hash << 5) + hash + root.charCodeAt(i)) | 0;
  return `omcp.fileTree.${Math.abs(hash).toString(36)}`;
}

function sessionFileKey(file: string): string {
  return file.split(/[/\\]/).pop() || file;
}

function readTabs(): string[] {
  try {
    return sanitizeTabs(JSON.parse(localStorage.getItem(TABS_KEY) ?? "[]") as unknown);
  } catch {
    return [];
  }
}

const OVERLAY_TITLE = {
  permissions: "权限",
  skills: "技能",
  settings: "设置",
} as const;

function ReadonlyBanner() {
  return (
    <div className="banner readonly">
      <span>
        <b>只读模式</b> 只允许 read / grep / find / ls；run_code 与写入会被拒绝。权限用于防误操作，不构成安全边界。
      </span>
    </div>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function textOf(content: ContentBlock[] | string | undefined): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((c): c is Extract<ContentBlock, { type: "text" }> => c.type === "text")
    .map((c) => c.text)
    .join("");
}

/** 工具输出只看尾部：长命令的进展在最后几行 */
function tailText(text: string, max: number): string {
  return text.length <= max
    ? text
    : `…（较早输出已省略）
${text.slice(-max)}`;
}

function toMsgs(list: AgentMessage[]): Msg[] {
  // 工具调用是转写的一部分：从 tool_use / tool_result 块重建（修改 4）
  return messagesFromAgent(list) as Msg[];
}


function TreeNodeView({
  node,
  leafId,
  onFork,
  depth,
}: {
  node: SessionTreeNode;
  leafId: string | null;
  onFork: (entryId: string) => void;
  depth: number;
}) {
  const entry = node.entry as { id: string; type: string; message?: AgentMessage };
  const msg = entry.message;
  const role = msg?.role ?? entry.type;
  const text = msg ? textOf(msg.content) : entry.type;
  const leaf = entry.id === leafId;
  return (
    <div className="tree-branch" style={{ paddingLeft: depth ? 12 : 0 }}>
      <button
        className={`tree-node ${leaf ? "leaf" : ""} ${msg?.role === "user" ? "forkable" : ""}`}
        onClick={() => {
          if (msg?.role === "user") onFork(entry.id);
        }}
        title={msg?.role === "user" ? "从此消息创建分支" : entry.type}
      >
        <span className="role">{role}</span>
        <span className="txt">{text.slice(0, 90) || entry.type}</span>
      </button>
      {node.children.map((child) => (
        <TreeNodeView
          key={child.entry.id}
          node={child}
          leafId={leafId}
          onFork={onFork}
          depth={depth + 1}
        />
      ))}
    </div>
  );
}

export default function App() {
  const [messagesByRuntime, setMessagesByRuntime] = useState<Record<string, Msg[]>>({});
  const [activeRuntimeId, setActiveRuntimeId] = useState("default");
  const activeRuntimeRef = useRef("default");
  /** 修改 5 · S5b：正在打开的会话（二段式：历史先到、输入后解锁） */
  const [opening, setOpening] = useState<{ file: string; queued?: boolean } | null>(null);
  /** 给"排队轮到"的回调用：它注册在只跑一次的 effect 里，读不到最新的 state */
  const openingRef = useRef<{ file: string; queued?: boolean } | null>(null);
  openingRef.current = opening;
  /** 打开期间先画的那份中枢快照；槽就绪后被真内容接管 */
  const [transcriptPreview, setTranscriptPreview] = useState<{
    file: string;
    items: ChatItem[];
  } | null>(null);
  const loadSeq = useRef(0);
  /** 同上：排队回调要能在最新一次渲染的闭包里调 loadSession */
  const loadSessionRef = useRef<
    ((file: string, opts?: { force?: boolean }) => Promise<void>) | null
  >(null);
  const messages = messagesByRuntime[activeRuntimeId] ?? [];

  function setMessagesFor(
    runtimeId: string,
    updater: Msg[] | ((prev: Msg[]) => Msg[]),
  ): void {
    setMessagesByRuntime((prev) => {
      const current = prev[runtimeId] ?? [];
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...prev, [runtimeId]: next };
    });
  }

  /** 当前标签的 setter；事件回调用 runtimeId 指定，不靠猜 */
  function setMessages(updater: Msg[] | ((prev: Msg[]) => Msg[])): void {
    setMessagesFor(activeRuntimeRef.current, updater);
  }

  /** 非 active runtime 的轻量转写：只保留 assistant 文本与工具行；切回时会用 get_messages 校正 */
  async function refreshStatsFor(runtimeId: string): Promise<void> {
    try {
      const stats = (runtimeId === "default"
        ? await window.api.getStats()
        : await window.api.getRuntimeStats(runtimeId)) as SessionStats | null;
      setStatsByRuntime((prev) => ({ ...prev, [runtimeId]: stats }));
      if (runtimeId === activeRuntimeRef.current) setStats(stats);
    } catch {
      // ignore
    }
  }

  function applyBackgroundEvent(runtimeId: string, ev: PiEvent): void {
    if (ev.type === "agent_start") {
      setBusyFor(runtimeId, true);
      return;
    }
    if (ev.type === "agent_settled") {
      setBusyFor(runtimeId, false);
      void refreshStatsFor(runtimeId);
      return;
    }
    if (ev.type === "queue_update") {
      setQueueByRuntime((prev) => ({
        ...prev,
        [runtimeId]: { steering: ev.steering ?? [], followUp: ev.followUp ?? [] },
      }));
      return;
    }
    // 转写部分与主进程共用同一个归约（修改 4 · M1）：
    // 以前这里另写了一份，覆盖范围不同（没有 system / 工具失败态更少），
    // 于是"一直盯着"与"切走再回来"看到的会不一样。
    if (
      ev.type === "message_start" ||
      ev.type === "message_update" ||
      ev.type === "message_end" ||
      ev.type === "tool_execution_start" ||
      ev.type === "tool_execution_end"
    ) {
      setMessagesFor(runtimeId, (prev) => applyPiEvent(prev as ChatItem[], ev) as unknown as Msg[]);
    }
  }
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [workspaceIndex, setWorkspaceIndex] = useState<WorkspaceIndexEntry[]>([]);
  const [expandedWorkspaces, setExpandedWorkspaces] = useState<Set<string>>(
    () => new Set(loadUiState().expandedWorkspaces),
  );
  /** 修改三：当前工作区分组也能折叠（每个根各自记） */
  const [collapsedWorkspaces, setCollapsedWorkspaces] = useState<Set<string>>(
    () => new Set(loadUiState().collapsedWorkspaces),
  );
  /** 修改五续：侧栏两段（项目 / 会话）也能折叠 */
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    () => new Set(loadUiState().collapsedSections),
  );

  function toggleSection(name: "projects" | "sessions") {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      saveUiState({ collapsedSections: [...next] });
      return next;
    });
  }
  /** 修改 5 · C5：别的工作区的会话（按根缓存，展开时才拉） */
  const [wsSessions, setWsSessions] = useState<
    Record<string, { sessions: SessionSummary[]; titles: Record<string, string> }>
  >({});
  const [wsLoading, setWsLoading] = useState<Record<string, boolean>>({});
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [sessionMeta, setSessionMeta] = useState<Record<string, SessionMetaEntry>>({});
  const [metaIgnored, setMetaIgnored] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [renamingFile, setRenamingFile] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  /** Esc 取消时输入框卸载会触发 blur，用标记拦住那次误提交 */
  const renameCancelled = useRef(false);
  const [currentFile, setCurrentFile] = useState<string | null>(null);
  /**
   * 界面上真正显示的那份消息（修改 5 · S5b）。
   *
   * 打开会话时先画中枢快照（只读主进程内存、不动 pi 进程），
   * 槽就绪后 `activateRuntime` 会把真内容写进桶，预览随之撤掉。
   */
  const shownMessages = pickMessages(transcriptPreview, currentFile, messages) as Msg[];
  // M1-03：会话级摘要。只读最近一次 run_code，抽不到就是 null（不占位）
  // 最近一次 run_code 产出的第一张图：图注模板要带路径
  const latestFigure = useMemo(() => {
    const last = latestRunCode(shownMessages as Array<{ kind: string; name?: string; args?: string; result?: string }>);
    const refs = last?.result ? extractFigureRefs(last.result) : [];
    return refs[0]?.path ?? null;
  }, [shownMessages]);

  // M2-05：运行日志面板要的 tool 列表（保持会话顺序）
  const sessionTools = useMemo(
    () => shownMessages.filter((m) => m.kind === "tool") as unknown as ToolItem[],
    [shownMessages],
  );

  const analysisSummary = useMemo(() => {
    const last = latestRunCode(shownMessages as Array<{ kind: string; name?: string; args?: string; result?: string }>);
    return last ? summarizeAnalysis({ name: "run_code", args: last.args, result: last.result }) : null;
  }, [shownMessages]);
  /** 事件回调里要读"此刻打开的是哪个会话"，state 在这里是过期的 */
  const currentFileRef = useRef<string | null>(null);
  useEffect(() => {
    currentFileRef.current = currentFile;
  }, [currentFile]);
  const [openTabs, setOpenTabs] = useState<string[]>(readTabs);
  /** 草稿和滚动位置只存内存：关掉应用就没了，不假装持久化。 */
  const draftsRef = useRef<Record<string, string>>({});
  const scrollRef = useRef<Record<string, number>>({});
  const pendingScroll = useRef<{ file: string; top: number } | null>(null);
  /**
   * 修改四：会话区滚动。
   *
   * - `atBottom`：此刻是否在底部附近（≤24px）。**只有为真才自动跟随新内容**，
   *   所以往上翻历史时流式输出不会把视图拽回去；
   * - `newWhileAway`：离开底部后累计来了几条，按钮上的角标。
   */
  const [atBottom, setAtBottom] = useState(true);
  const atBottomRef = useRef(true);
  const [newWhileAway, setNewWhileAway] = useState(0);
  const listScrollRaf = useRef(0);
  const prevMsgCount = useRef(0);
  /** 用户按「停止」的时刻：用于把随后结束的工具记为「已停止」而不是失败 */
  const abortedAt = useRef<number | null>(null);
  const [inputByRuntime, setInputByRuntime] = useState<Record<string, string>>({});
  const input = inputByRuntime[activeRuntimeId] ?? "";
  function setInput(value: string | ((prev: string) => string)): void {
    const runtimeId = activeRuntimeRef.current;
    setInputByRuntime((prev) => {
      const current = prev[runtimeId] ?? "";
      const next = typeof value === "function" ? value(current) : value;
      return { ...prev, [runtimeId]: next };
    });
  }

  /** 待发队列以 pi 的 queue_update 为准（修改 2） */
  const [queueByRuntime, setQueueByRuntime] = useState<Record<string, QueueSnapshot>>({});
  const queue = queueByRuntime[activeRuntimeId] ?? EMPTY_QUEUE;
  function setQueue(value: QueueSnapshot | ((prev: QueueSnapshot) => QueueSnapshot)): void {
    const runtimeId = activeRuntimeRef.current;
    setQueueByRuntime((prev) => {
      const current = prev[runtimeId] ?? EMPTY_QUEUE;
      const next = typeof value === "function" ? value(current) : value;
      return { ...prev, [runtimeId]: next };
    });
  }
  const newSessionIntent = useRef<string | null>(null);
  const [busyByRuntime, setBusyByRuntime] = useState<Record<string, boolean>>({});
  const busy = busyByRuntime[activeRuntimeId] ?? false;

  function setBusyFor(runtimeId: string, value: boolean): void {
    setBusyByRuntime((prev) => (prev[runtimeId] === value ? prev : { ...prev, [runtimeId]: value }));
  }

  function setBusy(value: boolean): void {
    setBusyFor(activeRuntimeRef.current, value);
  }
  /**
   * 提交阶段：发送锁与"准备中"文案都看它。
   *
   * **按 runtime 记，不是一个全局值**。全局值的后果：A 会话在后台流式输出时，
   * 它的 `agent_settled` 只发给 A 的桶（事件按 runtime 分流），于是这个值永远停在
   * "streaming"，切到 B 后发送按钮就是灰的——「别的会话在跑，这里发不出去」。
   */
  const [submitPhaseByRuntime, setSubmitPhaseByRuntime] = useState<Record<string, SubmitPhase>>({});
  const submitPhase = phaseFor(submitPhaseByRuntime, activeRuntimeId);

  function setSubmitPhaseFor(
    runtimeId: string,
    next: SubmitPhase | ((prev: SubmitPhase) => SubmitPhase),
  ): void {
    setSubmitPhaseByRuntime((prev) => {
      const current = prev[runtimeId] ?? "idle";
      const value = typeof next === "function" ? next(current) : next;
      if (value === current) return prev;
      if (value === "idle") {
        const { [runtimeId]: _dropped, ...rest } = prev;
        return rest;
      }
      return { ...prev, [runtimeId]: value };
    });
  }

  /** 当前会话的 setter；事件回调用 `setSubmitPhaseFor(runtimeId, …)` */
  function setSubmitPhase(next: SubmitPhase | ((prev: SubmitPhase) => SubmitPhase)): void {
    setSubmitPhaseFor(activeRuntimeRef.current, next);
  }

  /** 本轮待确认的用户消息：失败时标记未送达并回填输入框（同样按 runtime 分开存） */
  const pendingUser = useRef<
    Record<
      string,
      {
        id: string;
        text: string;
        attachments: Array<{ id: string; data: string; mimeType: string }>;
      }
    >
  >({});
  const [status, setStatus] = useState<BridgeStatus>("starting");
  /** pi 进程已启动但可能仍在初始化；只有 RPC 真正响应过才允许发送 */
  const [piReady, setPiReady] = useState(false);
  const piReadyRef = useRef(false);
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [statsByRuntime, setStatsByRuntime] = useState<Record<string, SessionStats | null>>({});
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelKey, setModelKey] = useState("");
  /** pi 当前会话实际生效的推理档；null = 还没读到 state */
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel | null>(null);
  /** 预检不通过时，就地打开「确认连接信息 + 存 key」对话框（PR2） */
  const [setupProvider, setSetupProvider] = useState<string | null>(null);
  const [tab, setTab] = useState<"sessions" | "tree">("sessions");
  const [tree, setTree] = useState<SessionTreeResult | null>(null);
  const [notice, setNotice] = useState("");
  const [runtimes, setRuntimes] = useState<RuntimeView[]>([]);
  const runtimesRef = useRef<RuntimeView[]>([]);
  /** 修改 4 · M0：会话 + 槽的权威表（主进程给） */
  const [board, setBoard] = useState<SessionBoardView | null>(null);

  /**
   * 修改 5 · D1：标签上的「跑了多久」。
   *
   * 只在有会话在跑时开一个 1 秒的定时器——没有任务时不该有常驻定时器。
   * 起点由主进程给（`busySince`），不是渲染端自己记的，刷新/切回来都准。
   */
  const anyBusy = (board?.sessions ?? []).some((item) => item.busy);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!anyBusy) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [anyBusy]);
  /**
   * 修改 4 · M0：可发送与否要看**当前这个槽**。
   * `piReady` 只反映默认槽（它是启动时的那个进程）；后台槽挂起/恢复时
   * 不能拿它当全局开关，否则切到后台标签会被误判成"pi 正在启动"。
   */
  const activeSlotInfo = board?.slots.find((item) => item.id === activeRuntimeId);
  // 修改 5 · S5b：正在打开时一律不算就绪——此时 activeRuntime 还是上一个槽，
  // 放行会把这句话发给错的会话
  const slotReady =
    !opening && (activeRuntimeId === "default" ? piReady : Boolean(activeSlotInfo?.ready));

  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  const [appError, setAppError] = useState<AppError | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [view, setView] = useState<"chat" | "route">("chat");
  const [overlay, setOverlay] = useState<"permissions" | "skills" | "settings" | null>(null);
  /** 右坞开/合是自己的偏好（无布局模式后不再靠“选模式”顺带打开），随 ui-state 落盘 */
  const [ui, setUi] = useState(loadUiState);
  /** M0-06：auto 跟随模式；dark/light 为经典主题过渡 */
  const [themeMode, setThemeMode] = useState<ThemeMode>(ui.themeMode);
  /** M0-04：当前模式来自持久化；切换只改 state + 落盘，不碰内核与会话。 */
  const [mode, setMode] = useState<ModeId>(ui.mode);

  /**
   * M5-05：技能按模式加载。
   * 模式变了就让主进程重算一次技能集——只有集合真的变了才重启 pi；
   * 正在流式回复时会延后到下次启动，不打断。
   */
  useEffect(() => {
    void window.api.applySkillsMode(mode).catch(() => undefined);
  }, [mode, workspace?.root]);

  // M2-09：开发模式下给状态栏一份 git 摘要（60s 一次，切工作区/切模式时立刻刷）
  const [gitBrief, setGitBrief] = useState<{ branch: string | null; changes: number } | null>(null);
  useEffect(() => {
    if (mode !== "developer") {
      setGitBrief(null);
      return;
    }
    let alive = true;
    const pull = () => {
      void (async () => {
        try {
          const st = (await window.api.gitStatus()) as GitStatus | null;
          if (alive && st?.isRepo) setGitBrief({ branch: st.branch, changes: st.changes.length });
          else if (alive) setGitBrief(null);
        } catch {
          if (alive) setGitBrief(null);
        }
      })();
    };
    pull();
    const timer = setInterval(pull, 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [mode, workspace?.root]);

  // M2-09：最近一次测试结果，给状态栏
  const testBrief = useMemo(() => {
    for (let i = sessionTools.length - 1; i >= 0; i--) {
      const r = sessionTools[i]?.result;
      if (!r) continue;
      const s = parseTestSummary(r);
      if (s) return summarizeTests(s);
    }
    return null;
  }, [sessionTools]);
  const modeUi = MODE_UI[mode];
  const modeRef = useRef<ModeId>(ui.mode);
  const modeIntroSeenRef = useRef(ui.modeIntroSeen);
  const [dockOpen, setDockOpen] = useState(ui.dockOpen);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  const changeMode = useCallback((next: ModeId) => {
    if (modeRef.current === next) return;
    modeRef.current = next;
    setMode(next);
    saveUiState({ mode: next });
    // 右坞页签按模式走：新模式没有当前页签时回落到它的第一页
    const nextTabs = MODE_UI[next].dockTabs;
    setUi((cur) => {
      if (nextTabs.includes(cur.dockTab)) return cur;
      const fallback = nextTabs[0] ?? "files";
      saveUiState({ dockTab: fallback });
      return { ...cur, dockTab: fallback };
    });
    // M0-10：明确“只影响新会话”，避免用户以为切模式放宽了当前会话
    if (!modeIntroSeenRef.current) {
      modeIntroSeenRef.current = true;
      saveUiState({ modeIntroSeen: true });
      setNotice(
        `模式只改默认能力与界面：不切换已有会话，也不改当前权限；新会话按${MODE_UI[next].label}模式默认。`,
      );
    } else {
      setNotice(
        `已切换到${MODE_UI[next].label}模式；当前会话权限不变；新会话默认「${PERMISSION_SHORT[MODE_PERMISSION[next]]}」`,
      );
    }
  }, []);
  const resetModeIntro = useCallback(() => {
    modeIntroSeenRef.current = false;
    saveUiState({ modeIntroSeen: false });
    setNotice("已重置模式提示；下次切换模式会再说明一次");
  }, []);
  const [sessionQuery, setSessionQuery] = useState("");
  /** 文件树：展开的目录（根 "" 总在）、选中的文件；按工作区持久化 */
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set([""]));
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileInfo, setFileInfo] = useState<FileStatResult | null>(null);
  const [preview, setPreview] = useState<FileReadResult | null>(null);
  /** M2-06：预览要定位到的行 */
  const [previewLine, setPreviewLine] = useState<number | null>(null);
  const [modelError, setModelError] = useState<ModelErrorInfo | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  /** `@` 补全：start 是 `@` 的下标，query 是 `@` 后面已经敲的部分 */
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionEntries, setMentionEntries] = useState<FileEntry[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modelSelectRef = useRef<HTMLButtonElement>(null);
  const dockSwitchRef = useRef<HTMLButtonElement>(null);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [attachmentsByRuntime, setAttachmentsByRuntime] = useState<Record<string, UserImage[]>>({});
  const attachments = attachmentsByRuntime[activeRuntimeId] ?? [];
  /**
   * 待发图片的"最新值"镜像（修改一）。
   *
   * 粘贴是异步的（要先读 arrayBuffer）。旧写法在 await 之后基于**调用时的快照**
   * 拼新数组，两次粘贴挨得近就后写覆盖先写 —— 现象是"只能粘一张"。
   * 这里读 ref、同步写回，合并永远发生在最新列表上。
   */
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  function setAttachments(value: UserImage[] | ((prev: UserImage[]) => UserImage[])): void {
    const runtimeId = activeRuntimeRef.current;
    setAttachmentsByRuntime((prev) => {
      const current = prev[runtimeId] ?? [];
      const next = typeof value === "function" ? value(current) : value;
      return { ...prev, [runtimeId]: next };
    });
  }
  const [imagePreview, setImagePreview] = useState<UserImage | null>(null);
  /** 正在复制的外部文件：进度与取消都看它 */
  const [uploading, setUploading] = useState<{ id: string; name: string; percent: number } | null>(
    null,
  );
  const [policy, setPolicy] = useState<PolicyInfo | null>(null);
  const pendingText = useRef("");
  /** 工具中间输出节流：同一 toolCallId 最快 150 ms 更新一次 */
  const toolUpdateAt = useRef<Record<string, number>>({});
  /** 流式期间的客户端性能采样（长任务 + 帧间隔），只写 window.__omcpPerf 供自检读取 */
  const clientPerf = useRef<{
    start: number;
    longTasks: number;
    longMs: number;
    frames: number;
    maxGap: number;
    over50: number;
  } | null>(null);
  const clientRaf = useRef<number | null>(null);
  const clientObserver = useRef<PerformanceObserver | null>(null);
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const refreshSessions = useCallback(async () => {
    try {
      setSessions(await window.api.getSessions(activeRuntimeRef.current));
    } catch {
      setSessions([]);
    }
    try {
      const meta = await window.api.getSessionMeta();
      setSessionMeta(meta.sessions ?? {});
      setMetaIgnored(meta.ignored === true);
    } catch {
      setSessionMeta({});
      setMetaIgnored(false);
    }
  }, []);

  const refreshWorkspaceIndex = useCallback(async () => {
    try {
      setWorkspaceIndex(await window.api.getWorkspaceIndex());
    } catch {
      setWorkspaceIndex([]);
    }
  }, []);

  /** 拉某个工作区的会话列表（展开分组时调；主进程那边 15 秒缓存 + 只认已登记的根） */
  const loadWsSessions = useCallback(async (root: string) => {
    setWsLoading((prev) => ({ ...prev, [root]: true }));
    try {
      const data = (await window.api.listSessionsIn(root)) as {
        sessions?: SessionSummary[];
        titles?: Record<string, string>;
      };
      setWsSessions((prev) => ({
        ...prev,
        [root]: {
          sessions: Array.isArray(data?.sessions) ? data.sessions : [],
          titles: data?.titles ?? {},
        },
      }));
    } catch {
      setWsSessions((prev) => ({ ...prev, [root]: { sessions: [], titles: {} } }));
    } finally {
      setWsLoading((prev) => ({ ...prev, [root]: false }));
    }
  }, []);

  useEffect(() => {
    for (const root of expandedWorkspaces) {
      if (wsSessions[root]) continue;
      void loadWsSessions(root);
    }
  }, [expandedWorkspaces, wsSessions, loadWsSessions]);

  /* ---------------- 修改五：项目 / 会话 两段 ---------------- */

  /** 项目表 + 临时会话（scratch）；侧栏两段的数据源 */
  const [projectList, setProjectList] = useState<{
    projects: Array<{
      root: string;
      name: string;
      sessionCount: number;
      lastActiveAt?: string;
    }>;
    scratch: { root: string; sessionCount: number };
  } | null>(null);

  const refreshProjects = useCallback(async () => {
    try {
      const data = (await window.api.listProjects()) as {
        projects: Array<{ root: string; name: string; sessionCount: number; lastActiveAt?: string }>;
        scratch: { root: string; sessionCount: number };
      };
      setProjectList(data);
      void loadWsSessions(data.scratch.root);
    } catch {
      // 主进程不可用时保留上一份
    }
  }, [loadWsSessions]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects, workspace?.root, sessions.length]);

  /** 多选：一次只开一段（项目 / 会话），切换段时清空选择 */
  const [selectMode, setSelectMode] = useState<"projects" | "sessions" | null>(null);
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());

  function toggleSelect(mode: "projects" | "sessions") {
    setSelectMode((prev) => (prev === mode ? null : mode));
    setSelectedRows(new Set());
  }

  function toggleRow(key: string) {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function forgetSelectedProjects() {
    const roots = [...selectedRows];
    if (roots.length === 0) return;
    if (!window.confirm(`从列表移出 ${roots.length} 个项目？（只移出列表，不动磁盘上的任何文件）`)) return;
    await window.api.forgetProjects(roots);
    setSelectedRows(new Set());
    await refreshProjects();
  }

  async function archiveSelectedSessions(archived: boolean) {
    const files = [...selectedRows];
    if (files.length === 0) return;
    const res = (await window.api.archiveSessions(files, archived)) as { ok: number; failed: string[] };
    if (res.failed?.length) setNotice(`${res.ok} 条已${archived ? "归档" : "还原"}，${res.failed.length} 条失败`);
    setSelectedRows(new Set());
    await Promise.all([refreshProjects(), refreshSessions(), refreshScratch()]);
  }

  async function removeSelectedSessions() {
    const files = [...selectedRows];
    if (files.length === 0) return;
    if (!window.confirm(`把 ${files.length} 段会话移到各自工作区的回收站？（不会立即删除文件）`)) return;
    const res = (await window.api.removeSessions(files)) as {
      ok: number;
      failed: Array<{ file: string; reason: string }>;
    };
    if (res.failed?.length) {
      setNotice(`${res.ok} 条已移入回收站，${res.failed.length} 条没动（${res.failed[0]?.reason ?? ""}）`);
    }
    setSelectedRows(new Set());
    await Promise.all([refreshProjects(), refreshSessions(), refreshScratch()]);
  }

  /** 会话段（scratch）单独刷一次：它不属于任何项目 */
  const refreshScratch = useCallback(async () => {
    const root = projectList?.scratch.root;
    if (!root) return;
    await loadWsSessions(root);
  }, [projectList?.scratch.root, loadWsSessions]);

  /** 新建临时会话：落在 scratch，不进项目 */
  async function newScratchSession() {
    const root = projectList?.scratch.root;
    if (!root) {
      setNotice("临时会话目录还没准备好，稍后再试");
      return;
    }
    await newSessionIn(root);
    await refreshProjects();
  }

  useEffect(() => {
    void refreshWorkspaceIndex();
  }, [workspace?.root, sessions.length, refreshWorkspaceIndex]);

  /**
   * 输入框随内容增高（修改一）：1–6 行，超过 6 行内部滚动。
   * 只在输入/附件/会话变化和窗口尺寸变化时重算，不做常驻监听。
   */
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const MIN = 52;
    const MAX = 168;
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = "auto";
    const needed = el.scrollHeight + border;
    el.style.height = `${Math.min(Math.max(needed, MIN), MAX)}px`;
    el.style.overflowY = needed > MAX ? "auto" : "hidden";
  }, [input, attachments.length, currentFile]);

  useEffect(() => {
    const onResize = () => {
      const el = textareaRef.current;
      if (!el) return;
      const MIN = 52;
      const MAX = 168;
      const border = el.offsetHeight - el.clientHeight;
      el.style.height = "auto";
      const needed = el.scrollHeight + border;
      el.style.height = `${Math.min(Math.max(needed, MIN), MAX)}px`;
      el.style.overflowY = needed > MAX ? "auto" : "hidden";
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const refreshModels = useCallback(async () => {
    try {
      setModels(await window.api.getAvailableModels());
    } catch {
      // pi 未就绪时保留旧列表
    }
  }, []);

  /** 当前助手消息的字符数：用于长回复降频（不是精确 token 数，只做阈值判断） */
  const streamChars = useRef(0);

  const appendAssistantText = useCallback((chunk: string) => {
    setMessages((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i--) {
        const cur = next[i];
        if (cur.kind === "assistant") {
          const text = cur.text + chunk;
          streamChars.current = text.length;
          next[i] = { ...cur, text };
          return next;
        }
      }
      streamChars.current = chunk.length;
      return [...next, { kind: "assistant", text: chunk, id: nextMsgId() }];
    });
  }, []);

  /** 丢字时不渲染：message_end 会给出完整文本 */
  const discardPendingText = useCallback(() => {
    if (flushTimer.current) {
      clearTimeout(flushTimer.current);
      flushTimer.current = null;
    }
    pendingText.current = "";
  }, []);

  /** 流式文本 40 ms 一批，不是每个 delta 都重渲染 */
  const queueAssistantText = useCallback(
    (chunk: string) => {
      pendingText.current += chunk;
      if (flushTimer.current) return;
      // 长回复降频：解析成本随文本增长，尾部仍保持流式感
      const chars = streamChars.current;
      const delay = chars > 12000 ? 90 : chars > 6000 ? 60 : 40;
      flushTimer.current = setTimeout(() => {
        flushTimer.current = null;
        const text = pendingText.current;
        pendingText.current = "";
        if (text) appendAssistantText(text);
      }, delay);
    },
    [appendAssistantText],
  );

  const refreshStats = useCallback(async () => {
    const runtimeId = activeRuntimeRef.current;
    try {
      const stats = (runtimeId === "default"
        ? await window.api.getStats()
        : await window.api.getRuntimeStats(runtimeId)) as SessionStats | null;
      setStats(stats);
      setStatsByRuntime((prev) => ({ ...prev, [runtimeId]: stats }));
    } catch {
      // ignore
    }
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const state = await window.api.getState();
      setCurrentFile(state.sessionFile ?? null);
      // pi 在没有模型时会报一个 unknown/unknown 占位，不要把它当成"已选模型"
      const m = state.model;
      const usable = m && m.provider && m.id && m.provider !== "unknown" && m.id !== "unknown";
      setModelKey(usable ? `${m.provider}/${m.id}` : "");
      setThinkingLevel(state.thinkingLevel ?? null);
    } catch {
      // ignore
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      setWorkspace(await window.api.getWorkspace());
    } catch {
      // ignore
    }
  }, []);

  const refreshBudget = useCallback(async () => {
    try {
      setBudget(await window.api.getBudget());
    } catch {
      // ignore
    }
  }, []);

  const refreshTree = useCallback(async () => {
    try {
      setTree(await window.api.getTree());
    } catch {
      setTree(null);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    // 后台标签激活时不要把默认会话的消息灌进来
    if (activeRuntimeRef.current !== "default") return;
    // 切会话前把未落屏的 delta 丢掉，否则它会拼到新会话的最后一条回复上
    discardPendingText();
    streamChars.current = 0;
    try {
      const list = await window.api.getMessages();
      setMessages(toMsgs(list));
    } catch {
      setMessages([]);
    }
    await refreshState();
    await refreshStats();
    await refreshTree();
  }, [refreshState, refreshStats, refreshTree, discardPendingText]);

  /**
   * 审批卡上的「来源」：0.7.1 · B3。
   *
   * M0 把运行时标签条删掉之后，"后台 N" 就没有对应物了——用户看不出这张审批卡
   * 属于哪段对话。改成「工作区 / 会话标题」，与侧栏一致。
   */
  function approvalSourceLabel(slotId?: string): string | undefined {
    if (!slotId) return undefined;
    const slot = board?.slots.find((item) => item.id === slotId);
    const file = slot?.sessionFile ?? null;
    const session = file ? sessionViewFor(file) : undefined;
    const title = session?.title ?? (file ? tabLabel(file) : undefined);
    const workspaceName = (slot?.workspace ?? "")
      .split(/[\/]/)
      .filter(Boolean)
      .pop();
    if (title && workspaceName) return `${workspaceName} / ${title}`;
    if (title) return title;
    return slotId === "default" ? "默认会话" : "后台会话";
  }

  function applyRuntimeList(list: RuntimeView[]): void {
    const previous = runtimesRef.current;
    for (const item of list) {
      if (item.id === "default") continue;
      const before = previous.find((x) => x.id === item.id);
      if (before?.running && !item.running) {
        setNotice("会话已挂起（空闲回收）；切回会自动恢复。");
      } else if (before && !before.running && item.running) {
        setNotice("会话已恢复。");
      }
    }
    runtimesRef.current = list;
    setRuntimes(list);
  }

  const refreshRuntimes = useCallback(async () => {
    try {
      applyRuntimeList(((await window.api.listRuntimes()) as RuntimeView[]) ?? []);
    } catch {
      applyRuntimeList([]);
    }
  }, []);

  useEffect(() => {
    void refreshRuntimes();
  }, [refreshRuntimes]);

  useEffect(() => {
    return window.api.onRuntimeChanged((list) => {
      applyRuntimeList((list as RuntimeView[]) ?? []);
    });
  }, []);

  // 修改 4 · M0：会话表由主进程推；渲染端不再自己算"谁在跑"
  useEffect(() => {
    let alive = true;
    void window.api
      .getSessionBoard()
      .then((next) => {
        if (alive) setBoard(next as SessionBoardView);
      })
      .catch(() => undefined);
    // 修改 4 · M3：忙/闲以主进程的槽表为准。崩溃时 `agent_settled` 永远不会来，
    // 渲染端自己攒的 busy 就会一直挂着（输入框变成"追加"，发不出话）。
    const off = window.api.onSessionChanged((next) => {
      const view = next as SessionBoardView;
      setBoard(view);
      setBusyByRuntime((prev) => {
        const merged = { ...prev };
        for (const slot of view.slots) merged[slot.id] = slot.busy;
        return merged;
      });
    });
    const offOpen = window.api.onSessionOpened((payload) => {
      const file = (payload as { file?: string }).file;
      if (!file) return;
      setNotice(`排队的会话已空出位置：${file.split(/[\/]/).pop() ?? file}`);
      // 轮到它了：真要把它打开（此时才会有槽），而不是只弹一句提示
      if (openingRef.current?.queued && openingRef.current.file === file) {
        void loadSessionRef.current?.(file, { force: true });
      }
    });
    // 修改 4 · M3：崩溃中断、内核回收这类系统提示，主进程会同时推进中枢与界面；
    // 正在看着这段会话的人应当马上看到，不必切走再回来。
    const offNote = window.api.onSessionNote((payload) => {
      const { file, text } = payload as { file?: string; text?: string };
      if (!file || !text) return;
      if (currentFileRef.current && file !== currentFileRef.current) return;
      setMessages((prev) => [
        ...prev,
        { kind: "system", id: `note-${Date.now()}`, text },
      ]);
    });
    // 修改 4 · M2：内核按会话回收，关掉就没有变量了——这件事必须说出来
    const offReaped = window.api.onKernelReaped((payload) => {
      const file = (payload as { file?: string | null }).file;
      const name = file ? file.split(/[\/]/).pop() : "后台会话";
      setNotice(`「${name}」的内核空闲已关闭，变量已清空；下次运行代码会重新启动。`);
    });
    return () => {
      alive = false;
      off();
      offOpen();
      offReaped();
      offNote();
    };
  }, []);

  /** 某个会话文件在权威表里的那一行（标签状态点、未读都读它） */
  function sessionViewFor(file: string | null): SessionView | undefined {
    if (!file || !board) return undefined;
    return board.sessions.find((item) => item.file === file);
  }

  const activateRuntime = useCallback(
    async (id: string) => {
      activeRuntimeRef.current = id;
      setActiveRuntimeId(id);
      try {
        const list = (await window.api.activateRuntime(id)) as RuntimeView[];
        if (list) applyRuntimeList(list);
      } catch {
        // 主进程不可用时仍允许看本地缓冲
      }
      if (id !== "default" || !messagesByRuntime[id]) {
        try {
          const list = (await window.api.getRuntimeMessages(id)) as AgentMessage[];
          setMessagesFor(id, toMsgs(list));
        } catch {
          // runtime 可能刚被回收、正在 resume；等一拍再试一次
          await new Promise((resolve) => setTimeout(resolve, 900));
          try {
            const list = (await window.api.getRuntimeMessages(id)) as AgentMessage[];
            setMessagesFor(id, toMsgs(list));
          } catch {
            setMessagesFor(id, []);
          }
        }
      }
      try {
        const state = (await window.api.getRuntimeState(id)) as {
          model?: { provider?: string; id?: string };
          thinkingLevel?: ThinkingLevel | null;
        } | null;
        const m = state?.model;
        const usable = m && m.provider && m.id && m.provider !== "unknown" && m.id !== "unknown";
        setModelKey(usable ? `${m.provider}/${m.id}` : "");
        setThinkingLevel(state?.thinkingLevel ?? null);
        const stats = (await window.api.getRuntimeStats(id)) as SessionStats | null;
        if (stats) {
          setStats(stats);
          setStatsByRuntime((prev) => ({ ...prev, [id]: stats }));
        }
        setSessions(await window.api.getSessions(id));
      } catch {
        // 后台 runtime 可能还没就绪；保留当前显示
      }
    },
    [messagesByRuntime],
  );

  useEffect(() => {
    window.api.signalReady();
    void refreshSessions();
    void refreshSession();
    void refreshWorkspace();
    void refreshModels();
    void refreshBudget();
    window.api
      .getPolicy()
      .then((info) => setPolicy(info as PolicyInfo | null))
      .catch(() => setPolicy(null));

    const offEvent = window.api.onEvent((raw: PiStreamItem) => {
      if (raw.type === "response") return;
      // P2a：其他 runtime 的事件先丢掉，避免污染默认会话；P2b 会按 activeRuntimeId 分流
      const runtimeId = (raw as unknown as { runtimeId?: unknown }).runtimeId;
      const ev = raw as PiEvent;
      const evRuntime =
        typeof runtimeId === "string" && runtimeId ? runtimeId : activeRuntimeRef.current;
      if (evRuntime !== activeRuntimeRef.current) {
        // 后台会话的阶段记在它自己名下：切回去时才是对的，也不会污染当前会话的发送锁
        if (ev.type === "agent_start") setSubmitPhaseFor(evRuntime, "running");
        else if (ev.type === "agent_settled") setSubmitPhaseFor(evRuntime, "idle");
        applyBackgroundEvent(evRuntime, ev);
        return;
      }

      switch (ev.type) {
        case "queue_update":
          setQueue({ steering: ev.steering ?? [], followUp: ev.followUp ?? [] });
          return;
        case "agent_start":
          setBusy(true);
          setSubmitPhaseFor(evRuntime, "running");
          startClientPerf();
          return;
        case "agent_settled": {
          stopClientPerf();
          setBusy(false);
          setSubmitPhaseFor(evRuntime, "idle");
          toolUpdateAt.current = {};
          const intent = newSessionIntent.current;
          if (intent) {
            newSessionIntent.current = null;
            void (async () => {
              const ok = await window.api.newSession(activeRuntimeRef.current, undefined, mode).catch(() => false);
              if (ok) {
                setMessages((prev) => [...prev, { kind: "user", text: intent }]);
                await window.api.prompt(intent).catch(() => undefined);
              } else {
                setInput((prev) => joinTakeBack([intent], prev));
                setNotice("新开会话失败，这句已放回输入框");
              }
            })();
          }
          void refreshStats();
          void refreshState();
          void refreshSessions();
          void refreshTree();
          void refreshBudget();
          return;
        }
        case "message_start":
          if (ev.message.role === "assistant") {
            discardPendingText();
            setSubmitPhase("streaming");
            streamChars.current = 0;
            setMessages((prev) => [...prev, { kind: "assistant", text: "", id: nextMsgId() }]);
          }
          return;
        case "message_update": {
          const delta = ev.assistantMessageEvent;
          if (delta.type !== "text_delta" || !delta.delta) return;
          queueAssistantText(delta.delta);
          return;
        }
        case "message_end": {
          if (ev.message.role !== "assistant") return;
          discardPendingText();
          const errRaw = ev.message.errorMessage?.trim();
          if (errRaw || ev.message.stopReason === "error") {
            const info = describeModelError(errRaw || "模型没有返回内容（stopReason=error）");
            if (info) {
              setModelError(info);
              setMessages((prev) => [...prev, { kind: "system", text: modelErrorLine(info) }]);
            }
          }
          const text = textOf(ev.message.content);
          setMessages((prev) => {
            const next = [...prev];
            for (let i = next.length - 1; i >= 0; i--) {
              const cur = next[i];
              if (cur.kind === "assistant") {
                if (text) {
                  streamChars.current = text.length;
                  next[i] = { ...cur, text };
                } else if (!cur.text) next.splice(i, 1);
                return next;
              }
            }
            return prev;
          });
          return;
        }
        case "tool_execution_start":
          setMessages((prev) => [
            ...prev,
            {
              kind: "tool",
              id: ev.toolCallId,
              name: ev.toolName,
              args: JSON.stringify(ev.args),
              done: false,
              startedAt: Date.now(),
            },
          ]);
          return;
        case "tool_execution_update": {
          const now = Date.now();
          const last = toolUpdateAt.current[ev.toolCallId] ?? 0;
          if (now - last < 150) return;
          toolUpdateAt.current[ev.toolCallId] = now;
          const partial = textOf(ev.partialResult.content);
          if (!partial) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.kind === "tool" && m.id === ev.toolCallId ? { ...m, result: tailText(partial, 1200) } : m,
            ),
          );
          return;
        }
        case "tool_execution_end":
          setMessages((prev) => {
            const next = [...prev];
            for (let i = next.length - 1; i >= 0; i--) {
              const cur = next[i];
              if (cur.kind === "tool" && cur.id === ev.toolCallId) {
                delete toolUpdateAt.current[ev.toolCallId];
                const endedAt = Date.now();
                // 用户在本条开始之后按过停止 → 记为「已停止」，不计入失败
                const interrupted = abortedAt.current !== null && abortedAt.current >= (cur.startedAt ?? 0);
                next[i] = {
                  ...cur,
                  done: true,
                  endedAt,
                  isError: Boolean(ev.isError) && !interrupted,
                  ...(interrupted ? { interrupted: true } : {}),
                  result: textOf(ev.result.content).slice(0, 600),
                };
                return next;
              }
            }
            return prev;
          });
          return;
        case "extension_error":
          setMessages((prev) => [...prev, { kind: "system", text: ev.message }]);
          return;
        default:
          return;
      }
    });

    const offUpload = window.api.onUploadProgress((p) => {
      setUploading((cur) =>
        cur && cur.id === p.importId
          ? {
              ...cur,
              name: p.file,
              percent: p.totalBytes > 0 ? Math.round((p.copiedBytes / p.totalBytes) * 100) : 0,
            }
          : cur,
      );
    });

    const offTurn = window.api.onTurnPhase((ev) => {
      // 主进程在每条 pi:turn 上都带了 runtimeId；没有就当成当前会话
      const rid = (ev as { runtimeId?: string }).runtimeId ?? activeRuntimeRef.current;
      switch (ev.phase) {
        case "accepted":
          setSubmitPhaseFor(rid, (p) => (p === "idle" ? p : "accepted"));
          return;
        case "preparing":
          setSubmitPhaseFor(rid, (p) => (p === "idle" ? p : "preparing"));
          return;
        case "started":
          setSubmitPhaseFor(rid, "running");
          if (rid === activeRuntimeRef.current) setBusy(true);
          return;
        case "first_token":
          setSubmitPhaseFor(rid, "streaming");
          return;
        case "settled":
          setSubmitPhaseFor(rid, "idle");
          return;
        case "failed":
          // 具体原因由 prompt 返回值收尾（未送达标记 + 输入恢复）；这里只解除锁定
          setSubmitPhaseFor(rid, "idle");
          return;
        default:
          return;
      }
    });

    const applyReady = (ready: boolean) => {
      const was = piReadyRef.current;
      piReadyRef.current = ready;
      setPiReady(ready);
      // 第一次真正可响应时补拉一次：启动期的请求多半已经超时
      if (ready && !was) {
        void refreshSession();
        void refreshModels();
      }
    };
    const offPiReady = window.api.onPiReady(applyReady);
    void window.api.isPiReady().then(applyReady).catch(() => undefined);

    const offStatus = window.api.onStatus((s) => {
      setStatus(s);
      if (s === "starting" || s === "restarting" || s === "stopped" || s === "error") {
        applyReady(false);
      }
      // pi 重启完成后模型列表可能变了（例如刚加了 provider）
      if (s === "ready") void refreshModels();
    });
    const offError = window.api.onError((e) => setAppError(e));
    const offWorkspace = window.api.onWorkspace((info) => {
      setWorkspace(info);
      void refreshSession();
      void refreshSessions();
      void refreshTree();
      void refreshBudget();
    });
    const offPolicy = window.api.onPolicyChanged((info) => setPolicy(info as PolicyInfo));
    const offApproval = window.api.onApproval((req) => setApproval(req as ApprovalRequest));
    const offApprovalResolved = window.api.onApprovalResolved((info) => {
      setApproval((cur) => (cur && cur.id === info.requestId ? null : cur));
    });
    setStatus("ready");
    return () => {
      offEvent();
      offTurn();
      offUpload();
      offPiReady();
      offStatus();
      offError();
      offWorkspace();
      offApproval();
      offApprovalResolved();
      offPolicy();
    };
  }, [refreshSessions, refreshSession, refreshStats, refreshState, refreshTree, refreshBudget, refreshWorkspace, queueAssistantText, discardPendingText]);

  // 用 layout effect：首帧之前就把 data-mode / data-theme 写上，避免启动闪一下旧配色
  useLayoutEffect(() => {
    const attrs = modeAttributes(mode, themeMode);
    const root = document.documentElement;
    root.dataset.mode = attrs.mode;
    root.dataset.theme = attrs.theme;
    saveUiState({ themeMode });
  }, [mode, themeMode]);

  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOverlay(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay]);

  useEffect(() => {
    const onChange = () => void refreshModels();
    window.addEventListener("omcp:models-changed", onChange);
    return () => window.removeEventListener("omcp:models-changed", onChange);
  }, [refreshModels]);

  useEffect(() => {
    if (!menuFor) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".session-menu") || target?.closest(".session-more")) return;
      setMenuFor(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuFor]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // 页签只收当前工作区里真实存在的会话文件，否则换工作区后旧路径会残留
  useEffect(() => {
    if (!sessions.length) return;
    const valid = new Set(sessions.map((s) => s.sessionFile));
    setOpenTabs((prev) => pruneTabs(prev, valid, currentFile));
  }, [sessions, currentFile]);

  useEffect(() => {
    try {
      localStorage.setItem(TABS_KEY, JSON.stringify(openTabs));
    } catch {
      // 隐私模式下写不进去，页签仍可用
    }
  }, [openTabs]);

  const loadTreeDir = useCallback((path: string) => window.api.listFiles(path), []);

  const toggleDir = useCallback((path: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  function openFromTree(path: string) {
    setSelectedPath(path);
    void selectFile(path);
  }

  /** M2-06：从日志里的 `path:line` 跳过去 */
  function openFileAtLine(path: string, line: number) {
    revealInTree(path);
    void selectFile(path, line);
  }

  /** 产物面板的「在文件中显示」：先逐级展开父目录，再选中并预览 */
  function revealInTree(path: string) {
    const segments = path.split("/").filter(Boolean);
    const parents = [""];
    for (let i = 1; i < segments.length; i++) parents.push(segments.slice(0, i).join("/"));
    setExpandedDirs((prev) => new Set([...prev, ...parents]));
    setSelectedPath(path);
    setDockTab("files");
    void selectFile(path);
  }

  /** 读过的存储键：避免“加载前”的初始值把旧展开状态覆盖掉 */
  const fileTreeLoaded = useRef<string | null>(null);

  // 换工作区：展开状态按工作区分键读取；选中与预览清空
  useEffect(() => {
    const root = workspace?.root ?? "";
    setSelectedPath(null);
    setPreview(null);
    setFileInfo(null);
    if (!root) {
      fileTreeLoaded.current = null;
      setExpandedDirs(new Set([""]));
      return;
    }
    let next = new Set<string>([""]);
    try {
      const raw = localStorage.getItem(fileTreeKey(root));
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (Array.isArray(parsed)) {
        for (const item of parsed) if (typeof item === "string") next.add(item);
      }
    } catch {
      // 坏数据就当没存过
    }
    fileTreeLoaded.current = root;
    setExpandedDirs(next);
  }, [workspace?.root]);

  useEffect(() => {
    const root = workspace?.root;
    if (!root || fileTreeLoaded.current !== root) return;
    try {
      localStorage.setItem(fileTreeKey(root), JSON.stringify([...expandedDirs].slice(0, 200)));
    } catch {
      // 写不进去只影响下次展开状态
    }
  }, [expandedDirs, workspace?.root]);

  async function selectFile(path: string, line?: number) {
    setPreviewLine(line ?? null);
    setPreviewLoading(true);
    const [info, content] = await Promise.all([
      window.api.statFile(path).catch(() => null),
      window.api.readFile(path).catch(() => null),
    ]);
    setFileInfo(info ?? null);
    setPreview(
      content ?? { path, kind: "binary", size: 0, error: "读取失败" },
    );
    setPreviewLoading(false);
  }

  /** 只看光标前的内容：`@` 后面可以带目录，比如 `data/pro` */
  function updateMention(value: string, caret: number) {
    setMention(parseMention(value, caret));
  }

  // 补全只查一层：query 里的目录部分走 fs:list，文件部分做前缀匹配
  useEffect(() => {
    if (!mention) {
      setMentionEntries([]);
      return;
    }
    let cancelled = false;
    const { dir, prefix } = mentionQueryParts(mention.query);
    const timer = setTimeout(() => {
      void window.api
        .listFiles(dir)
        .catch(() => null)
        .then((res) => {
          if (cancelled) return;
          if (!res || res.error) {
            setMentionEntries([]);
            return;
          }
          setMentionEntries(
            res.entries.filter((e) => e.name.toLowerCase().startsWith(prefix)).slice(0, 20),
          );
          setMentionIndex(0);
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mention]);

  function acceptMention(entry: FileEntry) {
    if (!mention) return;
    const caret = textareaRef.current?.selectionStart ?? input.length;
    const insert = mentionInsert(entry);
    const applied = applyMention(input, caret, mention, insert);
    setInput(applied.value);
    setMention(null);
    setMentionEntries([]);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(applied.caret, applied.caret);
    });
  }

  /** 量一次"现在在不在底部"，顺带维护角标 */
  const measureAtBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const near = isNearBottom(el.scrollTop, el.scrollHeight, el.clientHeight);
    atBottomRef.current = near;
    setAtBottom(near);
    if (near) setNewWhileAway(0);
  }, []);

  /** 用户自己滚：rAF 节流，别在每个 scroll 事件里 setState */
  const onListScroll = useCallback(() => {
    if (listScrollRaf.current) return;
    listScrollRaf.current = requestAnimationFrame(() => {
      listScrollRaf.current = 0;
      measureAtBottom();
    });
  }, [measureAtBottom]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = listRef.current;
    if (!el) return;
    const reduced =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduced ? "smooth" : "auto" });
    atBottomRef.current = true;
    setAtBottom(true);
    setNewWhileAway(0);
  }, []);

  // 换会话：回到"在底部"，并清掉上一段的角标与计数基线
  useEffect(() => {
    atBottomRef.current = true;
    setAtBottom(true);
    setNewWhileAway(0);
    prevMsgCount.current = 0;
  }, [currentFile]);

  // 尺寸变化（窗口、右坞、折叠工具卡）后重新判定，别"明明在底部却显示按钮"
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measureAtBottom());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureAtBottom]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const pending = pendingScroll.current;
    if (pending && pending.file === currentFile) {
      el.scrollTop = pending.top;
      pendingScroll.current = null;
      return;
    }
    // 修改四：**只在本来就在底部时**才跟随；往上翻历史时不抢滚动
    if (atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [shownMessages, currentFile]);

  // 离开底部后新来的消息计入角标（按条数增量算，不重算总数）
  useEffect(() => {
    const len = shownMessages.length;
    const added = Math.max(0, len - prevMsgCount.current);
    prevMsgCount.current = len;
    if (added > 0 && !atBottomRef.current) {
      setNewWhileAway((prev) => unreadAfter(prev, added, false));
    }
  }, [shownMessages.length]);

  useEffect(() => {
    if (!imagePreview) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setImagePreview(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [imagePreview]);

  function startClientPerf() {
    // 默认不采样：只有自检/诊断显式打开 window.__omcpPerfEnabled 才跑
    if ((window as unknown as { __omcpPerfEnabled?: boolean }).__omcpPerfEnabled !== true) return;
    if (clientPerf.current) return;
    const state = { start: performance.now(), longTasks: 0, longMs: 0, frames: 0, maxGap: 0, over50: 0 };
    clientPerf.current = state;
    try {
      const po = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          state.longTasks += 1;
          state.longMs += entry.duration;
        }
      });
      po.observe({ entryTypes: ["longtask"] });
      clientObserver.current = po;
    } catch {
      // 老 Chromium 没有 longtask，只保留帧间隔
    }
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const gap = now - last;
      last = now;
      state.frames += 1;
      if (gap > state.maxGap) state.maxGap = gap;
      if (gap > 50) state.over50 += 1;
      clientRaf.current = requestAnimationFrame(tick);
    };
    clientRaf.current = requestAnimationFrame(tick);
  }

  function stopClientPerf() {
    const s = clientPerf.current;
    clientPerf.current = null;
    if (clientRaf.current !== null) cancelAnimationFrame(clientRaf.current);
    clientRaf.current = null;
    clientObserver.current?.disconnect();
    clientObserver.current = null;
    if (!s) return;
    const elapsedMs = Math.round(performance.now() - s.start);
    const metrics = {
      elapsedMs,
      frames: s.frames,
      avgFrameGapMs: s.frames > 0 ? Math.round((elapsedMs / s.frames) * 10) / 10 : null,
      longTasks: s.longTasks,
      longMs: Math.round(s.longMs),
      longTaskSupported:
        typeof PerformanceObserver !== "undefined" &&
        PerformanceObserver.supportedEntryTypes.includes("longtask"),
      maxFrameGapMs: Math.round(s.maxGap),
      framesOver50ms: s.over50,
    };
    (window as unknown as { __omcpPerf?: unknown }).__omcpPerf = metrics;
  }

  /** 失败收尾：标记未送达、把文字放回输入框；预检失败时不再重复追加系统消息 */
  function failSend(
    detail: string,
    hint = "",
    addSystem = true,
    runtimeId: string = activeRuntimeRef.current,
  ) {
    const pending = pendingUser.current[runtimeId];
    delete pendingUser.current[runtimeId];
    setSubmitPhaseFor(runtimeId, "idle");
    // 失败的那句话写回**它自己的**那份转录；只有它正显示着才回填输入框
    const visible = runtimeId === activeRuntimeRef.current;
    if (pending) {
      setMessagesFor(runtimeId, (prev) =>
        prev.map((m) => (m.kind === "user" && m.id === pending.id ? { ...m, failed: true } : m)),
      );
      if (visible) {
        setInput((prev) => joinTakeBack([pending.text], prev));
        if (currentFile) draftsRef.current[currentFile] = pending.text;
        if (pending.attachments.length) setAttachments(pending.attachments);
      }
    }
    if (addSystem) {
      setMessagesFor(runtimeId, (prev) => [...prev, { kind: "system", text: detail + hint }]);
    }
  }

  async function send(mode: "prompt" | "steer" | "followUp") {
    const text = input.trim();
    const blocked = sendBlockReason({
      text,
      phase: submitPhase,
      busy,
      slotReady,
      queued: Boolean(opening?.queued),
      opening: Boolean(opening) && !opening?.queued,
    });
    if (blocked === "empty") return;
    if (blocked) {
      setNotice(
        blocked === "queued"
          ? "这段会话还在排队等名额，轮到了会自动打开"
          : blocked === "opening"
            ? "这个会话还在连接，稍等一下再发送"
            : blocked === "in-flight"
              ? "这段会话自己的上一轮还没结束，等它收尾再发"
              : blocked === "busy"
                ? "这段会话正在跑一轮，可以用「排队」或「追加」"
                : "这个会话的 pi 正在启动，请稍候再发送",
      );
      return;
    }
    if (!modelKey) {
      // 默认不预置模型：先让用户选，避免发出去只拿到一个底层报错
      setNotice(
        models.length === 0
          ? "还没有可用模型：到设置里添加 provider，或在右上角选择"
          : "还没有选择模型：右上角选一个再发送",
      );
      if (models.length === 0) setOverlay("settings");
      else modelSelectRef.current?.focus();
      return;
    }
    const isPrompt = mode === "prompt";

    // 这一句话归哪个槽，从这里开始就定死：预检要 await，期间用户可能切走
    const runtimeId = activeRuntimeRef.current;
    const msgId = nextMsgId();
    const pendingAttachments = attachments;
    if (isPrompt) {
      pendingUser.current[runtimeId] = { id: msgId, text, attachments: pendingAttachments };
      setSubmitPhaseFor(runtimeId, "submitting");
    }
    setMessages((prev) => [
      ...prev,
      {
        kind: "user",
        text,
        id: msgId,
        ...(isPrompt && pendingAttachments.length ? { attachments: pendingAttachments } : {}),
        ...(isPrompt && !modelSupportsImage && pendingAttachments.length ? { textOnly: true } : {}),
      },
    ]);
    setInput("");
    setMention(null);
    setMentionEntries([]);
    // 发出去就不再算草稿，否则切走再切回来会把已发送的文字又填回输入框
    if (currentFile) draftsRef.current[currentFile] = "";
    setAttachments([]);
    // 修改四：自己说的话必须看得见——无论此刻翻到哪
    atBottomRef.current = true;
    setAtBottom(true);
    setNewWhileAway(0);
    requestAnimationFrame(() => scrollToBottom(false));

    if (isPrompt) {
      // 发送前预检：缺凭据 / 地址不对 / 模型不存在就别发，直接告诉用户怎么修
      const [provider, ...modelParts] = modelKey.split("/");
      const modelId = modelParts.join("/");
      try {
        const pf = (await window.api.modelPreflight(provider, modelId)) as {
          ok: boolean;
          reason: string;
          message: string;
          fix?: string;
        };
        if (!pf.ok) {
          setModelError(describeModelError(pf.message) ?? { kind: "unknown", title: pf.message, detail: "" });
          if (pf.fix === "add_key" || pf.fix === "confirm_connection") {
            setNotice(pf.message + "：已打开连接设置");
            setSetupProvider(provider);
          } else {
            setNotice(pf.message);
            modelSelectRef.current?.focus();
          }
          failSend(pf.message, "", false, runtimeId);
          return;
        }
      } catch {
        // 预检自身失败不阻断发送：pi 那边还有一道真实校验
      }
      setModelError(null);
      setSubmitPhaseFor(runtimeId, "accepted");
    }

    try {
      const res =
        mode === "steer"
          ? await window.api.steer(text, runtimeId)
          : mode === "followUp"
            ? await window.api.followUp(text, runtimeId)
            : await window.api.prompt(
                text,
                pendingAttachments.length
                  ? pendingAttachments.map((a): ImageAttachment => ({
                      type: "image",
                      data: a.data,
                      mimeType: a.mimeType,
                    }))
                  : undefined,
                undefined,
                runtimeId,
              );
      if (!res.ok) {
        // pi 的拒绝原因要原样给出来（例如缺密钥、未知 provider），
        // 只说“消息未被接受”等于把唯一有用的信息丢掉。
        const detail = res.error ?? "pi 未说明原因";
        const hint = /no api key/i.test(detail)
          ? `
提示：去「设置 → 模型注册表」给这个 provider 保存密钥；改完密钥会自动重启 pi。`
          : /unknown provider|model not found/i.test(detail)
            ? `
提示：pi 不认识这个 provider/模型，去「设置 → 模型注册表」确认已保存并同步到 models.json。`
            : "";
        if (isPrompt) failSend(`消息未被接受：${detail}`, hint, true, runtimeId);
        else setMessages((prev) => [...prev, { kind: "system", text: `消息未被接受：${detail}${hint}` }]);
        return;
      }
      if (isPrompt) delete pendingUser.current[runtimeId];
    } catch {
      if (isPrompt) failSend("发送失败，请检查 pi 状态", "", true, runtimeId);
      else setMessages((prev) => [...prev, { kind: "system", text: "发送失败，请检查 pi 状态" }]);
    }
  }

  /** 取回待发：文本回到输入框，转写里对应的气泡一起撤掉 */
  async function takeBackQueue(toInput = true): Promise<string[]> {
    const res = await window.api.clearQueue(activeRuntimeRef.current).catch(() => ({ ok: false, steering: [], followUp: [] }));
    const texts = [...res.steering, ...res.followUp];
    if (!texts.length) return [];
    setQueue(EMPTY_QUEUE);
    if (toInput) setInput((prev) => joinTakeBack(texts, prev));
    setMessages((prev) => removeQueuedMessages(prev, texts) as typeof prev);
    return texts;
  }

  /** 某一条立刻转向：取回全部，再按原顺序重投（pi 的队列没有单条 id） */
  async function redirectQueued(index: number) {
    const texts = await takeBackQueue(false);
    if (!texts.length) return;
    const plan = planRedirect({ steering: [], followUp: texts }, index);
    if (!plan) return;
    setMessages((prev) => [...prev, ...texts.map((text) => ({ kind: "user" as const, text }))]);
    await window.api.steer(plan.steer, activeRuntimeRef.current).catch(() => undefined);
    for (const text of plan.followUp) await window.api.followUp(text, activeRuntimeRef.current).catch(() => undefined);
  }

  /** 这一轮结束后另起会话：其余几条放回输入框，不静默丢 */
  async function queueToNewSession(index: number) {
    const texts = await takeBackQueue(false);
    const target = texts[index];
    if (!target) return;
    const rest = texts.filter((_, i) => i !== index);
    if (rest.length) setInput((prev) => joinTakeBack(rest, prev));
    newSessionIntent.current = target;
    setNotice("这一轮结束后会新开会话并发送这句");
  }

  async function changeModel(provider: string, modelId: string): Promise<{ ok: boolean; error?: string }> {
    // 只有 pi 真的接受了才更新界面：没配 key 或模型不存在时不能显示成换过了
    const res = await window.api.setModel(provider, modelId, activeRuntimeRef.current).catch((err: unknown) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    if (res.ok) {
      if (activeRuntimeRef.current === "default") await refreshState();
      else setModelKey(`${provider}/${modelId}`);
      return { ok: true };
    }
    setModelError(describeModelError(res.error ?? "切换模型失败"));
    return { ok: false, error: res.error ?? "切换模型失败" };
  }

  /** 顶栏推理强度：只有 pi 接受才更新显示（与切模型同一纪律） */
  async function changeThinkingLevel(level: ThinkingLevel): Promise<{ ok: boolean; error?: string }> {
    const res = await window.api.setThinkingLevel(level, activeRuntimeRef.current).catch((err: unknown) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    if (res.ok) {
      setThinkingLevel(level);
      return { ok: true };
    }
    return { ok: false, error: res.error ?? "切换推理强度失败" };
  }

  const loadThinkingLevels = useCallback((): Promise<ThinkingLevel[]> => {
    // 不在这里吞异常：「pi 未响应」与「模型没有可调档位」必须能被组件区分
    return window.api.getThinkingLevels(activeRuntimeRef.current);
  }, []);

  /** 模型明确标 reasoning:false 时隐藏下拉；列表里查不到就保留（不拿“未知”当“不支持”） */
  const thinkingSupported = useMemo(() => {
    if (!modelKey) return false;
    const cut = modelKey.indexOf("/");
    if (cut <= 0) return false;
    const provider = modelKey.slice(0, cut);
    const id = modelKey.slice(cut + 1);
    const hit = models.find((m) => m.provider === provider && m.id === id);
    return hit ? hit.reasoning !== false : true;
  }, [modelKey, models]);

  async function abort() {
    abortedAt.current = Date.now();
    setBusy(false);
    setStatus("ready");
    await window.api.abort(activeRuntimeRef.current).catch(() => undefined);
  }

  /**
   * 切到一个会话（修改 4 · M0；修改 5 · S5 改成两段式）。
   *
   * **第一段（立即）**：标签切过去、把中枢里的转写快照直接画出来。
   * 这一步只读主进程内存，不动 pi 进程，所以点击即响应。
   *
   * **第二段（后台）**：`openSession` 去叫醒/新建槽，可能要 spawn 并等就绪。
   * 这期间历史已经在了（只能读），输入框锁着——否则会发给上一个会话。
   *
   * 远端不再走 `switch_session`（它会中断在飞的回合），见 `session:open`。
   */
  async function loadSession(file: string, opts: { force?: boolean } = {}) {
    if (file === currentFile && !opts.force) return;
    if (currentFile) {
      draftsRef.current[currentFile] = input;
      scrollRef.current[currentFile] = listRef.current?.scrollTop ?? 0;
    }
    const seq = ++loadSeq.current;

    // 一段：先把视图切过去，并尝试用中枢快照立刻出内容
    ensureTab(file);
    setCurrentFile(file);
    setOpening({ file });
    let early: { items?: ChatItem[]; cold?: boolean } | null = null;
    try {
      early = (await window.api.getTranscript(file)) as {
        items?: ChatItem[];
        cold?: boolean;
      } | null;
    } catch {
      early = null;
    }
    if (seq !== loadSeq.current) return;
    const earlyItems = Array.isArray(early?.items) ? early!.items! : [];
    if (early && !early.cold && earlyItems.length) setTranscriptPreview({ file, items: earlyItems });
    else setTranscriptPreview(null);

    // 二段：真正打开（可能要 spawn + 等 ready）
    let result: SessionOpenView;
    try {
      result = (await window.api.openSession(file)) as SessionOpenView;
    } catch (error) {
      if (seq === loadSeq.current) {
        setOpening(null);
        setNotice(`打不开这个会话：${error instanceof Error ? error.message : String(error)}`);
      }
      return;
    }
    if (seq !== loadSeq.current) return;
    if (result?.board) setBoard(result.board);
    if (result?.kind === "queued") {
      // 关键：这里**不能**把 opening 清掉。activeRuntime 还停在上一个槽上，
      // 清了就会解锁输入框，而发出去的消息会落到上一个会话里。
      setOpening({ file, queued: true });
      setNotice(
        `同时运行的会话已达上限，已排队（第 ${result.position ?? 1} 位）；空出名额会自动打开，先别在这段里发送。`,
      );
      return;
    }
    if (result?.slotId) {
      // 复用已有的一整套加载（消息 / 模型 / 统计 / 会话列表），它按 runtimeId 取数
      await activateRuntime(result.slotId);
      // 修改 4 · M1：主进程的转录中枢里如果有这段，就用它整段覆盖——
      // 它包含后台期间发生的全部事件（工具卡片、流式文本、系统提示），
      // 而 pi 的 get_messages 只给消息，展示态要重算一遍。
      await applyHubTranscript(result.slotId, file);
      // 槽里若还是空的（冷启时 get_messages 失败/无内容），把预览这份留下，别闪成空白
      if (earlyItems.length) {
        setMessagesByRuntime((prev) =>
          prev[result.slotId!]?.length ? prev : { ...prev, [result.slotId!]: earlyItems as unknown as Msg[] },
        );
      }
    } else {
      await refreshSession();
    }
    // 槽没在跑 → 这一段不该残留"流式中"这类阶段（老版本全局阶段串台的兜底）
    if (result?.slotId) {
      const slotBusy = result.board?.slots.find((slot) => slot.id === result.slotId)?.busy;
      if (!slotBusy) setSubmitPhaseFor(result.slotId, "idle");
    }
    setTranscriptPreview(null);
    setOpening(null);
    // 修改 5 · C1：这段会话可能属于另一个工作区——视图已被主进程换过去，
    // 这里把工作区信息与文件树跟上，否则侧栏还写着旧工作区
    await refreshWorkspace();
    void refreshTree();
    // 只在有存过的位置时接管滚动，否则让它滚到底
    if (file in scrollRef.current) pendingScroll.current = { file, top: scrollRef.current[file] };
    await refreshSessions();
    setInput(draftsRef.current[file] ?? "");
  }
  // 每次渲染都指向最新闭包（排队轮到时会从只注册一次的 effect 里调它）
  loadSessionRef.current = loadSession;

  /**
   * 用转录中枢的快照覆盖某个槽的消息列表（修改 4 · M1）。
   * `cold` = 中枢里还没有这段（重启后第一次打开），这时保留前面的 pi 拉取结果。
   */
  async function applyHubTranscript(slotId: string, file: string): Promise<void> {
    try {
      const shot = (await window.api.getTranscript(file)) as
        | { items: ChatItem[]; cold: boolean }
        | null;
      if (shot && !shot.cold && shot.items.length > 0) {
        setMessagesFor(slotId, shot.items as unknown as Msg[]);
      }
    } catch {
      // 中枢不可用时用 pi 拉来的那份，不影响使用
    }
  }

  function ensureTab(file: string) {
    // 超上限时 pushTab 会丢最早的页签（只影响页签，不动会话文件）——告知一声
    if (!openTabs.includes(file) && openTabs.length >= TABS_MAX) {
      setNotice(`页签最多 ${TABS_MAX} 个，已收起最早的一个；会话文件未删除，可从列表重新打开。`);
    }
    setOpenTabs((prev) => pushTab(prev, file));
  }

  async function closeTab(file: string) {
    const idx = openTabs.indexOf(file);
    if (idx < 0) return;
    const rest = openTabs.filter((f) => f !== file);
    if (rest.length === 0) return; // 至少留一个页签
    if (file === currentFile) {
      // 忙也能切走（这正是 M0 要的行为）；先把视图挪到相邻标签
      await loadSession(rest[Math.min(idx, rest.length - 1)]);
    }
    // 关标签才回收：没在跑的会话，槽一起关掉；在跑的就留在后台
    const view = sessionViewFor(file);
    if (!view || !view.busy) {
      try {
        const next = (await window.api.closeSession(file)) as SessionBoardView;
        setBoard(next);
      } catch {
        // 关不掉就留着，下次再关
      }
    }
    setOpenTabs(rest);
  }

  function tabLabel(file: string): string {
    const entry = sessionMeta[sessionFileKey(file)];
    if (entry?.title) return entry.title;
    const summary = sessions.find((s) => s.sessionFile === file);
    if (summary) return summary.sessionId.slice(0, 8);
    return sessionFileKey(file).replace(/\.jsonl$/i, "").slice(0, 8);
  }

  async function commitRename(file: string) {
    if (renameCancelled.current) {
      renameCancelled.current = false;
      return;
    }
    if (renamingFile !== file) return;
    setRenamingFile(null);
    const res = await window.api.setSessionMeta(file, { title: renameValue }).catch(() => ({ ok: false, error: "重命名失败" }));
    if (!res.ok) setNotice(res.error || "重命名失败");
    await refreshSessions();
  }

  async function toggleArchive(file: string, archived: boolean) {
    const res = await window.api.setSessionMeta(file, { archived }).catch(() => ({ ok: false, error: "归档失败" }));
    if (!res.ok) setNotice(res.error || "归档失败");
    await refreshSessions();
  }

  async function togglePin(file: string, pinned: boolean) {
    const res = await window.api
      .setSessionMeta(file, { pinned })
      .catch(() => ({ ok: false, error: "置顶失败" }));
    if (!res.ok) setNotice(res.error || "置顶失败");
    await refreshSessions();
  }

  /** 行内菜单的克隆/导出/树：必要时先切到目标会话 */
  async function withSession(file: string, fn: () => void | Promise<void>) {
    if (busy) {
      setNotice("正在运行，先停止再操作");
      return;
    }
    if (file !== currentFile) await loadSession(file);
    await fn();
  }

  async function cloneFrom(file: string) {
    await withSession(file, cloneCurrent);
  }

  async function exportFrom(file: string) {
    await withSession(file, exportHtml);
  }

  async function openTree(file: string) {
    await withSession(file, () => {
      setTab("tree");
    });
  }

  async function removeSession(file: string) {
    if (!window.confirm("把这段会话移到 .omcp/trash/sessions？会话文件不会立即删除。")) return;
    const res = await window.api.deleteSession(file).catch(() => ({ ok: false, error: "删除失败" }));
    if (!res.ok) {
      setNotice(res.error || "删除失败");
      return;
    }
    setNotice("已移到回收站");
    await refreshSessions();
    await refreshWorkspaceIndex();
  }

  async function newSession() {
    if (busy) return;
    const ok = await window.api.newSession(activeRuntimeRef.current, undefined, mode).catch(() => false);
    if (ok) {
      discardPendingText();
      setMessages([]);
      setStats(null);
      setCurrentFile(null);
      await refreshSessions();
      await refreshState();
    }
  }

  /**
   * 在另一个工作区新建会话（修改 5 · D2）。
   *
   * 先把视图切过去（主进程只改指针，不停任何槽），再在那个工作区里要一个槽。
   * 新会话的文件名由 pi 建完后回报，这里统一走 `loadSession`，
   * 避免再写一份“加载会话”的逻辑。
   */
  async function newSessionIn(root: string) {
    if (busy) return;
    let ok = false;
    try {
      ok = await window.api.newSession(undefined, root, mode);
    } catch (error) {
      setNotice(`新建会话失败：${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (!ok) {
      setNotice("新建会话失败：pi 没有接上");
      return;
    }
    discardPendingText();
    setMessages([]);
    setStats(null);
    setCurrentFile(null);
    await refreshWorkspace();
    await refreshSessions();
    try {
      const current = (await window.api.getCurrentSession()) as { file?: string | null } | null;
      if (current?.file) await loadSession(current.file);
    } catch {
      // 拿不到就保持空会话，用户发一句话就会落盘
    }
    void refreshTree();
    void refreshBudget();
  }

  async function cloneCurrent() {
    if (busy) return;
    const r = await window.api.clone(activeRuntimeRef.current).catch(() => ({ cancelled: true }));
    if (!r.cancelled) {
      await refreshSession();
      await refreshSessions();
      setNotice("已克隆当前分支");
    }
  }

  async function forkFrom(entryId: string) {
    if (busy) return;
    if (!confirm("从这条消息创建分支？当前会话会切换到这个分支。")) return;
    const r: ForkResult = await window.api.fork(entryId, activeRuntimeRef.current).catch(() => ({ cancelled: true }));
    if (r.cancelled) {
      setNotice("分支创建被取消");
      return;
    }
    await refreshSession();
    await refreshSessions();
    setNotice(r.persisted === false ? "分支已创建，文件尚未落盘；发一条消息后会写入" : "已创建分支");
  }

  async function exportHtml() {
    const path = await window.api.exportHtml().catch(() => null);
    setNotice(path ? "已导出：" + path : "导出失败");
  }

  async function restartPi() {
    await window.api.restart().catch(() => undefined);
    setNotice("正在重启 pi…");
  }

  async function pickWorkspace() {
    const result = await window.api.pickWorkspace().catch(() => null);
    if (!result) return;
    await refreshWorkspace();
    await refreshSession();
    await refreshSessions();
    await refreshTree();
    await refreshBudget();
  }

  const modelSupportsImage = (() => {
    if (!modelKey) return true;
    const found = models.find((m) => `${m.provider}/${m.id}` === modelKey);
    if (!found) return true;
    return Boolean(found.input?.includes("image"));
  })();

  const imageLimits = {
    maxCount: UPLOAD_IMAGE_MAX_COUNT,
    maxBytes: UPLOAD_IMAGE_MAX_BYTES,
    totalBytes: UPLOAD_IMAGE_TOTAL_BYTES,
  };

  /**
   * 把一批图片并进待发列表（修改一）。
   *
   * 读 `attachmentsRef` 的**最新值**再合并，所以两次粘贴挨着也不会互相覆盖；
   * 超限的逐条给理由——静默丢一张比多一张更让人困惑。
   */
  const pushImages = useCallback((incoming: PendingImage[]) => {
    if (incoming.length === 0) return;
    const { list, rejected } = mergeImages(attachmentsRef.current, incoming, imageLimits);
    attachmentsRef.current = list;
    setAttachments(list);
    if (rejected.length > 0) {
      const first = rejected[0]?.reason ?? "超出限制";
      setNotice(
        `已忽略 ${rejected.length} 张图片（${first}）；已附 ${list.length}/${UPLOAD_IMAGE_MAX_COUNT} 张`,
      );
    }
  }, []);

  const addImageFiles = useCallback(
    async (files: File[]) => {
      const images = files.filter((f) => f.type.startsWith("image/"));
      if (images.length === 0) return;
      // 先把所有文件读完再一次性合并——中途不写状态，就没有"半成品列表"
      const incoming: PendingImage[] = [];
      const tooBig: string[] = [];
      for (const file of images) {
        if (file.size > UPLOAD_IMAGE_MAX_BYTES) {
          tooBig.push(file.name || "粘贴的图片");
          continue;
        }
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        incoming.push({
          id: `${file.name || "paste"}-${Date.now().toString(36)}-${incoming.length}`,
          data: btoa(binary),
          mimeType: file.type || "image/png",
          size: file.size,
        });
      }
      if (tooBig.length > 0) {
        const names = tooBig.slice(0, 2).join("、");
        setNotice(
          `已忽略 ${tooBig.length} 张超过 ${Math.round(UPLOAD_IMAGE_MAX_BYTES / 1024 / 1024)} MB 的图片：${names}`,
        );
      }
      pushImages(incoming);
    },
    [pushImages],
  );

  /** 图片对话框选中的项：data 已由主进程读好（修改一：同样走合并规则） */
  function addPickedImages(picked: PickedUpload[]) {
    const incoming: PendingImage[] = [];
    for (const f of picked) {
      if (!f.data) continue;
      incoming.push({
        id: `pick-${Date.now().toString(36)}-${incoming.length}`,
        data: f.data,
        mimeType: f.mimeType ?? "image/png",
        ...(typeof f.size === "number" ? { size: f.size } : {}),
      });
    }
    pushImages(incoming);
  }

  /** 在光标处插入 @ 引用；路径不能含空白（外部/含空格文件已复制为安全名） */
  function insertReferences(paths: string[]) {
    const clean = [...new Set(paths.filter(Boolean))].filter(
      (p) => !input.includes(`@${p}`),
    );
    if (clean.length === 0) {
      setNotice("已在输入框中");
      return;
    }
    setInput((prev) => {
      const el = textareaRef.current;
      const caret = el?.selectionStart ?? prev.length;
      const before = prev.slice(0, caret);
      const pad = before.length > 0 && !/\s$/.test(before) ? " " : "";
      const text = clean.map((p) => `@${p} `).join("");
      const next = before + pad + text + prev.slice(caret);
      requestAnimationFrame(() => {
        const pos = (before + pad + text).length;
        el?.focus();
        el?.setSelectionRange(pos, pos);
      });
      return next;
    });
    setNotice(`已引用 ${clean.length} 个文件`);
  }

  /** 外部/含空格文件：复制到 .omcp/uploads，成功后插入引用 */
  async function importPaths(paths: string[], totalBytes = 0) {
    if (paths.length === 0) return;
    if (
      totalBytes > 1024 * 1024 * 1024 &&
      !window.confirm(
        `将复制约 ${(totalBytes / 1024 / 1024 / 1024).toFixed(1)} GB，可能需要较长时间。继续？`,
      )
    ) {
      return;
    }
    const importId = `u${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const name =
      paths.length === 1
        ? paths[0].split(String.fromCharCode(92)).join("/").split("/").pop() || "文件"
        : `${paths.length} 个文件`;
    setUploading({ id: importId, name, percent: 0 });
    try {
      const res = await window.api.importUploads(paths, importId);
      if (res.files.length > 0) insertReferences(res.files);
      if (!res.ok) setNotice(res.error ?? "部分文件上传失败");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(null);
    }
  }

  async function pickUpload(kind: UploadKind) {
    if (!workspace) {
      setNotice("先打开工作区");
      return;
    }
    let res;
    try {
      res = await window.api.pickUpload(kind);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "打开文件对话框失败");
      return;
    }
    if (res.canceled) return;
    if (res.rejected && res.rejected.length > 0) {
      setNotice(
        `未上传：${res.rejected
          .map((r) => (r.name ? `${r.name}（${r.reason}）` : r.reason))
          .join("；")}`,
      );
    }
    if (kind === "image") {
      addPickedImages(res.files);
      return;
    }
    const inside = res.files.filter(
      (f) => f.insideWorkspace && f.relative && !/\s/.test(f.relative),
    );
    if (inside.length > 0) insertReferences(inside.map((f) => f.relative!));
    const insidePaths = new Set(inside.map((f) => f.path));
    const external = res.files.filter((f) => !insidePaths.has(f.path));
    if (external.length > 0) {
      await importPaths(
        external.map((f) => f.path),
        external.reduce((sum, f) => sum + f.size, 0),
      );
    }
  }

  const respondApproval = useCallback(
    (scope: ApprovalScope) => {
      const current = approval;
      if (!current) return;
      setApproval(null);
      void window.api.respondApproval({
        requestId: current.id,
        scope,
        decidedAt: new Date().toISOString(),
      });
    },
    [approval],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && mentionEntries.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionEntries.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionEntries.length) % mentionEntries.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        acceptMention(mentionEntries[mentionIndex] ?? mentionEntries[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        setMentionEntries([]);
        return;
      }
    }
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    if (!input.trim()) return;
    // 运行中：Enter 排队，Ctrl/Cmd+Enter 立刻转向（修改 2）
    const redirect = e.ctrlKey || e.metaKey;
    void send(busy ? (redirect ? "steer" : "followUp") : "prompt");
  }

  // M1-04：工具卡里的图点一下，右坞切到产物并选中它
  const [artifactFocus, setArtifactFocus] = useState<{ path: string; seq: number } | null>(null);
  const artifactSeq = useRef(0);
  // M1-07：把图注要求追加到输入框，不覆盖已有内容
  /* M7：跨模式接力——生成包 → 切模式 → 新建会话 → 首条消息填进输入框（不自动发送） */
  const [handoffOpen, setHandoffOpen] = useState(false);
  const applyHandoff = useCallback(
    async (input: { prompt: string; toMode: string; path: string }) => {
      setHandoffOpen(false);
      changeMode(input.toMode as ModeId);
      const ok = await window.api
        .newSession(activeRuntimeRef.current, undefined, input.toMode)
        .catch(() => false);
      if (!ok) {
        setNotice(`接力包已写好：${input.path}，但新会话没建起来`);
        return;
      }
      setMessages([]);
      setStats(null);
      setCurrentFile(null);
      setInput(input.prompt);
      setNotice(`已生成 ${input.path}；检查首条消息后再发送`);
      await refreshSessions();
      await refreshState();
    },
    [changeMode],
  );

  const insertCaptionPrompt = useCallback(() => {
    const text = buildCaptionPrompt({
      figurePath: latestFigure,
      n: analysisSummary?.n ?? null,
      model: analysisSummary?.model ?? null,
      r2: analysisSummary?.r2 ?? null,
      p: analysisSummary?.p ?? null,
    });
    setInput((cur) => {
      const trimmed = cur.replace(/\s+$/, "");
      return trimmed ? `${trimmed}\n\n${text}` : text;
    });
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [latestFigure, analysisSummary]);

  const revealArtifact = useCallback((path: string) => {
    artifactSeq.current += 1;
    setDockOpen(true);
    saveUiState({ dockOpen: true });
    // 不调 setDockTab：它在下面才定义，这里直接写状态，避免闭包依赖
    setUi((cur) => (cur.dockTab === "artifacts" ? cur : { ...cur, dockTab: "artifacts" }));
    saveUiState({ dockTab: "artifacts" });
    setArtifactFocus({ path, seq: artifactSeq.current });
  }, []);

  const setDockTab = (tab: DockPanelId) => {
    setUi((cur) => (cur.dockTab === tab ? cur : { ...cur, dockTab: tab }));
    saveUiState({ dockTab: tab });
  };

  /* M4：素材 → 画布的唯一通道（nonce 让 CanvasPane 知道这是一次新的插入） */
  const [canvasInsert, setCanvasInsert] = useState<{ path: string; nonce: number } | null>(null);
  const insertToCanvas = useCallback((path: string) => {
    setCanvasInsert({ path, nonce: Date.now() });
    setDockTab("canvas");
  }, []);
  /** 「图片」chip：直接插最近一张素材 */
  const insertLatestAsset = useCallback(async () => {
    try {
      const index = (await window.api.listAssets(false)) as { entries: { path: string; problem?: string }[] };
      const hit = index.entries.find((e) => !e.problem);
      if (!hit) return;
      insertToCanvas(hit.path);
    } catch {
      // 拿不到就什么也不做，不弹错——这只是个快捷入口
    }
  }, [insertToCanvas]);

  const toggleDock = () =>
    setDockOpen((open) => {
      const next = !open;
      saveUiState({ dockOpen: next });
      return next;
    });

  /** 会话列表的可见集合：搜索 + 归档过滤 + 按更新时间倒序（PR3） */
  const archivedCount = Object.values(sessionMeta).filter((e) => e.archived === true).length;

  const visibleSessions = sessions
    .filter((s) => {
      const entry = sessionMeta[sessionFileKey(s.sessionFile)];
      // 已归档视图只看归档；主列表看未归档（当前会话即使归档也保留，避免“打开着却消失”）
      if (showArchived) return entry?.archived === true;
      return !entry?.archived || s.sessionFile === currentFile;
    })
    .filter((s) => {
      const q = sessionQuery.trim().toLowerCase();
      if (!q) return true;
      const title = sessionMeta[sessionFileKey(s.sessionFile)]?.title ?? "";
      return `${title} ${s.sessionId} ${s.sessionFile}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const pa = sessionMeta[sessionFileKey(a.sessionFile)]?.pinned ? 1 : 0;
      const pb = sessionMeta[sessionFileKey(b.sessionFile)]?.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""));
    });

  /**
   * 当前工作区分组是否展开（修改三）。
   *
   * - 默认展开；点组头折叠，状态按工作区根分别记住；
   * - **搜索时强制展开**：否则"搜到了却看不见"比不能折叠更糟。
   */
  /** 段是否展开；搜索时强制展开（否则"搜到了却看不见"） */
  const sectionOpen = (name: "projects" | "sessions"): boolean =>
    sessionQuery.trim().length > 0 || !collapsedSections.has(name);

  const currentGroupOpen =
    sessionQuery.trim().length > 0 || !collapsedWorkspaces.has(workspace?.root ?? "");

  /** 修改五：项目段数据（当前项目在下面单独渲染，其余走 otherProjects） */
  const currentProject =
    projectList?.projects.find(
      (p) => String(p.root).toLowerCase() === String(workspace?.root ?? "").toLowerCase(),
    ) ?? null;
  const otherProjects = (projectList?.projects ?? []).filter(
    (p) => String(p.root).toLowerCase() !== String(workspace?.root ?? "").toLowerCase(),
  );

  const recentWorkspaces = workspaceIndex.filter((e) => {
    if (e.root === workspace?.root) return false;
    const q = sessionQuery.trim().toLowerCase();
    if (!q) return true;
    return `${workspaceLabel(e.root)} ${e.root}`.toLowerCase().includes(q);
  });

  /** 修改3：关闭右坞后焦点回到顶栏「面板」开关 */
  const closeDock = () => {
    setDockOpen(false);
    saveUiState({ dockOpen: false });
    requestAnimationFrame(() => dockSwitchRef.current?.focus());
  };

  /** 快捷键：Ctrl/⌘+1..4 切换模式 / Ctrl+J 右坞 / Ctrl+Alt+1..4 右坞面板 */
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        toggleDock();
        return;
      }
      const next = modeFromShortcut(e.key, e);
      if (next) {
        e.preventDefault();
        changeMode(next);
      }
    };
    const onAlt = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || !e.altKey) return;
      const idx = Number(e.key);
      if (!Number.isInteger(idx) || idx < 1 || idx > 4) return;
      e.preventDefault();
      const tab = CORE_DOCK_PANEL_IDS[idx - 1];
      if (tab) setDockTab(tab);
    };
    window.addEventListener("keydown", onAlt);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onAlt);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      className={`shell${dockOpen ? " dock-open" : ""}`}
      style={{
        ["--side-w" as string]: `${ui.sidebarWidth}px`,
        ["--dock-w" as string]: `${ui.dockWidth}px`,
      }}
    >
      <aside className="sidebar">
        <div className="side-head">
          <strong>oh my coding pi</strong>
          <span className="tag">v{__APP_VERSION__}</span>
        </div>
        <ModeSwitcher value={mode} onChange={changeMode} />
        <button className="side-new" onClick={() => void newSession()} disabled={busy}>
          ＋ 新建任务
        </button>
        <div className="side-ws-head">
          <span>工作区</span>
          <button className="side-ws-add" onClick={() => void pickWorkspace()} title="切换工作区">
            ＋
          </button>
        </div>
        <input
          className="side-search"
          value={sessionQuery}
          placeholder="搜索工作区 / 会话…"
          spellCheck={false}
          onChange={(e) => setSessionQuery(e.target.value)}
          aria-label="搜索工作区或会话"
        />
        {tab === "sessions" ? (
          <div className="session-list">
            {metaIgnored && (
              <div className="side-empty">标题文件损坏，已忽略。会话列表不受影响。</div>
            )}
            <section className="side-section">
              <div
                className="side-section-head"
                role="button"
                tabIndex={0}
                aria-expanded={sectionOpen("projects")}
                title={sectionOpen("projects") ? "收起项目" : "展开项目"}
                onClick={() => toggleSection("projects")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleSection("projects");
                  }
                }}
              >
                <span className="caret">{sectionOpen("projects") ? "▾" : "▸"}</span>
                <span className="side-section-title">项目</span>
                <span className="count">{projectList?.projects.length ?? 0}</span>
                <button
                  type="button"
                  className="side-section-act"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSelect("projects");
                  }}
                  title="多选项目（只移出列表，不动磁盘）"
                >
                  {selectMode === "projects" ? "完成" : "多选"}
                </button>
              </div>
              {!sectionOpen("projects") ? null : (
              <>
              {selectMode === "projects" && (
                <div className="side-batch">
                  <span>已选 {selectedRows.size}</span>
                  <button
                    type="button"
                    onClick={() => void forgetSelectedProjects()}
                    disabled={selectedRows.size === 0}
                  >
                    移出列表
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectMode(null);
                      setSelectedRows(new Set());
                    }}
                  >
                    取消
                  </button>
                </div>
              )}
            <div
              className={`ws-group ${currentGroupOpen ? "open" : ""}`}
            >
              <button
                type="button"
                className="ws-group-head"
                aria-expanded={currentGroupOpen}
                title={currentGroupOpen ? "收起这个工作区的会话" : "展开这个工作区的会话"}
                onClick={() => {
                  const root = workspace?.root ?? "";
                  if (!root) return;
                  setCollapsedWorkspaces((prev) => {
                    const next = new Set(prev);
                    if (next.has(root)) next.delete(root);
                    else next.add(root);
                    saveUiState({ collapsedWorkspaces: [...next] });
                    return next;
                  });
                }}
              >
                <span className="caret">{currentGroupOpen ? "▾" : "▸"}</span>
                <span className="ws-name" title={workspace?.root}>
                  {currentProject?.name ?? workspaceLabel(workspace?.root)}
                </span>
                <span className="count">{currentProject?.sessionCount ?? sessions.length}</span>
              </button>
              <div className="ws-sessions">
                {visibleSessions.map((s) => {
                  const key = sessionFileKey(s.sessionFile);
                  const entry = sessionMeta[key];
                  const label = entry?.title || s.sessionId.slice(0, 8);
                  const open = menuFor === s.sessionFile;
                  return (
                    <div
                      key={s.sessionFile}
                      className={`session ${s.sessionFile === currentFile ? "active" : ""} ${
                        entry?.archived ? "archived" : ""
                      } ${entry?.pinned ? "pinned" : ""}`}
                    >
                      {renamingFile === s.sessionFile ? (
                        <input
                          className="session-rename"
                          value={renameValue}
                          autoFocus
                          maxLength={80}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void commitRename(s.sessionFile);
                            if (e.key === "Escape") {
                              renameCancelled.current = true;
                              setRenamingFile(null);
                            }
                          }}
                          onBlur={() => void commitRename(s.sessionFile)}
                        />
                      ) : (
                        <button
                          className="session-open"
                          onClick={() => void loadSession(s.sessionFile)}
                          title={entry?.title ? `${entry.title}\n${s.sessionFile}` : s.sessionFile}
                        >
                          <span className="sid">
                            {entry?.pinned ? "★ " : ""}
                            {label}
                          </span>
                          <span className="stamp">{formatRelative(s.updatedAt)}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="session-more"
                        aria-label="会话操作"
                        aria-haspopup="menu"
                        aria-expanded={open}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuFor(open ? null : s.sessionFile);
                        }}
                      >
                        ⋯
                      </button>
                      {open && (
                        <div className="session-menu" role="menu" aria-label={`${label} 的操作`}>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              renameCancelled.current = false;
                              setRenamingFile(s.sessionFile);
                              setRenameValue(entry?.title || "");
                            }}
                          >
                            重命名
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              void togglePin(s.sessionFile, !entry?.pinned);
                            }}
                          >
                            {entry?.pinned ? "取消置顶" : "置顶"}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              void toggleArchive(s.sessionFile, !entry?.archived);
                            }}
                          >
                            {entry?.archived ? "还原" : "归档"}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              void cloneFrom(s.sessionFile);
                            }}
                          >
                            克隆
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              void exportFrom(s.sessionFile);
                            }}
                          >
                            导出
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              void openTree(s.sessionFile);
                            }}
                          >
                            在树中查看
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              void removeSession(s.sessionFile);
                            }}
                          >
                            删除
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {visibleSessions.length === 0 && (
                  <div className="side-empty">
                    {sessionQuery.trim()
                      ? "没有匹配的会话"
                      : showArchived
                        ? "没有已归档会话"
                        : sessions.length === 0
                          ? "还没有会话"
                          : "没有未归档会话"}
                  </div>
                )}
              </div>
            </div>
            {otherProjects.map((entry) => {
              const expanded = expandedWorkspaces.has(entry.root);
              return (
                <div className={`ws-group ${expanded ? "open" : ""}`} key={entry.root}>
                  <div className="ws-project-row">
                    {selectMode === "projects" && (
                      <input
                        type="checkbox"
                        className="side-check"
                        checked={selectedRows.has(entry.root)}
                        onChange={() => toggleRow(entry.root)}
                        aria-label={`选择项目 ${entry.name}`}
                      />
                    )}
                    <button
                      type="button"
                      className="ws-group-head"
                      onClick={() =>
                        setExpandedWorkspaces((prev) => {
                          const next = new Set(prev);
                          if (next.has(entry.root)) next.delete(entry.root);
                          else next.add(entry.root);
                          saveUiState({ expandedWorkspaces: [...next] });
                          return next;
                        })
                      }
                    >
                      <span className="caret">{expanded ? "▾" : "▸"}</span>
                      <span className="ws-name" title={entry.root}>
                        {entry.name}
                      </span>
                      <span className="count">{entry.sessionCount}</span>
                    </button>
                    <button
                      type="button"
                      className="ws-project-new"
                      title="在这个项目里新建会话"
                      onClick={() => void newSessionIn(entry.root)}
                    >
                      ＋
                    </button>
                  </div>
                  {expanded && (
                    <div className="ws-sessions">
                      {wsLoading[entry.root] ? (
                        <div className="ws-hint">读取会话…</div>
                      ) : (wsSessions[entry.root]?.sessions ?? []).length === 0 ? (
                        <div className="ws-hint">
                          {entry.sessionCount > 0 ? "会话列表没读到" : "这个项目还没有会话"}
                        </div>
                      ) : (
                        (wsSessions[entry.root]?.sessions ?? []).slice(0, 50).map((item) => {
                          const label =
                            wsSessions[entry.root]?.titles[sessionFileKey(item.sessionFile)] ??
                            item.sessionId.slice(0, 8);
                          return (
                            <div className="session" key={item.sessionFile}>
                              <button
                                type="button"
                                className="session-open"
                                onClick={() => void loadSession(item.sessionFile)}
                                title={item.sessionFile}
                              >
                                <span className="sid">{label}</span>
                                <span className="stamp">{formatRelative(item.updatedAt)}</span>
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
              </>
              )}
            </section>

            {/* 会话段：临时会话（scratch），不属于任何项目 */}
            <section className="side-section">
              <div
                className="side-section-head"
                role="button"
                tabIndex={0}
                aria-expanded={sectionOpen("sessions")}
                title={sectionOpen("sessions") ? "收起会话" : "展开会话"}
                onClick={() => toggleSection("sessions")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleSection("sessions");
                  }
                }}
              >
                <span className="caret">{sectionOpen("sessions") ? "▾" : "▸"}</span>
                <span className="side-section-title">会话</span>
                <span className="count">{projectList?.scratch.sessionCount ?? 0}</span>
                <button
                  type="button"
                  className="side-section-act"
                  onClick={(e) => {
                    e.stopPropagation();
                    void newScratchSession();
                  }}
                  title="新建临时会话（不绑定文件夹）"
                >
                  ＋
                </button>
                <button
                  type="button"
                  className="side-section-act"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSelect("sessions");
                  }}
                  title="多选会话（归档 / 删除）"
                >
                  {selectMode === "sessions" ? "完成" : "多选"}
                </button>
              </div>
              {!sectionOpen("sessions") ? null : (
              <>
              {selectMode === "sessions" && (
                <div className="side-batch">
                  <span>已选 {selectedRows.size}</span>
                  <button
                    type="button"
                    onClick={() => void archiveSelectedSessions(true)}
                    disabled={selectedRows.size === 0}
                  >
                    归档
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeSelectedSessions()}
                    disabled={selectedRows.size === 0}
                  >
                    删除
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectMode(null);
                      setSelectedRows(new Set());
                    }}
                  >
                    取消
                  </button>
                </div>
              )}
              {projectList?.scratch ? (
                wsLoading[projectList.scratch.root] ? (
                  <div className="ws-hint">读取会话…</div>
                ) : (wsSessions[projectList.scratch.root]?.sessions ?? []).length === 0 ? (
                  <div className="side-empty">还没有临时会话。点上面的 ＋ 新建一段。</div>
                ) : (
                  (wsSessions[projectList.scratch.root]?.sessions ?? [])
                    .filter((item) => {
                      const meta = sessionMeta[sessionFileKey(item.sessionFile)];
                      const archived = Boolean(meta?.archived);
                      return showArchived ? archived : !archived;
                    })
                    .map((item) => {
                      const label =
                        wsSessions[projectList.scratch.root]?.titles[sessionFileKey(item.sessionFile)] ??
                        item.sessionId.slice(0, 8);
                      const picked = selectedRows.has(item.sessionFile);
                      return (
                        <div
                          className={`session ${item.sessionFile === currentFile ? "active" : ""} ${
                            picked ? "picked" : ""
                          }`}
                          key={item.sessionFile}
                        >
                          {selectMode === "sessions" && (
                            <input
                              type="checkbox"
                              className="side-check"
                              checked={picked}
                              onChange={() => toggleRow(item.sessionFile)}
                              aria-label={`选择会话 ${label}`}
                            />
                          )}
                          <button
                            type="button"
                            className="session-open"
                            onClick={() =>
                              selectMode === "sessions"
                                ? toggleRow(item.sessionFile)
                                : void loadSession(item.sessionFile)
                            }
                            title={item.sessionFile}
                          >
                            <span className="sid">{label}</span>
                            <span className="stamp">{formatRelative(item.updatedAt)}</span>
                          </button>
                        </div>
                      );
                    })
                )
              ) : (
                <div className="ws-hint">正在准备临时会话目录…</div>
              )}
              </>
              )}
            </section>

          </div>
        ) : (
          <div className="tree-panel">
            <button type="button" className="tree-back" onClick={() => setTab("sessions")}>
              ← 返回会话
            </button>
            {tree && tree.tree.length > 0 ? (
              tree.tree.map((node) => (
                <TreeNodeView
                  key={node.entry.id}
                  node={node}
                  leafId={tree.leafId}
                  onFork={forkFrom}
                  depth={0}
                />
              ))
            ) : (
              <div className="side-empty">暂无树</div>
            )}
          </div>
        )}
        <div className="side-foot">
          <button
            type="button"
            className={showArchived ? "active" : ""}
            onClick={() => setShowArchived((v) => !v)}
            title="只看已归档会话"
          >
            已归档 {archivedCount}
          </button>
          <button type="button" onClick={() => setOverlay("permissions")}>权限</button>
          <button type="button" onClick={() => setOverlay("skills")}>技能</button>
          <button type="button" onClick={() => setOverlay("settings")}>设置</button>
        </div>
      </aside>

      <Sash
        side="left"
        width={ui.sidebarWidth}
        min={UI_LIMITS.sidebar.min}
        max={UI_LIMITS.sidebar.max}
        label="调整侧栏宽度"
        onChange={(next) => setUi((cur) => ({ ...cur, sidebarWidth: clampWidth("sidebar", next) }))}
        onCommit={(next) => saveUiState({ sidebarWidth: clampWidth("sidebar", next) })}
      />

        <header className="bar">
          <div className="bar-right">
            <PermissionPill />
            <ContextMeter sessionKey={currentFile} busy={busy} />
            <span className="model-group">
              <ModelPicker
                models={models}
                value={modelKey}
                disabled={busy}
                onPick={changeModel}
                triggerRef={modelSelectRef}
              />
              {thinkingSupported && (
                <ThinkingPicker
                  level={thinkingLevel}
                  disabled={busy}
                  onOpenLevels={loadThinkingLevels}
                  onPick={changeThinkingLevel}
                />
              )}
            </span>
            <span className={`status ${status}`}>{status}</span>
            {busy && (
              <button className="abort" onClick={abort}>
                停止
              </button>
            )}
          </div>
          <div className="bar-fixed">
            <button
              ref={dockSwitchRef}
              className="dock-toggle dock-switch"
              onClick={toggleDock}
              aria-expanded={dockOpen}
              aria-controls="right-dock"
              title="显示或收起右侧工作坞（Ctrl+J）"
            >
              {dockOpen ? `面板：${dockPanelLabel(ui.dockTab)}` : "面板"}
            </button>
          </div>
        </header>

      <div className="main">
        <div className="top">

        {openTabs.length > 0 && (
          <div className="session-tabs" role="tablist" aria-label="已打开的会话">
            {openTabs.map((file) => {
              const active = file === currentFile;
              const label = tabLabel(file);
              const info = sessionViewFor(file);
              const running = info?.running ?? false;
              const tabBusy = info?.busy ?? false;
              const unread = info?.unread ?? 0;
              const crashed = info?.state === "interrupted";
              const queued = info?.queued ?? 0;
              const elapsed = tabBusy && info?.busySince ? formatElapsed(nowMs - info.busySince) : "";
              return (
                <div
                  key={file}
                  className={`session-tab ${active ? "active" : ""} ${running ? "" : "suspended"}`}
                >
                  <button
                    type="button"
                    className="tab-label"
                    role="tab"
                    aria-selected={active}
                    title={[
                      file,
                      queued
                        ? `排队第 ${queued} 位（名额空出会自动打开）`
                        : crashed
                          ? "上一轮被中断（pi 进程异常退出），可直接重发"
                          : tabBusy
                            ? active
                              ? `运行中 · ${elapsed}`
                              : `后台运行中 · ${elapsed}（这个会话在另一个槽里继续跑）`
                            : running
                              ? "空闲"
                              : "已挂起（切回会自动恢复）",
                    ].join(" · ")}
                    onClick={() => void loadSession(file)}
                  >
                    <span
                      className="tab-dot"
                      data-busy={tabBusy ? "1" : undefined}
                      data-suspended={!running && !queued ? "1" : undefined}
                      data-error={crashed ? "1" : undefined}
                      data-queued={queued ? "1" : undefined}
                    />
                    {label}
                    {elapsed && (
                      <span
                        className="tab-running"
                        data-bg={active ? undefined : "1"}
                        title={active ? "运行中" : "后台运行中"}
                      >
                        {active ? "" : "后台 · "}
                        {elapsed}
                      </span>
                    )}
                    {queued > 0 && <span className="tab-queued">排队 {queued}</span>}
                    {unread > 0 && <span className="tab-unread">{unread}</span>}
                  </button>
                  <button
                    type="button"
                    className="tab-close"
                    aria-label={`关闭页签 ${label}`}
                    disabled={openTabs.length === 1}
                    title={openTabs.length === 1 ? "至少保留一个页签" : "关闭页签，不删除会话文件"}
                    onClick={() => void closeTab(file)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
            {board && (
              <span className="session-count">
                {board.slots.filter((item) => item.running).length} 运行 / {openTabs.length} 标签
              </span>
            )}
          </div>
        )}
        <div className="viewtabs">
          <button className={view === "chat" ? "active" : ""} onClick={() => setView("chat")}>
            对话
          </button>
          <button className={view === "route" ? "active" : ""} onClick={() => setView("route")}>
            路线
          </button>
        </div>
        {(status === "restarting" || status === "error") && (
          <div className="banner warn">
            <span>pi 已断开，正在恢复当前会话…</span>
            <button onClick={restartPi}>立即重启</button>
          </div>
        )}
        {modelError && (
          <ErrorBanner
            view={presentModelError(modelError)}
            actions={
              <button
                type="button"
                onClick={() => {
                  modelSelectRef.current?.focus();
                  setNotice("在上方模型选择器里换一个模型");
                }}
              >
                换个模型
              </button>
            }
            onClose={() => setModelError(null)}
          />
        )}
        {policy?.mode === "readonly" && <ReadonlyBanner />}
        {notice && <div className="notice">{notice}</div>}
        {appError && (
          <ErrorBanner
            view={presentAppError(appError)}
            actions={
              <>
                {appError.action === "restart-pi" && (
                  <button type="button" onClick={restartPi}>
                    重启 pi
                  </button>
                )}
                {appError.action === "open-settings" && (
                  <button type="button" onClick={() => setOverlay("settings")}>
                    设置
                  </button>
                )}
                {appError.action === "retry" && (
                  <button
                    type="button"
                    onClick={() => {
                      modelSelectRef.current?.focus();
                      setNotice("已停止自动重试；可以换个模型，或稍后再发一次");
                    }}
                  >
                    换个模型
                  </button>
                )}
              </>
            }
            onClose={() => setAppError(null)}
          />
        )}
        </div>

        <main className="list" ref={listRef} onScroll={onListScroll}>
          {view === "chat" ? (
            <>
          {analysisSummary && <AnalysisCard summary={analysisSummary} />}
          {shownMessages.length === 0 && opening && (
            <div className="empty">正在读取这段会话的历史…</div>
          )}
          {shownMessages.length === 0 && !opening && (
            !modelKey ? (
              <div className="empty">
                <div>还没有配置模型</div>
                <div className="empty-sub">
                  装好之后不预置任何模型。到设置里添加 provider 与 key，或在已有 provider 里选一个。
                </div>
                <button className="empty-btn" onClick={() => setOverlay("settings")}>
                  打开设置
                </button>
              </div>
            ) : (
              <div className="empty">输入一句话开始。Enter 发送，Shift+Enter 换行。</div>
            )
          )}
          {groupAdjacent(
            shownMessages,
            (m) => m.kind === "tool",
            (m) => (m.kind === "tool" ? m.id : String(m.kind)),
          ).map((block) => {
            if (block.kind === "group") {
              return <ToolGroup key={block.key} tools={block.items as ToolItem[]} onOpenFigure={revealArtifact} />;
            }
            const m = block.item;
            const i = block.index;
            if (m.kind === "user") {
              return (
                <div className="msg user" key={m.id ?? i}>
                  <div className="bubble">
                    {m.attachments?.length ? (
                      <div className="msg-attachments">
                        {m.attachments.map((img) => (
                          <button
                            key={img.id}
                            type="button"
                            className="msg-image"
                            title="查看大图"
                            onClick={() => setImagePreview(img)}
                          >
                            <img src={`data:${img.mimeType};base64,${img.data}`} alt="图片" />
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {m.text}
                    {m.failed && (
                      <span className="msg-failed" title="这条消息没有被 pi 接受">
                        未送达
                      </span>
                    )}
                  </div>
                  {m.textOnly && (
                    <div className="msg-hint">当前模型仅文本：图片会先转述再发送</div>
                  )}
                </div>
              );
            }
            if (m.kind === "assistant") {
              return (
                <div className="msg assistant" key={m.id ?? i}>
                  <div className="who-row">
                    <span className="who">pi</span>
                    <button className="mini" onClick={() => copyText(m.text)}>
                      复制
                    </button>
                  </div>
                  <div className="bubble">
                    <Markdown text={m.text} />
                  </div>
                </div>
              );
            }
            if (m.kind === "tool") {
              return (
                <ToolCard
                  key={m.id ?? i}
                  name={m.name}
                  args={m.args}
                  done={m.done}
                  result={m.result}
                  onOpenFigure={revealArtifact}
                  {...(m.startedAt !== undefined ? { startedAt: m.startedAt } : {})}
                  {...(m.endedAt !== undefined ? { endedAt: m.endedAt } : {})}
                  {...(m.isError ? { isError: true } : {})}
                  {...(m.interrupted ? { interrupted: true } : {})}
                />
              );
            }
            return (
              <div className="msg system" key={i}>
                {m.text}
              </div>
            );
          })}
            </>
          ) : (
            <Route />
          )}
        </main>

        {view === "chat" && (
        <footer className="composer">
          {/* 修改四：回到底部。只在自己翻上去、且有内容时出现 */}
          {!atBottom && shownMessages.length > 0 && (
            <button
              type="button"
              className="scroll-bottom"
              aria-label="回到底部"
              title="回到底部"
              onClick={() => scrollToBottom()}
            >
              <span aria-hidden="true">↓</span>
              {newWhileAway > 0 && (
                <span className="scroll-bottom-count" aria-hidden="true">
                  {newWhileAway > 99 ? "99+" : newWhileAway}
                </span>
              )}
            </button>
          )}
          {!slotReady && (
            <div className="submit-state" role="status">
              <span className="submit-dot" aria-hidden="true" />
              <span>
                {opening?.queued
                  ? "排队中：同时运行的会话已达上限，轮到时会自动打开"
                  : opening
                    ? "正在连接这个会话…（历史已显示，可先阅读；就绪后即可发送）"
                    : "这个会话的 pi 正在启动…（首次启动可能需要几十秒）"}
              </span>
            </div>
          )}
          {slotReady && (submitPhase === "submitting" || submitPhase === "accepted" || submitPhase === "preparing") && (
            <div className="submit-state" role="status">
              <span className="submit-dot" aria-hidden="true" />
              <span>{SUBMIT_LABEL[submitPhase]}</span>
              <button
                type="button"
                className="mini"
                onClick={() => {
                  abortedAt.current = Date.now();
                  void window.api.abort(activeRuntimeRef.current);
                }}
              >
                停止
              </button>
            </div>
          )}
          <QueueBar
            queue={queue}
            onTakeBack={() => void takeBackQueue(true)}
            onRedirect={(i) => void redirectQueued(i)}
            onNewSession={(i) => void queueToNewSession(i)}
          />
          {uploading && (
            <div className="upload-progress" role="status">
              <span>
                正在复制 {uploading.name} · {uploading.percent}%
              </span>
              <button
                type="button"
                onClick={() => {
                  void window.api.cancelUpload(uploading.id);
                }}
              >
                取消
              </button>
            </div>
          )}
          {attachments.length > 0 && (
            <div className="attach-row">
              {attachments.map((a) => (
                <span className="attach" key={a.id}>
                  <img src={`data:${a.mimeType};base64,${a.data}`} alt="附件" />
                  <span className="attach-size">{formatMb(bytesOfBase64(a.data))}</span>
                  <button
                    title="移除"
                    onClick={() => {
                      // 同步镜像，避免紧接着的粘贴读到旧列表
                      const next = attachmentsRef.current.filter((x) => x.id !== a.id);
                      attachmentsRef.current = next;
                      setAttachments(next);
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
              {attachments.length < UPLOAD_IMAGE_MAX_COUNT && (
                <button
                  type="button"
                  className="attach-add"
                  title="再加一张"
                  onClick={() => void pickUpload("image")}
                >
                  ＋
                </button>
              )}
              <span className="attach-count">
                {attachments.length}/{UPLOAD_IMAGE_MAX_COUNT} ·{" "}
                {formatMb(attachments.reduce((sum, a) => sum + bytesOfBase64(a.data), 0))}/
                {Math.round(UPLOAD_IMAGE_TOTAL_BYTES / 1024 / 1024)} MB
              </span>
              {!modelSupportsImage && (
                <span className="attach-hint">当前模型仅文本：图片会先转述再发送</span>
              )}
            </div>
          )}
          <div className="mode-chips" role="group" aria-label={`${modeUi.label}模式快捷入口`}>
            {modeUi.chips.map((chip) =>
              chip.action === "caption" ? (
                <button
                  type="button"
                  className="mode-chip mode-chip-action"
                  key={chip.id}
                  title="把中英双语图注的要求插进输入框（不覆盖已有文字）"
                  onClick={insertCaptionPrompt}
                >
                  {chip.label}
                </button>
              ) : chip.action === "canvas" ? (
                <button
                  type="button"
                  className="mode-chip mode-chip-action"
                  key={chip.id}
                  title="切到画布面板"
                  onClick={() => setDockTab("canvas")}
                >
                  {chip.label}
                </button>
              ) : chip.action === "image" ? (
                <button
                  type="button"
                  className="mode-chip mode-chip-action"
                  key={chip.id}
                  title="把最近一张素材插进画布"
                  onClick={() => void insertLatestAsset()}
                >
                  {chip.label}
                </button>
              ) : (
                <span className="mode-chip" key={chip.id} title={chip.label}>
                  {chip.label}
                </span>
              ),
            )}
            <button
              type="button"
              className="mode-chip mode-chip-action"
              title="把这些产物接力到另一个模式：新会话 + 接力包"
              onClick={() => setHandoffOpen(true)}
              disabled={!workspace}
            >
              接力
            </button>
          </div>
          <div className="composer-input">
            <UploadMenu onPick={(kind) => void pickUpload(kind)} disabled={!workspace} />
            <textarea
              ref={textareaRef}
              value={input}
              placeholder={
                !slotReady
                  ? "正在连接这个会话…（历史可先阅读）"
                  : busy
                    ? "pi 正在工作；Enter 插入，Shift+Enter 换行"
                    : "输入消息，Enter 发送；可粘贴图片，＋ 上传文件，@ 补全路径"
              }
              onChange={(e) => {
                const value = e.target.value;
                setInput(value);
                updateMention(value, e.target.selectionStart ?? value.length);
              }}
              onKeyDown={onKeyDown}
              onBlur={() => setMention(null)}
              onPaste={(e) => {
                // 修改一：有些应用粘贴时只有 items 里有图（files 为空），两边都收
                const picked: File[] = [];
                for (const item of Array.from(e.clipboardData?.items ?? [])) {
                  if (item.kind !== "file") continue;
                  const file = item.getAsFile();
                  if (file) picked.push(file);
                }
                for (const file of Array.from(e.clipboardData?.files ?? [])) {
                  if (!picked.includes(file)) picked.push(file);
                }
                const images = picked.filter((f) => f.type.startsWith("image/"));
                if (images.length > 0) {
                  e.preventDefault();
                  void addImageFiles(images);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const files = Array.from(e.dataTransfer.files ?? []);
                const images = files.filter((f) => f.type.startsWith("image/"));
                const others = files.filter((f) => !f.type.startsWith("image/"));
                if (images.length > 0) void addImageFiles(images);
                if (others.length > 0) {
                  const paths: string[] = [];
                  for (const file of others) {
                    try {
                      const path = window.api.pathForFile(file);
                      if (path) paths.push(path);
                    } catch {
                      // 浏览器没有路径：下面统一提示
                    }
                  }
                  if (paths.length > 0) void importPaths(paths);
                  else setNotice("无法读取拖拽文件的路径");
                }
              }}
              onDragOver={(e) => e.preventDefault()}
            />
            {mention && mentionEntries.length > 0 && (
              <ul className="mention-list" role="listbox" aria-label="工作区路径补全">
                {mentionEntries.map((entry, i) => (
                  <li key={entry.path}>
                    <button
                      type="button"
                      className={i === mentionIndex ? "active" : ""}
                      onMouseDown={(ev) => {
                        ev.preventDefault();
                        acceptMention(entry);
                      }}
                    >
                      <span className="mention-name">
                        {entry.type === "dir" ? "▸ " : ""}
                        {entry.name}
                        {entry.type === "dir" ? "/" : ""}
                      </span>
                      <span className="mention-path">
                        {entry.path === entry.name ? "" : entry.path}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {busy ? (
            <div className="send-group">
              <button onClick={() => send("followUp")} disabled={!input.trim()}>
                排队
              </button>
              <button className="secondary" onClick={() => send("followUp")} disabled={!input.trim()}>
                追加
              </button>
            </div>
          ) : (
            <button
              onClick={() => send("prompt")}
              disabled={!input.trim() || submitPhase !== "idle" || !slotReady}
              title={!slotReady ? "这个会话的 pi 正在启动" : submitPhase !== "idle" ? SUBMIT_LABEL[submitPhase] : undefined}
            >
              发送
            </button>
          )}
        </footer>
        )}
        <StatusBar
          status={status}
          modelKey={modelKey}
          cost={stats?.cost}
          contextPercent={stats?.contextUsage?.percent ?? undefined}
          policyMode={policy?.mode}
          budget={budget}
          git={gitBrief}
          tests={testBrief}
        />
      </div>
      {/* 右坞始终挂载：笔记本只允许存在一份，收起或切页时用 CSS 藏，不卸载 */}
      {dockOpen && (
        <Sash
          side="right"
          width={ui.dockWidth}
          min={UI_LIMITS.dock.min}
          max={UI_LIMITS.dock.max}
          label="调整右坞宽度"
          onChange={(next) => setUi((cur) => ({ ...cur, dockWidth: clampWidth("dock", next) }))}
          onCommit={(next) => saveUiState({ dockWidth: clampWidth("dock", next) })}
        />
      )}
      <RightDock
        open={dockOpen}
        tab={ui.dockTab}
        tabs={MODE_UI[mode].dockTabs.map((id) => DOCK_PANEL_DEFS[id] ?? DOCK_PANEL_DEFS.files)}
        onTab={setDockTab}
        onClose={closeDock}
        onResetWidth={() => {
          setUi((cur) => ({ ...cur, dockWidth: 320 }));
          saveUiState({ dockWidth: 320 });
        }}
        panels={{ files: (
          <div className="dock-files">
            {previewLoading && <div className="dock-empty">读取文件…</div>}
            {workspace?.root ? (
              <FileTree
                rootName={workspaceLabel(workspace.root)}
                expanded={expandedDirs}
                selected={selectedPath}
                onToggle={toggleDir}
                onSelect={openFromTree}
                load={loadTreeDir}
              />
            ) : (
              <div className="dock-empty">没有打开工作区</div>
            )}
            {preview && (
              <div className="dock-preview">
                <div className="preview-head">
                  <button
                    onClick={() => {
                      setPreview(null);
                      setFileInfo(null);
                      setSelectedPath(null);
                    }}
                    title="关闭预览"
                  >
                    ×
                  </button>
                  <span className="preview-name" title={preview.path}>
                    {preview.path.split("/").pop() || preview.path}
                  </span>
                </div>
                <div className="preview-meta">
                  {formatSize(preview.size)}
                  {fileInfo?.mtime ? ` · ${new Date(fileInfo.mtime).toLocaleString()}` : ""}
                </div>
                <FilePreview result={preview} focusLine={previewLine} />
              </div>
            )}
            <div className="dock-note">只读。不列 .git、node_modules、.omcp。</div>
          </div>
        ),
        artifacts: (
          <ArtifactsPane
            active={dockOpen && ui.dockTab === "artifacts"}
            onReveal={revealInTree}
            focus={artifactFocus}
          />
        ),
        run: (
          <div className="dock-run">
            <div className="kernel-line">
              <LangBadge lang="python" /> Python 内核
            </div>
            <div className="kernel-line">
              <LangBadge lang="r" /> R 内核
            </div>
            <div className="dock-note">内核与方案门（只读）。首次运行代码时内核才会启动。</div>
          </div>
        ),
        notebook: <Notebook />,
        data: <DataPane active={dockOpen && ui.dockTab === "data"} />,
        literature: <LiteraturePane active={dockOpen && ui.dockTab === "literature"} />,
        changes: <ChangesPane active={dockOpen && ui.dockTab === "changes"} />,
        docs: <DocsPane active={dockOpen && ui.dockTab === "docs"} />,
        tasks: <TasksPane active={dockOpen && ui.dockTab === "tasks"} />,
        schedule: <SchedulePane active={dockOpen && ui.dockTab === "schedule"} />,
        assets: <AssetsPane active={dockOpen && ui.dockTab === "assets"} onInsertImage={insertToCanvas} />,
        canvas: (
          <CanvasPane
            active={dockOpen && ui.dockTab === "canvas"}
            insertPath={canvasInsert}
          />
        ),
        drafts: <DraftsPane active={dockOpen && ui.dockTab === "drafts"} />,
        snapshots: <SnapshotsPane active={dockOpen && ui.dockTab === "snapshots"} />,
        skills: (
          <SkillsPane
            active={dockOpen && ui.dockTab === "skills"}
            mode={mode}
            onChanged={() => void window.api.applySkillsMode(mode)}
          />
        ),
        agents: <AgentsPane active={dockOpen && ui.dockTab === "agents"} mode={mode} />,
        terminal: (
          <LogPane
            active={dockOpen && ui.dockTab === "terminal"}
            tools={sessionTools}
            onOpenFile={openFileAtLine}
          />
        ),
        }}
      />
      <HandoffDialog
        open={handoffOpen}
        fromMode={mode}
        stats={
          analysisSummary
            ? {
                n: analysisSummary.n ?? null,
                model: analysisSummary.model ?? null,
                r2: analysisSummary.r2 ?? null,
                p: analysisSummary.p ?? null,
              }
            : undefined
        }
        sessionFile={currentFile}
        onClose={() => setHandoffOpen(false)}
        onReady={(input) => void applyHandoff(input)}
      />
      {overlay && (
        <div className="overlay-backdrop" onClick={() => setOverlay(null)}>
          <div
            className="overlay"
            role="dialog"
            aria-modal="true"
            aria-label={OVERLAY_TITLE[overlay]}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overlay-head">
              <strong>{OVERLAY_TITLE[overlay]}</strong>
              <button onClick={() => setOverlay(null)} aria-label="关闭">
                ×
              </button>
            </div>
            <div className="overlay-body">
              {/* 浮层遮住了主区横幅，只读时在浮层里再放一份 */}
              {policy?.mode === "readonly" && <ReadonlyBanner />}
              {overlay === "permissions" && <Permissions />}
              {overlay === "skills" && (
                <SkillsPane
                  active={overlay === "skills"}
                  mode={mode}
                  onChanged={() => void window.api.applySkillsMode(mode)}
                />
              )}
              {overlay === "settings" && <Settings themeMode={themeMode} onThemeModeChange={setThemeMode} onResetModeIntro={resetModeIntro} />}
            </div>
          </div>
        </div>
      )}
      {approval && (
        <ApprovalModal
          request={approval}
          onRespond={respondApproval}
          runtimeLabel={approvalSourceLabel(approval.runtimeId)}
        />
      )}

      {imagePreview && (
        <div
          className="msg-image-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => setImagePreview(null)}
        >
          <button
            className="msg-image-close"
            type="button"
            onClick={() => setImagePreview(null)}
            title="关闭"
          >
            ✕
          </button>
          <img
            src={`data:${imagePreview.mimeType};base64,${imagePreview.data}`}
            alt="图片预览"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
      {setupProvider && (
        <ProviderSetupDialog
          provider={setupProvider}
          initialModelId={modelKey.startsWith(setupProvider + "/") ? modelKey.slice(setupProvider.length + 1) : undefined}
          onClose={() => setSetupProvider(null)}
          onSaved={() => {
            setSetupProvider(null);
            void refreshState();
          }}
        />
      )}
    </div>
  );
}
