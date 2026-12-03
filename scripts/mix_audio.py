#!/usr/bin/env python3
"""
Procedural SFX synthesizer and audio mixer for science explainer videos.
Inspired by the zero-sample Python SFX approach used in Opus 5.5/Fable 5.2 workflows.
Generates stereo 48kHz WAV audio from a beats.json timeline, optionally mixing
voiceover and ducked background music with -14 LUFS loudness normalization.
"""

import argparse
import json
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Any

import numpy as np


SR = 48000


def biquad_bandpass(x: np.ndarray, freq: float, q: float, sr: int = SR) -> np.ndarray:
    """Simple zero-dependency second-order IIR bandpass filter."""
    w0 = 2.0 * np.pi * freq / sr
    alpha = np.sin(w0) / (2.0 * q)
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * np.cos(w0)
    a2 = 1.0 - alpha
    b0, b1, b2 = b0 / a0, b1 / a0, b2 / a0
    a1, a2 = a1 / a0, a2 / a0

    y = np.zeros_like(x, dtype=np.float64)
    x1 = x2 = y1 = y2 = 0.0
    for i in range(len(x)):
        xi = float(x[i])
        yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        y[i] = yi
        x2, x1 = x1, xi
        y2, y1 = y1, yi
    return y


def synth_sfx(cue_type: str, rng: np.random.Generator) -> np.ndarray:
    """Synthesize a clean stereo SFX buffer (shape: [N, 2], float64 in [-1, 1])."""
    cue = cue_type.lower().strip()

    if cue == "whoosh":
        dur = 0.42
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        noise = rng.normal(0.0, 1.0, n)
        # Sweep pitch feel via modulated bandpass + envelope
        env = np.sin(np.pi * (t / dur)) ** 1.7
        band = biquad_bandpass(noise, 650.0, 1.4) * 0.8 + biquad_bandpass(noise, 1400.0, 1.8) * 0.4
        mono = band * env * 0.45
        pan = np.linspace(-0.25, 0.25, n)
        return np.stack([mono * (0.5 - pan * 0.5), mono * (0.5 + pan * 0.5)], axis=1)

    if cue == "pop":
        dur = 0.11
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        f = 520.0 * np.exp(-t * 28.0) + 180.0
        phase = 2.0 * np.pi * np.cumsum(f) / SR
        env = np.exp(-t * 42.0) * (1.0 - np.exp(-t * 600.0))
        mono = np.sin(phase) * env * 0.65
        return np.stack([mono, mono], axis=1)

    if cue == "chime":
        dur = 0.95
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        freqs = [587.33, 880.0, 1174.66]  # D5, A5, D6 warm fifth/octave
        mono = np.zeros(n, dtype=np.float64)
        for idx, freq in enumerate(freqs):
            env = np.exp(-t * (3.2 + idx * 1.1)) * (1.0 - np.exp(-t * 320.0))
            mono += (0.5 / (idx + 1)) * np.sin(2.0 * np.pi * freq * t) * env
        # Slight stereo shimmer
        l = mono * (1.0 + 0.06 * np.sin(2.0 * np.pi * 3.0 * t))
        r = mono * (1.0 - 0.06 * np.sin(2.0 * np.pi * 3.0 * t))
        return np.stack([l, r], axis=1) * 0.55

    if cue == "tick":
        dur = 0.045
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        click = np.sin(2.0 * np.pi * 2400.0 * t) * np.exp(-t * 140.0)
        body = np.sin(2.0 * np.pi * 920.0 * t) * np.exp(-t * 95.0)
        mono = (click * 0.6 + body * 0.4) * (1.0 - np.exp(-t * 1800.0)) * 0.55
        return np.stack([mono, mono], axis=1)

    if cue == "shatter":
        dur = 0.65
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        thud = np.sin(2.0 * np.pi * (140.0 * np.exp(-t * 14.0) + 45.0) * t) * np.exp(-t * 10.0)
        shards = np.zeros(n, dtype=np.float64)
        for offset in np.linspace(0.0, 0.22, 9):
            idx = int(offset * SR)
            if idx < n:
                rem = n - idx
                tt = np.linspace(0, rem / SR, rem, endpoint=False)
                f = float(rng.uniform(1800.0, 5200.0))
                shards[idx:] += np.sin(2.0 * np.pi * f * tt) * np.exp(-tt * 28.0) * 0.22
        noise = biquad_bandpass(rng.normal(0.0, 1.0, n), 3200.0, 1.2) * np.exp(-t * 12.0) * 0.35
        mono = (thud * 0.55 + shards + noise) * 0.65
        return np.stack([mono, mono], axis=1)

    if cue == "sub_drop":
        dur = 0.75
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        f = 110.0 * np.exp(-t * 3.8) + 42.0
        phase = 2.0 * np.pi * np.cumsum(f) / SR
        env = np.exp(-t * 4.0) * (1.0 - np.exp(-t * 90.0))
        mono = np.sin(phase) * env * 0.7
        return np.stack([mono, mono], axis=1)

    if cue == "pencil_scratch":
        dur = 0.22
        n = int(dur * SR)
        t = np.linspace(0, dur, n, endpoint=False)
        noise = rng.normal(0.0, 1.0, n)
        texture = biquad_bandpass(noise, 2600.0, 2.2) * 0.7 + biquad_bandpass(noise, 4100.0, 2.8) * 0.4
        am = 0.6 + 0.4 * np.sin(2.0 * np.pi * 38.0 * t)
        env = np.sin(np.pi * (t / dur)) ** 0.8
        mono = texture * am * env * 0.35
        return np.stack([mono, mono], axis=1)

    # Fallback soft blip
    dur = 0.15
    n = int(dur * SR)
    t = np.linspace(0, dur, n, endpoint=False)
    mono = np.sin(2.0 * np.pi * 660.0 * t) * np.exp(-t * 25.0) * 0.4
    return np.stack([mono, mono], axis=1)


def decode_audio_to_stereo(path: Path, total_samples: int) -> np.ndarray:
    """Decode any audio file to 48kHz stereo float64 padded/trimmed to total_samples."""
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = Path(tf.name)
    try:
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(path), "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le",
                str(tmp_wav),
            ],
            check=True,
        )
        with wave.open(str(tmp_wav), "rb") as wf:
            frames = wf.readframes(wf.getnframes())
        arr = np.frombuffer(frames, dtype=np.int16).astype(np.float64) / 32768.0
        stereo = arr.reshape(-1, 2)
        out = np.zeros((total_samples, 2), dtype=np.float64)
        copy_n = min(len(stereo), total_samples)
        out[:copy_n] = stereo[:copy_n]
        return out
    finally:
        tmp_wav.unlink(missing_ok=True)


def compute_ducking_envelope(voice: np.ndarray, threshold: float = 0.025, duck_gain: float = 0.35) -> np.ndarray:
    """Smooth gain curve that ducks BGM when voice signal is active."""
    energy = np.mean(np.abs(voice), axis=1)
    win = int(0.18 * SR)
    kernel = np.ones(win) / win
    smooth = np.convolve(energy, kernel, mode="same")
    active = np.clip((smooth - threshold) / (threshold * 2.0), 0.0, 1.0)
    return 1.0 - active * (1.0 - duck_gain)


def write_wav(path: Path, stereo: np.ndarray) -> None:
    clipped = np.clip(stereo, -0.99, 0.99)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def main() -> None:
    parser = argparse.ArgumentParser(description="Synthesize beat-synced SFX & mix audio to -14 LUFS.")
    parser.add_argument("--beats", required=True, help="Path to beats.json")
    parser.add_argument("--output", required=True, help="Output WAV path")
    parser.add_argument("--voice", default=None, help="Optional voiceover audio path")
    parser.add_argument("--bgm", default=None, help="Optional background music path")
    parser.add_argument("--bgm-gain", type=float, default=0.22, help="Base BGM gain before ducking")
    parser.add_argument("--no-loudnorm", action="store_true", help="Skip ffmpeg EBU R128 loudnorm")
    args = parser.parse_args()

    beats_data: dict[str, Any] = json.loads(Path(args.beats).read_text(encoding="utf-8"))
    duration = float(beats_data.get("duration") or 0.0)
    if duration <= 0.0 and beats_data.get("beats"):
        duration = max(float(b.get("end", 0.0)) for b in beats_data["beats"])
    duration = max(duration, 1.0)
    total_samples = int(round(duration * SR))

    rng = np.random.default_rng(42)
    mix = np.zeros((total_samples, 2), dtype=np.float64)

    # 1. Layer procedural SFX at exact beat timestamps
    cue_count = 0
    for beat in beats_data.get("beats", []):
        for sfx in beat.get("sfx", []):
            t_sec = float(sfx.get("time", beat.get("start", 0.0)))
            cue_type = str(sfx.get("type", "tick"))
            gain = float(sfx.get("gain", 0.5))
            buf = synth_sfx(cue_type, rng) * gain
            idx = int(round(t_sec * SR))
            if 0 <= idx < total_samples:
                end_idx = min(total_samples, idx + len(buf))
                mix[idx:end_idx] += buf[: end_idx - idx]
                cue_count += 1

    # 2. Mix optional voice & ducked BGM
    voice_buf = None
    if args.voice:
        voice_buf = decode_audio_to_stereo(Path(args.voice), total_samples)
        mix += voice_buf

    if args.bgm:
        bgm_buf = decode_audio_to_stereo(Path(args.bgm), total_samples) * args.bgm_gain
        if voice_buf is not None:
            duck_env = compute_ducking_envelope(voice_buf)[:, None]
            bgm_buf = bgm_buf * duck_env
        mix += bgm_buf

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if args.no_loudnorm:
        write_wav(out_path, mix)
        print(f"Wrote raw mix ({cue_count} SFX cues, {duration:.2f}s): {out_path}")
        return

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        raw_wav = Path(tf.name)
    try:
        write_wav(raw_wav, mix)
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(raw_wav),
                "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
                "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le",
                str(out_path),
            ],
            check=True,
        )
        print(f"Mixed & normalized to -14 LUFS ({cue_count} SFX cues, {duration:.2f}s): {out_path}")
    finally:
        raw_wav.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
