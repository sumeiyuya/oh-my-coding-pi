import type { PermissionMode } from "./protocol.ts";

/**
 * 四模式的稳定标识（M0-01）。
 *
 * 纪律：
 * - 这是持久化、IPC 与 sidecar 唯一认的四个值；显示名放在渲染层 registry，不放这里。
 * - 新增/改名必须同步 `docs` 与 `apps/renderer/src/modes/registry.ts`，并迁移旧值。
 */
export const MODE_IDS = ["research", "developer", "office", "creative"] as const;

export type ModeId = (typeof MODE_IDS)[number];

/** 老配置/非法值统一回落到科研模式；现有产品以科研为默认。 */
export const DEFAULT_MODE: ModeId = "research";

/**
 * 每个模式的默认权限档（建会话时写入；已有会话不被切换改写）。
 *
 * - 科研/办公/创作：默认最保守，危险操作逐次询问；
 * - 开发：允许常规工作区写入，但仍走 ask-risky，绝不默认 allow-all。
 */
export const MODE_PERMISSION: Record<ModeId, PermissionMode> = {
  research: "deny-risky",
  developer: "ask-risky",
  office: "deny-risky",
  creative: "deny-risky",
};

/**
 * 模式相关 sidecar（技能/子代理）的协议版本。
 * 字段变更时递增，读取端按版本做兼容或拒绝。
 */
export const MODE_PROTOCOL_VERSION = 1;

export function isModeId(value: unknown): value is ModeId {
  return typeof value === "string" && (MODE_IDS as readonly string[]).includes(value);
}

/** 只做精确匹配：大小写、空格、别名都不接受，非法值回落 DEFAULT_MODE。 */
export function normalizeMode(value: unknown): ModeId {
  return isModeId(value) ? value : DEFAULT_MODE;
}
