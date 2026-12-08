#!/usr/bin/env python
"""为宣传片生成背景音乐（无旁白版）：程序化 ambient，54 秒，纯本地合成。

取向：安静的「编辑室氛围」——暖 pad 铺底、稀疏钟琴、换和弦时一记低频脉冲，
不加鼓、不加人声，适合放在科研工具的演示片下面。

结构（54s，5 个和弦 × 10.8s）：Am → Fmaj7 → Cmaj7 → G6 → Am
- 0–4s pad 淡入，6s 起钟琴进入，50–54s 整体淡出；
- 每个和弦切换点有一记 55 Hz 的软脉冲，给画面换场一个听觉锚点。

用法：
    python analysis/scripts/make_promo_music.py
    python analysis/scripts/make_promo_music.py --no-mux     # 只出 wav
"""

from __future__ import annotations

import argparse
import subprocess
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

import imageio_ffmpeg

SR = 44100
DUR = 54.0
N = int(SR * DUR)
OUT = Path("results/reports/promo")
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

# 和弦：根音 + 三和弦/七音（Hz），按 A4=440 算
CHORDS = [
    ("Am", [220.00, 261.63, 329.63, 440.00]),      # A3 C4 E4 A4
    ("Fmaj7", [174.61, 220.00, 261.63, 329.63]),   # F3 A3 C4 E4
    ("Cmaj7", [130.81, 196.00, 246.94, 329.63]),   # C3 G3 B3 E4
    ("G6", [196.00, 246.94, 293.66, 329.63]),      # G3 B3 D4 E4
    ("Am", [220.00, 261.63, 329.63, 440.00]),
]
CHORD_SEC = DUR / len(CHORDS)

# 钟琴音符：A 小调五声（A C D E G），按时间表稀疏出现
BELL_TIMES = [6.2, 8.9, 11.6, 14.8, 17.5, 20.4, 23.6, 26.8, 29.0, 32.0, 35.2, 38.0, 41.0, 44.0, 47.0]
BELL_NOTES = [880.00, 1046.50, 1174.66, 1318.51, 1567.98]


def env_adsr(n: int, attack: float, release: float, sustain: float = 1.0) -> np.ndarray:
    """线性 attack、指数 release 的包络（sustain 段按 1.0）。"""
    a = min(int(attack * SR), n)
    r = min(int(release * SR), n - a)
    env = np.ones(n) * sustain
    if a > 0:
        env[:a] = np.linspace(0, 1, a)
    if r > 0:
        env[n - r:] *= np.linspace(1, 0, r) ** 1.6
    return env


def pad_chord(freqs: list[float], seconds: float, detune: float) -> np.ndarray:
    """一个和弦的 pad：每个音 3 个泛音 + 轻微失谐 + 慢颤音。"""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for i, f in enumerate(freqs):
        f = f * (1 + detune)
        for h, amp in ((1, 0.5), (2, 0.18), (3, 0.07)):
            vib = 1 + 0.0025 * np.sin(2 * np.pi * (0.07 + 0.013 * i) * t + i)
            out += amp * np.sin(2 * np.pi * f * h * vib * t)
    # 慢起慢落，和弦之间留一点呼吸
    return out * env_adsr(n, attack=2.2, release=3.4) / max(1, len(freqs))


def bell(freq: float, pan: float) -> np.ndarray:
    n = int(1.9 * SR)
    t = np.arange(n) / SR
    wave = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(2 * np.pi * freq * 2.01 * t)
    wave *= np.exp(-t / 0.55)
    return wave * 0.16 * np.array([np.sqrt(1 - pan), np.sqrt(pan)])[:, None]


def low_pulse() -> np.ndarray:
    n = int(0.9 * SR)
    t = np.arange(n) / SR
    wave = np.sin(2 * np.pi * 55 * t) * np.exp(-t / 0.28)
    return wave * 0.22


def make_reverb_ir(seconds: float = 1.9) -> np.ndarray:
    rng = np.random.default_rng(7)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t / 0.6)
    sos = butter(2, 4200 / (SR / 2), btype="low", output="sos")
    ir = sosfilt(sos, ir)
    return ir / np.max(np.abs(ir)) * 0.5


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-mux", action="store_true")
    args = ap.parse_args()

    rng = np.random.default_rng(11)
    left = np.zeros(N)
    right = np.zeros(N)

    # 1) pad
    for ci, (_, freqs) in enumerate(CHORDS):
        start = int(ci * CHORD_SEC * SR)
        seg_len = int(CHORD_SEC * SR)
        seg = pad_chord(freqs, CHORD_SEC, detune=0.0)
        seg2 = pad_chord(freqs, CHORD_SEC, detune=0.0016)
        end = min(start + len(seg), N)
        left[start:end] += seg[: end - start]
        right[start:end] += seg2[: end - start]
        # 和弦交叠 0.6s，避免切换处出现台阶
        if ci > 0:
            overlap = int(0.6 * SR)
            left[start:start + overlap] += seg[:overlap] * np.linspace(0, 0.5, overlap)
            right[start:start + overlap] += seg2[:overlap] * np.linspace(0, 0.5, overlap)

    # 2) 钟琴（左右交替）
    for i, t0 in enumerate(BELL_TIMES):
        freq = BELL_NOTES[i % len(BELL_NOTES)] * (2 if i % 5 == 3 else 1)
        pan = 0.3 if i % 2 == 0 else 0.7
        n = int(1.9 * SR)
        start = int(t0 * SR)
        end = min(start + n, N)
        b = bell(freq, pan)
        left[start:end] += b[0, : end - start]
        right[start:end] += b[1, : end - start]

    # 3) 换场低频脉冲
    pulse = low_pulse()
    for ci in range(1, len(CHORDS)):
        start = int(ci * CHORD_SEC * SR)
        end = min(start + len(pulse), N)
        left[start:end] += pulse[: end - start]
        right[start:end] += pulse[: end - start]

    # 4) 极轻的空气声（给 pad 一点颗粒，避免太「电子」）
    air = rng.standard_normal(N) * 0.012
    sos = butter(2, 1800 / (SR / 2), btype="low", output="sos")
    air = sosfilt(sos, air) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.05 * np.arange(N) / SR))
    left += air
    right += np.roll(air, 2048) * 0.9

    # 5) 混响（同一份 IR，左右各卷一次）
    ir = make_reverb_ir()
    left = left * 0.78 + fftconvolve(left, ir, mode="same") * 0.22
    right = right * 0.78 + fftconvolve(right, ir, mode="same") * 0.22

    # 6) 整体淡入淡出 + 软限幅
    fade_in = int(3.0 * SR)
    fade_out = int(4.0 * SR)
    env = np.ones(N)
    env[:fade_in] = np.linspace(0, 1, fade_in) ** 1.4
    env[-fade_out:] = np.linspace(1, 0, fade_out) ** 1.4
    left *= env
    right *= env

    stereo = np.stack([left, right], axis=1)
    # 先按原始峰值归一到 1，再用很轻的 tanh 柔化（drive 0.7，不把中段全推到饱和）
    raw_peak = float(np.max(np.abs(stereo))) or 1.0
    stereo = stereo / raw_peak
    stereo = np.tanh(stereo * 0.7) / np.tanh(0.7)
    stereo *= 0.72  # 峰值 ≈ -2.8 dBFS，给编码留余量
    peak = float(np.max(np.abs(stereo)))
    pcm = (stereo * 32767).astype(np.int16)

    import wave

    music = OUT / "music.wav"
    music.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(music), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(pcm.tobytes())
    rms = float(np.sqrt(np.mean(stereo ** 2)))
    print(f"music: {music}  {DUR:.1f}s  峰值 {20 * np.log10(peak):.1f} dBFS  RMS {20 * np.log10(rms):.1f} dBFS")

    if args.no_mux:
        return

    video = OUT / "omcp-0.8.6-promo.mp4"
    if not video.exists():
        raise SystemExit(f"先跑 make_promo_video.py 生成无声视频：{video}")
    final = OUT / "omcp-0.8.6-promo-bgm.mp4"
    subprocess.run(
        [FFMPEG, "-y", "-i", str(video), "-i", str(music),
         "-filter_complex", "[1:a]loudnorm=I=-18:TP=-1.5:LRA=9[a]",
         "-map", "0:v", "-map", "[a]",
         "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "44100",
         "-shortest", "-movflags", "+faststart", str(final)],
        check=True, capture_output=True,
    )
    print(f"video: {final}  {final.stat().st_size / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()
