#!/usr/bin/env python3
"""四模式视觉回归差异比较（M0-13）。

用法：
  python scripts/visual-diff.py <baseline_dir> <current_dir> [--threshold 12] [--max-ratio 0.005] [--out diff_dir]

规则：
- 同尺寸逐像素比较，任一通道差 > threshold 记为差异像素；
- 差异像素占比 > max-ratio 判失败（默认 0.5%）；
- diff 目录按原相对路径保存黑底白字的差异掩码。
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageChops

SIZES = ["1600x1000", "1280x800"]


def compare_one(base: Path, cur: Path, threshold: int, out: Path) -> tuple[float, int, int]:
    a = Image.open(base).convert("RGB")
    b = Image.open(cur).convert("RGB")
    if a.size != b.size:
        raise SystemExit(f"尺寸不一致：{base.name} {a.size} vs {cur.size}")
    diff = ImageChops.difference(a, b)
    # 每个像素取三通道最大差
    r, g, bl = diff.split()
    m = ImageChops.lighter(ImageChops.lighter(r, g), bl)
    mask = m.point(lambda x: 255 if x > threshold else 0)
    hist = mask.histogram()
    changed = hist[255]
    total = a.size[0] * a.size[1]
    out.parent.mkdir(parents=True, exist_ok=True)
    # 黑底 + 白色差异 + 淡淡底图，便于定位
    base_dim = Image.eval(a, lambda x: x // 6)
    base_dim.paste((255, 80, 80), mask=mask)
    base_dim.save(out)
    return changed / total, changed, total


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("baseline")
    ap.add_argument("current")
    ap.add_argument("--threshold", type=int, default=12)
    ap.add_argument("--max-ratio", type=float, default=0.005)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    base_dir = Path(args.baseline).resolve()
    cur_dir = Path(args.current).resolve()
    out_dir = Path(args.out).resolve() if args.out else cur_dir / "diff"

    files = sorted(base_dir.glob("*/*.png"))
    if not files:
        print(f"VISUAL_DIFF_FAIL 基线为空：{base_dir}")
        return 1

    failed = 0
    for base in files:
        rel = base.relative_to(base_dir)
        cur = cur_dir / rel
        if not cur.exists():
            print(f"[FAIL] {rel} 当前缺失")
            failed += 1
            continue
        ratio, changed, total = compare_one(base, cur, args.threshold, out_dir / rel)
        mark = "PASS" if ratio <= args.max_ratio else "FAIL"
        if mark == "FAIL":
            failed += 1
        print(f"[{mark}] {rel}  changed={changed}/{total} ({ratio:.4%})")

    print(
        f"\nVISUAL_DIFF_{'OK' if failed == 0 else 'FAIL'} "
        f"files={len(files)} failed={failed} threshold={args.threshold} max_ratio={args.max_ratio:.4%}"
    )
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
