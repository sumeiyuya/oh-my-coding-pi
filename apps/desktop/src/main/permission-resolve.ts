import type { ModeId, PermissionMode, SessionMetaEntry } from "@oh-my-coding-pi/shared";
import { MODE_PERMISSION } from "@oh-my-coding-pi/shared";

/**
 * 会话生效权限（M0-10）：
 *   用户显式覆盖 > 创建模式的默认 > 应用默认。
 *
 * 建会话时只写 `mode`，不把模式默认写成 `permissionMode`——否则 UI 会把
 * "跟随模式"误显示成"用户单独设置"，也会失去以后调整模式默认的能力。
 */
export function effectivePermission(
  meta: SessionMetaEntry | undefined,
  fallback: PermissionMode,
): PermissionMode {
  if (meta?.permissionMode) return meta.permissionMode;
  const mode: ModeId | undefined = meta?.mode;
  if (mode) return MODE_PERMISSION[mode];
  return fallback;
}
