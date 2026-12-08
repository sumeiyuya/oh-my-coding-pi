#!/usr/bin/env python
"""生成 0.8.6 宣传介绍视频（1920×1080 / 30fps / 无音轨）。

设计取向：**不录屏、不摆假数据**——画面只放产品真实的能力清单与几何示意，
用「一屏一件事」的节奏讲清四模式、六个能力面、技能中心与安全口径。

用法：
    python analysis/scripts/make_promo_video.py            # 出 MP4 + 封面 PNG
    python analysis/scripts/make_promo_video.py --poster   # 只出封面

输出：
    results/reports/promo/omcp-0.8.6-promo.mp4
    results/reports/promo/omcp-0.8.6-poster.png
"""

from __future__ import annotations

import argparse
import math
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1920, 1080
FPS = 30
DURATION = 54.0
MARGIN = 132

FONT_DIR = Path("C:/Windows/Fonts")
FONT_CN = FONT_DIR / "msyh.ttc"
FONT_CN_BOLD = FONT_DIR / "msyhbd.ttc"
FONT_EN = FONT_DIR / "consola.ttf"

INK = (11, 17, 28)
CARD = (18, 26, 42)
LINE = (44, 56, 78)
TEXT = (232, 238, 248)
MUTED = (138, 152, 176)
CYAN = (53, 194, 232)
MINT = (88, 214, 168)
ORANGE = (234, 89, 37)
PURPLE = (139, 123, 255)
GOLD = (255, 224, 93)

OUT_DIR = Path("results/reports/promo")


def font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    path = FONT_EN if mono else (FONT_CN_BOLD if bold else FONT_CN)
    return ImageFont.truetype(str(path), size)


def clamp01(x: float) -> float:
    return max(0.0, min(1.0, x))


def ease_out(x: float) -> float:
    x = clamp01(x)
    return 1 - (1 - x) ** 3


def ease_out_back(x: float) -> float:
    x = clamp01(x)
    c1, c3 = 1.70158, 2.70158
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2


def fade(t: float, start: float, dur: float = 0.45) -> float:
    return clamp01((t - start) / dur)


def make_background() -> Image.Image:
    """深空玻璃感的底：竖向渐变 + 两团柔光 + 细网格。"""
    base = Image.new("RGB", (W, H), INK)
    px = base.load()
    for y in range(H):
        k = y / H
        r = int(7 + 10 * k)
        g = int(11 + 16 * k)
        b = int(18 + 26 * k)
        for x in range(W):
            px[x, y] = (r, g, b)

    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-420, -380, 720, 420], fill=(*CYAN, 34))
    gd.ellipse([W - 620, H - 520, W + 320, H + 200], fill=(*PURPLE, 30))
    gd.ellipse([W - 980, -260, W - 280, 300], fill=(*ORANGE, 14))
    glow = glow.filter(ImageFilter.GaussianBlur(180))
    base = Image.alpha_composite(base.convert("RGBA"), glow).convert("RGB")

    grid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(grid)
    for x in range(0, W, 80):
        d.line([(x, 0), (x, H)], fill=(255, 255, 255, 6))
    for y in range(0, H, 80):
        d.line([(0, y), (W, y)], fill=(255, 255, 255, 6))
    return Image.alpha_composite(base.convert("RGBA"), grid)


BACKGROUND = make_background()


def card(d: ImageDraw.ImageDraw, box, fill=CARD, outline=LINE, r=22, width=2, alpha=255):
    f = tuple(fill) + (alpha,)
    o = tuple(outline) + (min(255, alpha),)
    d.rounded_rectangle(box, radius=r, fill=f, outline=o, width=width)


def text(d, xy, s, f, fill=TEXT, anchor="la", alpha=255):
    d.text(xy, s, font=f, fill=tuple(fill) + (alpha,), anchor=anchor)


def label(d, xy, s, size=22, fill=MUTED, alpha=255, spacing="—"):
    """小标签：字距感靠中间插空格模拟（PIL 不支持 letter-spacing）。"""
    spaced = f" {spacing} ".join(list(s)) if len(s) <= 12 else s
    d.text(xy, spaced, font=font(size, bold=True), fill=tuple(fill) + (alpha,), anchor="la")


def chip(d, x, y, s, f, fill, fg=(10, 14, 22), padx=18, pady=9):
    w = d.textlength(s, font=f)
    box = [x, y, x + w + padx * 2, y + pady * 2 + f.size]
    d.rounded_rectangle(box, radius=int((box[3] - box[1]) / 2), fill=tuple(fill) + (255,))
    d.text((x + padx, y + pady), s, font=f, fill=tuple(fg) + (255,), anchor="la")
    return box[2]


# ---------------------------------------------------------------- scenes


def scene_title(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.15, 0.9))
    dy = int(26 * (1 - a))
    text(d, (MARGIN, 356 + dy), "oh my coding pi", font(112, bold=True), TEXT, alpha=int(255 * a))

    a2 = ease_out(fade(t, 0.55, 0.9))
    text(
        d,
        (MARGIN + 6, 500 + int(18 * (1 - a2))),
        "本地科研分析工作台",
        font(56),
        (196, 210, 232),
        alpha=int(255 * a2),
    )
    a3 = ease_out(fade(t, 0.95, 0.9))
    text(
        d,
        (MARGIN + 6, 588 + int(14 * (1 - a3))),
        "一个窗口：数据 → 统计建模 → 出图 → 写结果",
        font(34),
        MUTED,
        alpha=int(255 * a3),
    )

    a4 = ease_out(fade(t, 1.45, 0.8))
    x = MARGIN + 6
    x = chip(d, x, 686, "v0.8.6", font(26, bold=True), CYAN) + 16
    x = chip(d, x, 686, "Windows 10/11", font(26, bold=True), MINT) + 16
    chip(d, x, 686, "MIT", font(26, bold=True), GOLD)

    # 右侧：四模式小签（不抢主标题）
    a5 = ease_out(fade(t, 1.9, 0.9))
    modes = [("科研", "Lab", CYAN), ("开发", "Forge", MINT), ("办公", "Desk", ORANGE), ("创作", "Muse", PURPLE)]
    bx, by = W - 620, 356
    for i, (cn, en, color) in enumerate(modes):
        y = by + i * 76
        d.rounded_rectangle([bx, y, bx + 8, y + 56], radius=4, fill=color + (int(220 * a5),))
        text(d, (bx + 26, y + 4), cn, font(38, bold=True), TEXT, alpha=int(255 * a5))
        text(d, (bx + 26 + 92, y + 18), en, font(24), color, alpha=int(230 * a5))

    return layer


def scene_pipeline(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.0, 0.6))
    text(d, (MARGIN, 210), "一条链路，留在一个窗口里", font(62, bold=True), TEXT, alpha=int(255 * a))

    steps = [
        ("读数据", "CSV / TSV / Excel", CYAN),
        ("统计建模", "常驻 Python / R 内核", MINT),
        ("出图", "figures/ · 300 dpi", ORANGE),
        ("写结果", "results/ · docx / PDF", PURPLE),
    ]
    y = 500
    gap = (W - MARGIN * 2 - 4 * 330) / 3
    for i, (cn, sub, color) in enumerate(steps):
        appear = ease_out_back(fade(t, 0.25 + i * 0.55, 0.55))
        if appear <= 0:
            continue
        x = MARGIN + i * (330 + gap)
        cx, cy = x + 165, y
        d.rounded_rectangle([cx - 165 * appear, cy - 96 * appear, cx + 165 * appear, cy + 96 * appear],
                            radius=20, fill=tuple(CARD) + (int(235 * appear),), outline=tuple(color) + (int(120 * appear),), width=2)
        text(d, (cx, cy - 44), cn, font(40, bold=True), TEXT, anchor="ma", alpha=int(255 * appear))
        text(d, (cx, cy + 12), sub, font(23), MUTED, anchor="ma", alpha=int(230 * appear))
        if i > 0:
            line_a = ease_out(fade(t, 0.25 + i * 0.55 - 0.2, 0.4))
            lx = x - gap
            d.line([(lx + 8, cy), (lx + gap - 8, cy)], fill=tuple(MUTED) + (int(120 * line_a),), width=2)
            # 箭头
            d.polygon([(x - 18, cy - 7), (x - 4, cy), (x - 18, cy + 7)], fill=tuple(MUTED) + (int(150 * line_a),))

    a2 = ease_out(fade(t, 2.9, 0.8))
    notes = [
        ("对话与笔记本共用同一个内核", "这一轮读进来的数据框，下一轮还在"),
        ("产物自动记账", "每条带模型、权限档、内核与时间"),
    ]
    for i, (strong, weak) in enumerate(notes):
        y = 700 + i * 66
        d.rounded_rectangle([MARGIN, y + 10, MARGIN + 6, y + 34], radius=3, fill=tuple(CYAN) + (int(200 * a2),))
        text(d, (MARGIN + 22, y), strong, font(30, bold=True), TEXT, alpha=int(255 * a2))
        text(d, (MARGIN + 22 + d.textlength(strong, font=font(30, bold=True)) + 18, y + 8), weak,
             font(24), MUTED, alpha=int(235 * a2))

    return layer


def scene_modes(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.0, 0.6))
    text(d, (MARGIN, 150), "四种模式，四套默认值", font(58, bold=True), TEXT, alpha=int(255 * a))
    text(d, (MARGIN, 232), "切换只改界面与默认权限：不切会话、不重启内核、不改当前会话权限",
         font(26), MUTED, alpha=int(235 * a))

    cards = [
        ("科研", "Lab", CYAN, ["数据面板 · 列类型与缺失", "文献 PDF 与 DOI 笔记", "产物复现信息可核对"]),
        ("开发", "Forge", MINT, ["只读 git 与工作树 diff", "测试汇总 · 日志可跳转", "提交 / PR 只出草稿"]),
        ("办公", "Desk", ORANGE, ["文档卡导出 docx / PDF", "任务清单与 ICS 日程", "邮件草稿不发出去"]),
        ("创作", "Muse", PURPLE, ["素材库与拼版画布", "草稿变体并排 diff", "工作区快照可复原"]),
    ]
    cw, ch = 760, 250
    gx, gy = 60, 40
    x0, y0 = MARGIN, 320
    spotlight = int(clamp01((t - 1.2) / 3.2) * 4) if t > 1.2 else -1

    for i, (cn, en, color, bullets) in enumerate(cards):
        appear = ease_out(fade(t, 0.2 + i * 0.22, 0.55))
        if appear <= 0:
            continue
        col, row = i % 2, i // 2
        x = x0 + col * (cw + gx)
        y = y0 + row * (ch + gy)
        lift = -8 if spotlight == i else 0
        alpha = int(255 * appear)
        outline = color if spotlight == i else LINE
        d.rounded_rectangle([x, y + lift, x + cw, y + ch + lift], radius=24,
                            fill=tuple(CARD) + (alpha,), outline=tuple(outline) + (alpha,),
                            width=3 if spotlight == i else 2)
        d.rounded_rectangle([x + 28, y + 28 + lift, x + 34, y + 64 + lift], radius=3, fill=color + (alpha,))
        text(d, (x + 52, y + 22 + lift), cn, font(38, bold=True), TEXT, alpha=alpha)
        text(d, (x + 52 + 92, y + 34 + lift), en, font(22), color, alpha=int(220 * appear))
        for j, b in enumerate(bullets):
            text(d, (x + 52, y + 92 + j * 44 + lift), "· " + b, font(25), (206, 216, 232), alpha=alpha)

    a2 = ease_out(fade(t, 14.2, 0.9))
    text(d, (MARGIN, 930), "配色与模式解耦：静墨留白 · 驾驶舱 · 暖纸 · 深空玻璃", font(24), MUTED, alpha=int(220 * a2))
    return layer


def mock_table(d, box, alpha):
    x0, y0, x1, y1 = box
    rows = 5
    d.rounded_rectangle(box, radius=10, fill=(12, 18, 30, alpha), outline=(46, 58, 80, alpha), width=1)
    for r in range(rows):
        y = y0 + 18 + r * 26
        w = (x1 - x0 - 36) * (0.9 if r == 0 else 0.55 + 0.28 * ((r * 7) % 5) / 5)
        d.rounded_rectangle([x0 + 18, y, x0 + 18 + w, y + 12], radius=6,
                            fill=((60, 74, 96) if r == 0 else (40, 52, 70)) + (alpha,))
    text(d, (x0 + 16, y1 - 34), "n = 120 · 缺失 0.4%", font(20), MUTED, alpha=alpha)


def mock_artifacts(d, box, alpha):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, radius=10, fill=(12, 18, 30, alpha), outline=(46, 58, 80, alpha), width=1)
    for i in range(3):
        y = y0 + 16 + i * 46
        d.rounded_rectangle([x0 + 16, y, x0 + 52, y + 36], radius=6, fill=(46, 58, 80, alpha))
        d.rounded_rectangle([x0 + 64, y + 6, x0 + 64 + 150, y + 16], radius=4, fill=(60, 74, 96, alpha))
        d.rounded_rectangle([x0 + 64, y + 22, x0 + 64 + 96, y + 30], radius=4, fill=(40, 52, 70, alpha))
        text(d, (x1 - 130, y + 8), "R² 0.9" + str(i + 1), font(18, mono=True), CYAN, alpha=alpha)


def mock_git(d, box, alpha):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, radius=10, fill=(12, 18, 30, alpha), outline=(46, 58, 80, alpha), width=1)
    text(d, (x0 + 16, y0 + 12), "main · 2 ahead", font(18, mono=True), MUTED, alpha=alpha)
    for i in range(4):
        y = y0 + 48 + i * 24
        col = MINT if i % 2 == 0 else ORANGE
        sign = "+" if i % 2 == 0 else "−"
        d.rounded_rectangle([x0 + 16, y, x0 + 34, y + 16], radius=3, fill=col + (int(alpha * 0.22),))
        d.text((x0 + 22, y + 1), sign, font=font(15, mono=True), fill=col + (alpha,))
        d.rounded_rectangle([x0 + 42, y + 4, x0 + 42 + 140 + (i * 22), y + 12], radius=4,
                            fill=(60, 74, 96, alpha))


def mock_doc(d, box, alpha):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, radius=10, fill=(12, 18, 30, alpha), outline=(46, 58, 80, alpha), width=1)
    d.rounded_rectangle([x0 + 16, y0 + 14, x0 + 120, y0 + 26], radius=4, fill=(200, 210, 230, alpha))
    for i in range(4):
        y = y0 + 40 + i * 18
        d.rounded_rectangle([x0 + 16, y, x0 + 16 + (150 if i % 2 == 0 else 108), y + 8], radius=3,
                            fill=(48, 60, 80, alpha))
    x = x0 + 16
    for name, col in (("docx", CYAN), ("pdf", ORANGE)):
        w = 58
        d.rounded_rectangle([x, y1 - 34, x + w, y1 - 12], radius=10, fill=col + (int(alpha * 0.2),), outline=col + (alpha,), width=1)
        text(d, (x + 12, y1 - 32), name, font(16, mono=True), col, alpha=alpha)
        x += w + 10


def mock_canvas(d, box, alpha):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, radius=10, fill=(12, 18, 30, alpha), outline=(46, 58, 80, alpha), width=1)
    page = [x0 + 22, y0 + 14, x0 + 22 + 132, y1 - 14]
    d.rounded_rectangle(page, radius=4, fill=(236, 240, 246, alpha))
    d.rectangle([page[0] + 10, page[1] + 10, page[2] - 10, page[1] + 52], fill=(190, 200, 214, alpha))
    d.rectangle([page[0] + 10, page[1] + 62, page[2] - 30, page[1] + 76], fill=(206, 214, 226, alpha))
    d.rectangle([page[0] + 10, page[1] + 84, page[2] - 44, page[1] + 98], fill=(206, 214, 226, alpha))
    text(d, (page[2] + 16, y0 + 20), "PNG", font(18, mono=True), CYAN, alpha=alpha)
    text(d, (page[2] + 16, y0 + 46), "PDF", font(18, mono=True), ORANGE, alpha=alpha)


def scene_features(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.0, 0.6))
    text(d, (MARGIN, 138), "看得到的产物，查得到的来历", font(58, bold=True), TEXT, alpha=int(255 * a))

    tiles = [
        ("数据面板", "每列类型、缺失率、描述统计", mock_table),
        ("产物账本", "模型 / 权限 / 内核 / 时间", mock_artifacts),
        ("只读 git", "分支、变更、diff 增绿删红", mock_git),
        ("文档与画布", "docx · PDF · 拼版导出", mock_doc),
        ("画布拼版", "图片 + 文字层，导出 PNG/PDF", mock_canvas),
    ]
    cw, ch = 520, 250
    gx, gy = 34, 30
    x0, y0 = MARGIN, 250
    # 3 + 2 布局；全部出现后按 2.2 秒轮换高亮，避免后半段画面死住
    spotlight = -1
    if t > 2.6:
        spotlight = int((t - 2.6) / 2.2) % len(tiles)

    for i, (title, sub, painter) in enumerate(tiles):
        appear = ease_out(fade(t, 0.15 + i * 0.28, 0.55))
        if appear <= 0:
            continue
        col, row = i % 3, i // 3
        x = x0 + col * (cw + gx)
        y = y0 + row * (ch + gy)
        alpha = int(250 * appear)
        on = spotlight == i
        d.rounded_rectangle([x, y, x + cw, y + ch], radius=20,
                            fill=tuple(CARD) + (alpha,),
                            outline=(tuple(CYAN) if on else tuple(LINE)) + (alpha,),
                            width=3 if on else 2)
        text(d, (x + 24, y + 18), title, font(28, bold=True), TEXT, alpha=alpha)
        text(d, (x + 24, y + 58), sub, font(19), MUTED, alpha=alpha)
        painter(d, (x + 24, y + 96, x + cw - 24, y + ch - 18), int(alpha * 0.95))

    a2 = ease_out(fade(t, 6.6, 0.8))
    text(d, (MARGIN, 880), "不编数字：抽不到统计量就写「只有代码，没有统计量」", font(26), (200, 210, 228), alpha=int(240 * a2))
    return layer


def scene_skills(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.0, 0.6))
    text(d, (MARGIN, 150), "技能中心：按模式加载，不装黑盒", font(56, bold=True), TEXT, alpha=int(255 * a))
    text(d, (MARGIN, 232), "项目级 > 用户级 > 内置；同名被覆盖的也会列出来", font(25), MUTED, alpha=int(235 * a))

    groups = [
        ("科研", CYAN, ["描述统计", "混合模型", "排序与 PERMANOVA", "投稿图", "双语图注", "文献推荐"]),
        ("开发", MINT, ["提交信息", "代码自查", "测试缺口", "发布说明"]),
        ("办公", ORANGE, ["周报", "会议纪要", "邮件草稿", "docx 排版", "汇报提纲"]),
        ("创作", PURPLE, ["拼版构图", "配色", "替代文本", "文案变体", "快照说明"]),
    ]
    y = 330
    for gi, (name, color, items) in enumerate(groups):
        appear = ease_out(fade(t, 0.2 + gi * 0.35, 0.5))
        if appear <= 0:
            continue
        text(d, (MARGIN, y + 6), name, font(30, bold=True), color, alpha=int(255 * appear))
        x = MARGIN + 120
        for ci, item in enumerate(items):
            ca = ease_out(fade(t, 0.5 + gi * 0.35 + ci * 0.06, 0.35))
            if ca <= 0:
                break
            w = d.textlength(item, font=font(22)) + 36
            if x + w > W - MARGIN:
                break
            d.rounded_rectangle([x, y, x + w, y + 44], radius=22, fill=tuple(CARD) + (int(240 * ca),),
                                outline=tuple(color) + (int(140 * ca),), width=2)
            text(d, (x + 18, y + 9), item, font(22), (222, 230, 242), alpha=int(250 * ca))
            x += w + 10
        y += 76

    a2 = ease_out(fade(t, 3.4, 0.9))
    facts = [
        ("20 个内置技能", "随包只读，升级即更新"),
        ("按模式生效", "开发技能不会出现在科研会话"),
        ("目录导入导出", "预览校验后再写入，同名不覆盖"),
    ]
    for i, (strong, weak) in enumerate(facts):
        x = MARGIN + i * 580
        d.rounded_rectangle([x, 700, x + 520, 812], radius=18, fill=tuple(CARD) + (int(235 * a2),),
                            outline=tuple(LINE) + (int(200 * a2),), width=2)
        text(d, (x + 24, 720), strong, font(28, bold=True), TEXT, alpha=int(255 * a2))
        text(d, (x + 24, 766), weak, font(21), MUTED, alpha=int(235 * a2))

    text(d, (MARGIN, 900), "不联网安装：技能正文是「指令」，来源不明的技能不进门", font(24), (200, 210, 228), alpha=int(230 * a2))
    return layer


def scene_safety(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.0, 0.6))
    text(d, (MARGIN, 220), "危险动作逐次审批，每一步留痕", font(56, bold=True), TEXT, alpha=int(255 * a))

    rows = [
        ("三档权限", "自动拦截 / 请求批准 / 完全访问；审批超时按拒绝"),
        ("只读与方案门", "未批准方案时非只读工具一律拒绝"),
        ("审计可查", ".omcp/logs/audit.jsonl；可查询、可导出"),
        ("数据只去你配的端点", "没有遥测、没有账号；内容只到模型 provider"),
    ]
    for i, (strong, weak) in enumerate(rows):
        appear = ease_out(fade(t, 0.25 + i * 0.3, 0.5))
        y = 380 + i * 92
        alpha = int(255 * appear)
        d.ellipse([MARGIN, y + 8, MARGIN + 14, y + 22], fill=tuple(MINT) + (alpha,))
        text(d, (MARGIN + 34, y), strong, font(32, bold=True), TEXT, alpha=alpha)
        text(d, (MARGIN + 34 + d.textlength(strong, font=font(32, bold=True)) + 22, y + 8), weak,
             font(23), MUTED, alpha=alpha)

    a2 = ease_out(fade(t, 2.2, 0.8))
    text(d, (MARGIN, 838), "但它不是安全边界：应用以你的用户权限运行，没有沙箱。", font(26), (214, 180, 120), alpha=int(240 * a2))
    text(d, (MARGIN, 882), "审批门防误操作，挡不住恶意进程——这一点写在文档第一屏。", font(23), MUTED, alpha=int(220 * a2))
    return layer


def scene_close(t: float) -> Image.Image:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    a = ease_out(fade(t, 0.05, 0.8))
    text(d, (W // 2, 330), "oh my coding pi", font(96, bold=True), TEXT, anchor="ma", alpha=int(255 * a))
    a2 = ease_out(fade(t, 0.4, 0.8))
    text(d, (W // 2, 452), "让一次分析从数据到结论有据可查、有险可拦、有活可续。",
         font(34), (200, 210, 228), anchor="ma", alpha=int(245 * a2))

    a3 = ease_out(fade(t, 0.8, 0.8))
    d.rounded_rectangle([W // 2 - 470, 552, W // 2 + 470, 640], radius=18,
                        fill=tuple(CARD) + (int(240 * a3),), outline=tuple(CYAN) + (int(180 * a3),), width=2)
    text(d, (W // 2, 568), "github.com/sumeiyuya/oh-my-coding-pi", font(34, mono=True), CYAN, anchor="ma", alpha=int(250 * a3))

    a4 = ease_out(fade(t, 1.2, 0.8))
    items = ["v0.8.6", "Windows 10/11 x64", "MIT", "未签名安装包"]
    total = 0
    widths = []
    for s in items:
        w = d.textlength(s, font=font(26, bold=True)) + 44
        widths.append(w)
        total += w + 16
    x = W // 2 - (total - 16) // 2
    colors = [CYAN, MINT, GOLD, MUTED]
    for s, w, col in zip(items, widths, colors):
        d.rounded_rectangle([x, 700, x + w, 750], radius=25, fill=tuple(col) + (int(40 * a4),), outline=tuple(col) + (int(150 * a4),), width=2)
        text(d, (x + 22, 711), s, font(26, bold=True), col if col is not MUTED else MUTED, alpha=int(240 * a4))
        x += w + 16

    a5 = ease_out(fade(t, 1.8, 0.8))
    text(d, (W // 2, 838), "下载：Releases → v0.8.6 → SHA256SUMS.txt 校验", font(24), MUTED, anchor="ma", alpha=int(230 * a5))
    return layer


SCENES = [
    (0.0, 5.0, scene_title),
    (5.0, 12.0, scene_pipeline),
    (12.0, 25.0, scene_modes),
    (25.0, 35.5, scene_features),
    (35.5, 44.5, scene_skills),
    (44.5, 49.5, scene_safety),
    (49.5, DURATION, scene_close),
]


def render_frame(t: float) -> Image.Image:
    frame = BACKGROUND.copy()
    for start, end, fn in SCENES:
        if start <= t < end:
            local = t - start
            dur = end - start
            layer = fn(local)
            # 场景交界处淡出，避免硬切
            out_a = 1.0 - clamp01((local - (dur - 0.35)) / 0.35)
            if out_a < 1.0:
                alpha = layer.split()[3].point(lambda v: int(v * out_a))
                layer.putalpha(alpha)
            frame = Image.alpha_composite(frame, layer)
            break
    return frame.convert("RGB")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--poster", action="store_true", help="只出封面 PNG")
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    poster = render_frame(3.2)
    poster_path = OUT_DIR / "omcp-0.8.6-poster.png"
    poster.save(poster_path)
    print("poster:", poster_path)

    if args.poster:
        return

    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    out = OUT_DIR / "omcp-0.8.6-promo.mp4"
    cmd = [
        ffmpeg, "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        str(out),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    total = int(DURATION * FPS)
    try:
        for i in range(total):
            frame = render_frame(i / FPS)
            proc.stdin.write(frame.tobytes())
            if i % 150 == 0:
                print(f"  frame {i}/{total}", flush=True)
    finally:
        proc.stdin.close()
        err = proc.stderr.read().decode("utf-8", "ignore") if proc.stderr else ""
        code = proc.wait()
    if code != 0:
        raise SystemExit(f"ffmpeg 失败（{code}）：\n{err[-2000:]}")
    print("video:", out, f"{out.stat().st_size / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()
