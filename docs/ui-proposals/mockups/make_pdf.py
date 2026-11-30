# -*- coding: utf-8 -*-
"""把四张样张合成为一份可转发的 PDF（封面 + 4 页方案 + 令牌对照页）。

用法： python make_pdf.py
产物： ../UI视觉方案.pdf
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SHOTS = ROOT / "screenshots"
OUT = ROOT / "UI视觉方案.pdf"

W, H = 1600, 1044
BAR = 44

CJK = "C:/Windows/Fonts/msyh.ttc"
CJK_B = "C:/Windows/Fonts/msyhbd.ttc"
MONO = "C:/Windows/Fonts/consola.ttf"
MONO_B = "C:/Windows/Fonts/consolab.ttf"


def f(path, size):
    return ImageFont.truetype(path, size)


SCHEMES = [
    ("a-aurora.png", "A · Aurora Glass", "极光玻璃 / 深色默认",
     "#7DD3FC", "#070B14", "rgba(14,21,35,.62)", "#E9EFFB", "7 / 9 / 14"),
    ("b-paper.png", "B · Paper Lab", "暖纸学术 / 写作阅读",
     "#A03E2E", "#F4F1E8", "#FFFDF7", "#1E1B15", "2 / 3 / 4"),
    ("c-cockpit.png", "C · Cockpit", "近黑仪表 / 高密度监控",
     "#2DD4BF", "#07080A", "#0E1116", "#D9E2ED", "4 / 6"),
    ("d-quiet.png", "D · Quiet", "留白极简 / 长时间专注",
     "#1F6F5C", "#FBFBF8", "#FFFFFF", "#17181A", "10 / 16 / 999"),
]


def cover() -> Image.Image:
    im = Image.new("RGB", (W, H), "#0B0D12")
    d = ImageDraw.Draw(im)
    # 顶部细色带
    for i, col in enumerate(["#7DD3FC", "#A03E2E", "#2DD4BF", "#1F6F5C"]):
        d.rectangle((0, i * 5, W, i * 5 + 5), fill=col)
    d.text((110, 190), "oh my coding pi · renderer", font=f(MONO, 20), fill="#6F7684")
    d.text((108, 232), "界面视觉方案", font=f(CJK_B, 72), fill="#F4F6FA")
    d.text((110, 330), "四套皮肤，同一套信息架构", font=f(CJK, 26), fill="#9AA3B2")
    d.line((110, 392, W - 110, 392), fill="#232834", width=1)

    for i, (_, title, sub, accent, *_rest) in enumerate(SCHEMES):
        col = i % 2
        row = i // 2
        x = 110 + col * 700
        y = 446 + row * 96
        d.rounded_rectangle((x, y, x + 26, y + 26), 6, fill=accent)
        d.text((x + 42, y - 2), title, font=f(CJK_B, 25), fill="#E9EDF4")
        d.text((x + 42, y + 32), sub, font=f(CJK, 15), fill="#7F8897")

    d.text((110, 700), "1600 × 1000 样张 · 静态 HTML 可复现 · 未改应用代码", font=f(CJK, 16), fill="#6F7684")
    d.text((110, 880), "2026-11-27", font=f(MONO, 15), fill="#5D6473")
    d.text((W - 110 - 300, 880), "docs/ui-proposals/", font=f(MONO, 13), fill="#5D6473")
    return im


def scheme_page(shot: str, title: str, sub: str, accent: str, bg: str, panel: str, text: str, radius: str) -> Image.Image:
    im = Image.new("RGB", (W, H), "#101216")
    shot_im = Image.open(SHOTS / shot).convert("RGB")
    im.paste(shot_im, (0, 0))
    d = ImageDraw.Draw(im)
    d.rectangle((0, H - BAR, W, H), fill="#0E1015")
    d.rectangle((0, H - BAR, 4, H), fill=accent)
    d.text((22, H - BAR + 12), f"{title}   {sub}", font=f(CJK_B, 17), fill="#E7ECF4")
    tokens = f"bg {bg}   panel {panel}   accent {accent}   text {text}   radius {radius}"
    d.text((W - 22, H - BAR + 14), tokens, font=f(MONO, 12), fill="#7E8796", anchor="ra")
    return im


def compare() -> Image.Image:
    im = Image.new("RGB", (W, H), "#F3F2EE")
    d = ImageDraw.Draw(im)
    d.text((110, 96), "四套令牌对照", font=f(CJK_B, 44), fill="#16171A")
    d.text((110, 158), "切换只动 data-theme 与令牌，不改布局与组件结构", font=f(CJK, 18), fill="#6D6F6B")

    x0, y0 = 110, 232
    cols = [("方案", 300), ("底色", 230), ("面板", 300), ("主色", 220), ("正文", 200), ("圆角", 170)]
    row_h = 58
    d.rectangle((x0, y0, x0 + sum(c[1] for c in cols), y0 + row_h), fill="#E7E5DD")
    x = x0
    for name, w in cols:
        d.text((x + 16, y0 + 18), name, font=f(CJK_B, 16), fill="#3B3D38")
        x += w

    data = [
        ("A Aurora Glass", "#070B14", "rgba(14,21,35,.62)", "#7DD3FC", "#E9EFFB", "7/9/14"),
        ("B Paper Lab", "#F4F1E8", "#FFFDF7", "#A03E2E", "#1E1B15", "2/3/4"),
        ("C Cockpit", "#07080A", "#0E1116", "#2DD4BF", "#D9E2ED", "4/6"),
        ("D Quiet", "#FBFBF8", "#FFFFFF", "#1F6F5C", "#17181A", "10/16/999"),
    ]
    for r, row in enumerate(data):
        y = y0 + row_h * (r + 1)
        if r % 2 == 0:
            d.rectangle((x0, y, x0 + sum(c[1] for c in cols), y + row_h), fill="#FAF9F5")
        x = x0
        for i, (val, (_, w)) in enumerate(zip(row, cols)):
            if i == 0:
                d.text((x + 16, y + 19), val, font=f(CJK_B, 17), fill="#16171A")
            elif i in (1, 2, 3, 4):
                # 色块 + 值
                chip = "#0B111D" if val.startswith("rgba") else val
                d.rounded_rectangle((x + 16, y + 17, x + 40, y + 41), 4, fill=chip,
                                    outline="#D5D2C8")
                d.text((x + 48, y + 21), val, font=f(MONO, 12), fill="#4A4C47")
            else:
                d.text((x + 16, y + 21), val, font=f(MONO, 12), fill="#4A4C47")
            x += w
        d.line((x0, y + row_h, x0 + sum(c[1] for c in cols), y + row_h), fill="#E7E5DD")

    # 建议框
    bx, by, bw, bh = 110, 620, W - 220, 190
    d.rounded_rectangle((bx, by, bx + bw, by + bh), 12, fill="#EAF0EC")
    d.rectangle((bx, by, bx + 4, by + bh), fill="#1F6F5C")
    d.text((bx + 28, by + 24), "建议", font=f(CJK_B, 20), fill="#1F6F5C")
    lines = [
        "A 作默认深色、D 作浅色，两套覆盖九成使用场景；",
        "B 作为「论文 / 汇报」可选主题，截图可直接进 PPT；",
        "C 保留为高密度模式，给多内核并行的重度用户。",
    ]
    for i, line in enumerate(lines):
        d.text((bx + 28, by + 66 + i * 36), line, font=f(CJK, 18), fill="#2A3330")

    d.text((110, H - 74), "样张与令牌说明：docs/ui-proposals/UI视觉方案.md", font=f(CJK, 14), fill="#8A8C86")
    return im


def main():
    pages = [cover()]
    for s in SCHEMES:
        pages.append(scheme_page(*s))
    pages.append(compare())
    pages[0].save(OUT, "PDF", save_all=True, append_images=pages[1:], resolution=144.0)
    print("wrote", OUT, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
