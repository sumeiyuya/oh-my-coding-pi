#!/usr/bin/env python
"""为 0.8.6 宣传视频配音（离线，Windows SAPI · Microsoft Huihui Desktop）。

为什么不走 edge-tts：它的端点在当前网络下连不通（Speech.platform.bing.com 被重置）。
SAPI 是系统自带的中文女声，音质一般但完全离线、无账号、无版权问题。

做法：
1. 七段旁白各合成一个 WAV；每段试若干语速，直到塞得进该场景的时间预算；
2. 按场景起点把七段音频拼成一条 54 秒音轨（每段前留 0.35 秒）；
3. 与无声视频合成 → `omcp-0.8.6-promo-vo.mp4`，同时写 SRT 字幕。

用法：
    python analysis/scripts/make_promo_voice.py
    python analysis/scripts/make_promo_voice.py --voice "Microsoft Huihui Desktop"
"""

from __future__ import annotations

import argparse
import base64
import re
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
OUT = Path("results/reports/promo")
VO = OUT / "vo"

# 场景起点与旁白预算（秒）；与 make_promo_video.py 的 SCENES 对齐
SCENES = [
    (0.0, 4.6, "本地科研分析工作台，oh my coding pi，零点八点六。"),
    (5.0, 6.6, "读数据、统计建模、出图、写结果，都在一个窗口里完成。"),
    (12.0, 12.2, "科研、开发、办公、创作；四种模式，四套默认值，切换不打断会话。"),
    (25.0, 9.6, "数据面板、产物账本、只读 git，还有文档导出和拼版画布。"),
    (35.5, 8.2, "技能中心：二十个内置技能，按模式加载，同名时项目优先。"),
    (44.5, 4.2, "危险动作逐次审批，每一步都留痕。"),
    (49.5, 3.6, "Windows 桌面，MIT 许可，GitHub 下载。"),
]

LEAD = 0.35  # 每段旁白相对场景起点的延迟
RATES = [0, 2, 4, 6, 8, 10]


def run_ps(script: str) -> str:
    """用 -EncodedCommand 跑 PowerShell，绕开引号与编码两层坑。"""
    enc = base64.b64encode(script.encode("utf-16-le")).decode()
    res = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="ignore",
    )
    if res.returncode != 0:
        raise SystemExit(f"PowerShell 失败：{res.stderr[:500]}")
    return res.stdout


def synthesize(text: str, rate: int, out: Path, voice: str) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    safe_path = str(out).replace("'", "''")
    safe_text = text.replace("'", "''")
    safe_voice = voice.replace("'", "''")
    ps = f"""
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('{safe_voice}')
$s.Rate = {rate}
$s.SetOutputToWaveFile('{safe_path}')
$s.Speak('{safe_text}')
$s.Dispose()
"""
    run_ps(ps)


def duration(path: Path) -> float:
    res = subprocess.run([FFMPEG, "-i", str(path)], capture_output=True, text=True, errors="ignore")
    m = re.search(r"Duration: (\d+):(\d+):(\d+\.\d+)", res.stderr)
    if not m:
        raise SystemExit(f"读不出时长：{path}\n{res.stderr[-400:]}")
    h, mi, s = int(m.group(1)), int(m.group(2)), float(m.group(3))
    return h * 3600 + mi * 60 + s


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default="Microsoft Huihui Desktop")
    ap.add_argument("--no-mux", action="store_true", help="只合成音频，不合成视频")
    args = ap.parse_args()

    VO.mkdir(parents=True, exist_ok=True)
    clips = []
    print(f"voice: {args.voice}")
    for i, (start, budget, text) in enumerate(SCENES):
        path = VO / f"s{i + 1}.wav"
        chosen = None
        for rate in RATES:
            synthesize(text, rate, path, args.voice)
            d = duration(path)
            if d <= budget - 0.15:
                chosen = (rate, d)
                break
        if chosen is None:
            raise SystemExit(f"第 {i + 1} 段即使 {RATES[-1]} 语速也超预算：{duration(path):.2f}s > {budget}s")
        rate, d = chosen
        print(f"  s{i + 1} rate={rate:+d}  {d:5.2f}s / 预算 {budget:.1f}s  「{text}」")
        clips.append((start, d, path))

    # 拼一条 54 秒音轨：每段 adelay 到场景起点，再补静音到全长
    total = 54.0
    inputs = []
    for _, _, path in clips:
        inputs += ["-i", str(path)]
    chains = []
    for idx, (start, _, _) in enumerate(clips):
        ms = int(round((start + LEAD) * 1000))
        chains.append(f"[{idx}:a]adelay={ms}|{ms},apad=whole_dur={total}s[a{idx}]")
    mix = "".join(f"[a{i}]" for i in range(len(clips)))
    filter_complex = ";".join(chains) + f";{mix}amix=inputs={len(clips)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[a]"
    narration = OUT / "narration.wav"
    subprocess.run(
        [FFMPEG, "-y", *inputs, "-filter_complex", filter_complex, "-map", "[a]",
         "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", str(narration)],
        check=True, capture_output=True,
    )
    print(f"narration: {narration}  {duration(narration):.2f}s")

    # SRT：按实际旁白区间写，标点是给读屏/静音观看的人用的
    def fmt(t: float) -> str:
        h = int(t // 3600)
        m = int((t % 3600) // 60)
        s = t % 60
        return f"{h:02d}:{m:02d}:{s:06.3f}".replace(".", ",")

    lines = []
    for i, (start, d, _) in enumerate(clips, 1):
        lines.append(f"{i}\n{fmt(start + LEAD)} --> {fmt(start + LEAD + d)}\n{SCENES[i - 1][2]}\n")
    srt = OUT / "omcp-0.8.6-promo.srt"
    srt.write_text("\n".join(lines), encoding="utf-8")
    print(f"subtitle: {srt}")

    if args.no_mux:
        return

    video = OUT / "omcp-0.8.6-promo.mp4"
    if not video.exists():
        raise SystemExit(f"先跑 make_promo_video.py 生成无声视频：{video}")
    final = OUT / "omcp-0.8.6-promo-vo.mp4"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(video), "-i", str(narration),
         "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", str(final)],
        check=True, capture_output=True,
    )
    print(f"video: {final}  {final.stat().st_size / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    sys.exit(main())
