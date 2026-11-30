import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DockPanelId } from "./ui-state";
import { CORE_DOCK_TABS, type DockPanelDef } from "./dock/panels";
/**
 * 右坞（修改3，参照 DAWN）：
 * - 顶部是标签条 + `⋯` 更多 + `×` 关闭；
 * - 关闭后不保留 40px 图标条，主区占满；顶栏「面板：X」负责重新打开；
 * - 面板只藏不卸，笔记本只能存在一份。
 */

export default function RightDock({
  open,
  tab,
  onTab,
  onClose,
  onResetWidth,
  counts,
  panels,
  tabs: tabsProp,
}: {
  open: boolean;
  tab: DockPanelId;
  onTab: (tab: DockPanelId) => void;
  onClose: () => void;
  onResetWidth: () => void;
  /** 可选：标签上的数量（例如「产物 54」） */
  counts?: Partial<Record<DockPanelId, number>>;
  /** 已实现的面板；未实现的 ID 不渲染 */
  panels: Partial<Record<DockPanelId, ReactNode>>;
  /** 模式可传自己的页签子集；缺省用 M0-07 的四个核心页 */
  tabs?: DockPanelDef[];
}) {
  const [menu, setMenu] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const tabs = tabsProp ?? CORE_DOCK_TABS;
  // 未知或未实现的面板回落文件；保证 tab 与渲染内容一致
  const active = tabs.some((t) => t.id === tab) ? tab : "files";

  useEffect(() => {
    if (!open) setMenu(false);
  }, [open]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!moreRef.current?.parentElement?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMenu(false);
        moreRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  return (
    <aside
      id="right-dock"
      className={`dock ${open ? "" : "dock-collapsed"}`}
      aria-label="工作坞"
      aria-hidden={!open}
    >
      <div className="dock-head">
        <div className="dock-tabs" role="tablist" aria-label="工作坞面板">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={active === t.id}
              title={t.hint}
              className={active === t.id ? "active" : ""}
              onClick={() => onTab(t.id)}
            >
              {t.label}
              {counts?.[t.id] !== undefined && (
                <span className="dock-count">{counts[t.id]}</span>
              )}
            </button>
          ))}
        </div>
        <div className="dock-head-actions">
          <button
            ref={moreRef}
            type="button"
            className="dock-icon"
            aria-label="更多"
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((v) => !v)}
          >
            ⋯
          </button>
          <button type="button" className="dock-icon" aria-label="关闭面板" onClick={onClose}>
            ×
          </button>
          {menu && (
            <div className="dock-menu" role="menu" aria-label="面板操作">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onResetWidth();
                }}
              >
                重置面板宽度
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onClose();
                }}
              >
                关闭面板
              </button>
            </div>
          )}
        </div>
      </div>
      {/* 面板只藏不卸：按当前模式的 tabs 渲染，保证「全仓只有一处 <Notebook />」 */}
      {tabs.map((t) => (
        <div
          key={t.id}
          className={`dock-body${t.id === "notebook" ? " dock-nb" : ""}`}
          style={{ display: active === t.id ? undefined : "none" }}
        >
          {panels[t.id]}
        </div>
      ))}
    </aside>
  );
}
