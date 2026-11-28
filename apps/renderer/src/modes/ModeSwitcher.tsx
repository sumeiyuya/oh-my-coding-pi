import { useRef, type KeyboardEvent } from "react";

import type { ModeId } from "@oh-my-coding-pi/shared";

import { MODE_UI, MODE_UI_ORDER, type ModeIcon } from "./registry";
import { nextModeIndex } from "./keyboard";

/**
 * 四模式切换器（M0-03）。
 *
 * - 视觉：四格分段控件，当前模式带强调色下沿；
 * - 键盘：←/→/↑/↓ 在组内移动，Home/End 到两端；Ctrl/⌘+1..4 由 App 全局处理；
 * - 语义：radiogroup + aria-checked，焦点用 roving tabindex。
 *
 * 切换只调用 onChange（App 里就是 setMode），不重启内核、不切会话。
 */
function ModeGlyph({ kind }: { kind: ModeIcon }) {
  const common = {
    width: 11,
    height: 11,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (kind === "flask") {
    return (
      <svg {...common}>
        <path d="M6.2 2h3.6M7.4 2v3.4L3.7 12a1.4 1.4 0 0 0 1.2 2h6.2a1.4 1.4 0 0 0 1.2-2L8.6 5.4V2" />
        <path d="M5.4 9.6h5.2" />
      </svg>
    );
  }
  if (kind === "terminal") {
    return (
      <svg {...common}>
        <rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6" />
        <path d="M4.4 6.2 6.6 8 4.4 9.8M8.2 10h3.2" />
      </svg>
    );
  }
  if (kind === "doc") {
    return (
      <svg {...common}>
        <path d="M4 2.2h5.2L13 6v7.8H4z" />
        <path d="M9.2 2.2V6H13M6 8.6h5M6 11h3.6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M8 1.8l1.7 4.5L14 8l-4.3 1.7L8 14.2 6.3 9.7 2 8l4.3-1.7z" />
    </svg>
  );
}

export default function ModeSwitcher({
  value,
  onChange,
}: {
  value: ModeId;
  onChange: (id: ModeId) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectAt = (index: number) => {
    const next = MODE_UI_ORDER[index];
    if (!next) return;
    onChange(next);
    refs.current[index]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = nextModeIndex(index, e.key);
    if (next === null) return;
    e.preventDefault();
    selectAt(next);
  };

  return (
    <div className="mode-switch" role="radiogroup" aria-label="工作模式">
      {MODE_UI_ORDER.map((id, index) => {
        const ui = MODE_UI[id];
        const checked = value === id;
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={`${ui.label}模式`}
            title={`${ui.label}模式（Ctrl+${index + 1}）`}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(id)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            <ModeGlyph kind={ui.icon} />
            <span>{ui.label}</span>
          </button>
        );
      })}
    </div>
  );
}
