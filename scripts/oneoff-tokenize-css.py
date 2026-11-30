"""把 index.css 里写死的圆角/等宽字体族换成主题令牌。

一次性脚本：只做白名单数值替换，不认识的值原样保留。
用法：python scripts/oneoff-tokenize-css.py [--write]
"""
import re
import sys
from pathlib import Path

CSS = Path(__file__).resolve().parents[1] / "apps" / "renderer" / "src" / "index.css"

# 首值 → 令牌；多值圆角的其余值保持原样
RADIUS_MAP = {
    "2": "--r-sm",
    "4": "--r-sm",
    "5": "--r-sm",
    "6": "--r-sm",
    "7": "--r-sm",
    "8": "--r-md",
    "9": "--r-md",
    "10": "--r-md",
    "12": "--r-lg",
    "14": "--r-lg",
    "16": "--r-lg",
    "18": "--r-xl",
}

FONT_SWAPS = [
    ("ui-monospace, Consolas, monospace", "var(--font-mono)"),
    ("var(--mono, Consolas, monospace)", "var(--font-mono)"),
    ('"Segoe UI", system-ui, sans-serif', "var(--font-ui)"),
]


def tokenize(text: str) -> tuple[str, list[str]]:
    log: list[str] = []

    def radius(m: re.Match) -> str:
        first, rest = m.group(1), m.group(2) or ""
        token = RADIUS_MAP.get(first)
        if token is None:
            return m.group(0)
        log.append(f"radius {first}px -> var({token}){rest}")
        return f"border-radius: var({token}){rest};"

    text = re.sub(r"border-radius:\s*([0-9.]+)px((?:\s+[^;]+)?);", radius, text)

    for old, new in FONT_SWAPS:
        n = text.count(old)
        if n:
            text = text.replace(old, new)
            log.append(f"font {old} -> {new} x{n}")
    return text, log


def main() -> int:
    write = "--write" in sys.argv
    src = CSS.read_text(encoding="utf-8")
    out, log = tokenize(src)
    for line in log:
        print(line)
    print(f"--- {len(log)} 处改动")
    if write:
        CSS.write_text(out, encoding="utf-8")
        print(f"已写入 {CSS}")
    else:
        print("dry-run；加 --write 落盘")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
