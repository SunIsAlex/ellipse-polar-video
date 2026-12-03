#!/usr/bin/env python3
"""
Generate SHA1-cached Chinese STEM narration (edge-tts zh-CN-YunyangNeural),
studio-EQ voice track, D-key warm ambient pad, beats.json, and beats_data.js.
"""
import asyncio
import hashlib
import json
import os
import subprocess
import wave
from pathlib import Path

import edge_tts
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
CACHE = BUILD / "tts_cache"
BUILD.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(parents=True, exist_ok=True)

SR = 48000
VOICE = "zh-CN-YunyangNeural"
RATE = "-2%"
PITCH = "-2Hz"
VOCAL_EQ = "highpass=f=80,equalizer=f=220:t=q:w=1.2:g=1.5,equalizer=f=3200:t=q:w=1.5:g=-1.4"

# 12 beats following 5-Act STEM structure + 3 Full-Screen Blackboards + Timed Practice Exercise
RAW_BEATS = [
    {
        "id": "hook_discovery",
        "act": "ACT I · 01 / THE PUZZLE",
        "view": "view-hero",
        "spoken": (
            "在椭圆外任取一点P，过P作椭圆的两条切线，切点为A和B。"
            "再过P任意作一条割线，交椭圆于M、N两点。"
            "接着过M作一条平行于PA的直线，让切点弦AB恰好经过线段MQ的中点。"
            "神奇的事情发生了：无论割线怎样旋转，直线NQ总会精准穿过切点A！"
        ),
        "segments": [
            ("在椭圆外任取一点 P，作两条切线，切点为 A、B，再过 P 作割线交椭圆于 M、N。",
             "Take P outside an ellipse, draw tangents PA, PB, and a secant meeting the ellipse at M, N."),
            ("过 M 作 MQ 平行于 PA，使切点弦 AB 恰好经过 MQ 的中点 K。",
             "Draw MQ parallel to PA so that chord AB passes through the midpoint K of MQ."),
            ("无论割线怎样旋转，直线 NQ 竟然始终精准穿过切点 A！",
             "No matter how the secant rotates, line NQ always passes straight through point A!"),
        ],
        "sfx_rel": [(0.08, "sub_drop", 0.48), (0.35, "pop", 0.35), (0.68, "whoosh", 0.42), (0.86, "chime", 0.55)],
    },
    {
        "id": "problem_setup",
        "act": "ACT II · 02 / REVERSE TRANSLATION",
        "view": "view-split",
        "spoken": (
            "这个几何性质，纯粹靠高中知识能证明吗？"
            "如果直接设坐标硬算六个点的位置，计算量会瞬间爆炸。"
            "更聪明的办法是倒推翻译：先记割线MN与切点弦AB的交点为R，"
            "把待证的共线条件反过来，设直线AN交M的平行线于Q撇，"
            "我们只需要证明：AB与MQ撇的交点K，恰好就是MQ撇的中点。"
        ),
        "segments": [
            ("直接硬算六个点的坐标会引发代数灾难，不如换用「同一法」倒推。",
             "Brute-forcing six points explodes algebraically; instead, use reverse identification."),
            ("记 R = MN ∩ AB，再设 Q' = AN ∩ ℓ(M∥PA)，只需证 K 为 MQ' 中点。",
             "Let R = MN ∩ AB and Q' = AN ∩ ℓ(M∥PA); it suffices to prove K bisects MQ'."),
        ],
        "sfx_rel": [(0.05, "whoosh", 0.38), (0.45, "pop", 0.36), (0.82, "tick", 0.32)],
    },
    {
        "id": "sim_reduction",
        "act": "ACT II · 03 / SIMILAR TRIANGLES",
        "view": "view-split",
        "spoken": (
            "看着左边的图形，两组相似三角形直接帮我们完成比例翻译。"
            "设过P的割线为X(t)等于P加t倍的d向量，M、R、N对应的参数为tM、tR、tN。"
            "在蓝色三角形RKM相似于RAP中，向量MK等于一减tM除以tR，倍的向量PA。"
            "同理在金色三角形NMQ撇相似于NPA中，向量MQ撇等于一减tM除以tN，倍的向量PA。"
            "因此K是中点等价于向量MQ撇等于两倍向量MK，消去PA并整理，目标瞬间化为tR分之二等于tM分之一加tN分之一。"
            "无论M、N前后顺序如何，有向参数都会自动把方向包进去。"
        ),
        "segments": [
            ("设割线 X(t) = P + t·d⃗，蓝影 △RKM ∼ △RAP 直接给出 MK⃗ = (1 − tₘ/tᵣ) PA⃗。",
             "With X(t) = P + t·d, blue △RKM ∼ △RAP gives MK = (1 − tₘ/tᵣ)·PA right beside the figure."),
            ("同理金影 △NMQ' ∼ △NPA 给出 MQ'⃗ = (1 − tₘ/tₙ) PA⃗。",
             "Gold △NMQ' ∼ △NPA likewise gives MQ' = (1 − tₘ/tₙ)·PA."),
            ("K 为中点 ⇔ MQ'⃗ = 2 MK⃗ ⇔ 2/tᵣ = 1/tₘ + 1/tₙ，有向参数自动兼容 M、N 顺序。",
             "Midpoint ⇔ MQ' = 2·MK ⇔ 2/tᵣ = 1/tₘ + 1/tₙ; signed parameters handle both M, N orders."),
        ],
        "sfx_rel": [(0.05, "whoosh", 0.36), (0.35, "pop", 0.34), (0.68, "tick", 0.32), (0.88, "chime", 0.48)],
    },
    {
        "id": "chord_of_contact",
        "act": "ACT III · 04 / POLAR & PARAMETRIC SECANT",
        "view": "view-split",
        "spoken": (
            "目标已经明确，现在用高中解析几何一举攻破它。"
            "首先，切点A和B分别满足切线方程，由于两条切线都过点P，用同构法立刻写出切点弦AB的方程："
            "x0 x除以a方，加上y0 y除以b方，等于1。"
            "接着，把过点P的割线PMN写成标准直线的参数方程：x等于x0加t乘cos西塔，y等于y0加t乘sin西塔。"
            "其中参数t，恰好就是割线上的点到P的有向距离。"
        ),
        "segments": [
            ("利用切线同构法（「留一代一」），切点弦 AB 方程为 x₀x/a² + y₀y/b² = 1。",
             "By tangent isomorphism, chord of contact AB is x₀x/a² + y₀y/b² = 1."),
            ("设割线 PMN 参数方程为 x = x₀ + t cosθ, y = y₀ + t sinθ，t 为到 P 的有向距离。",
             "Write secant PMN as x = x₀ + t cosθ, y = y₀ + t sinθ, where t is signed distance from P."),
        ],
        "sfx_rel": [(0.06, "whoosh", 0.36), (0.48, "pop", 0.36), (0.85, "tick", 0.30)],
    },
    {
        "id": "bb_vieta",
        "act": "ACT III · 05 / BLACKBOARD",
        "view": "view-blackboard",
        "bb_index": 1,
        "spoken": (
            "这一步计算量密集，我们在全屏黑板上完成联立与韦达定理消元。"
            "为了看清结构，先记三个常数A0、B0、C0，其中C0就是P点代入椭圆左式减一，显然大于零。"
            "把参数方程代入切点弦AB，展开只剩一次项，直接解出tR等于负的B0分之C0。"
            "再把参数方程代入椭圆方程，整理成关于t的二次方程：A0 t方加2 B0 t加C0等于0。"
            "由韦达定理，两根之和等于负A0分之2 B0，两根之积等于A0分之C0。"
            "于是tM分之一加tN分之一，在相除的一瞬间，A0完美约去，结果刚好等于负C0分之2 B0，恰好就是tR分之二！"
            "这就严格证明了Q撇与Q重合，A、N、Q三点共线。"
        ),
        "segments": [
            ("① 令 A₀ = cos²θ/a² + sin²θ/b²，B₀ = x₀cosθ/a² + y₀sinθ/b²，C₀ = x₀²/a² + y₀²/b² − 1。",
             "① Define constants A₀, B₀, C₀ cleanly from the secant direction and P(x₀, y₀)."),
            ("② 代入切点弦 AB，直接解出唯一交点参数 tᵣ = −C₀ / B₀。",
             "② Substituting into chord AB immediately gives tᵣ = −C₀ / B₀."),
            ("③ 代入椭圆方程得 A₀t² + 2B₀t + C₀ = 0；④ 韦达定理给出 tₘ + tₙ 与 tₘtₙ。",
             "③ Ellipse intersection gives A₀t² + 2B₀t + C₀ = 0; ④ Apply Vieta's formulas."),
            ("⑤ 相除时 A₀ 完美约去：1/tₘ + 1/tₙ = −2B₀/C₀；⑥ 恰等于 2/tᵣ，证毕！",
             "⑤ A₀ cancels cleanly: 1/tₘ + 1/tₙ = −2B₀/C₀ = 2/tᵣ ⇒ A, N, Q collinear!"),
        ],
        "sfx_rel": [
            (0.03, "whoosh", 0.35), (0.16, "tick", 0.30), (0.32, "tick", 0.30),
            (0.49, "tick", 0.30), (0.66, "pop", 0.40), (0.85, "chime", 0.60),
        ],
    },
    {
        "id": "pole_polar_harmonic",
        "act": "ACT IV · 06 / POLE & POLAR",
        "view": "view-split",
        "spoken": (
            "算完之后回头看：为什么A0会那么巧地被约掉？这不是巧合，而是射影几何中的极点与极线。"
            "在二次曲线中，点P叫做极点，切点弦AB正是P对应的极线。"
            "刚才证明的 tR分之二 等于 tM分之一 加 tN分之一，换成交比写法，"
            "就是P、R调和分割M、N，交比恒等于负1。"
        ),
        "segments": [
            ("A₀ 神秘消去并非巧合：P 是椭圆的极点，切点弦 AB 正是 P 的极线。",
             "The cancellation of A₀ is no accident: P is the Pole and chord AB is its Polar."),
            ("2/tᵣ = 1/tₘ + 1/tₙ 等价于交比 (P, R; M, N) = −1，即调和点列。",
             "2/tᵣ = 1/tₘ + 1/tₙ is literally the Harmonic Range: cross-ratio (P, R; M, N) = −1."),
        ],
        "sfx_rel": [(0.05, "sub_drop", 0.44), (0.50, "pop", 0.36), (0.85, "chime", 0.42)],
    },
    {
        "id": "projective_kill",
        "act": "ACT IV · 07 / HARMONIC PENCIL TO ∞",
        "view": "view-split",
        "spoken": (
            "站在高观点下，盯着左图看，只需要三秒钟就能一眼穿破。"
            "从切点A把P、R、M、N四个点投影出去，得到一组交比仍为负1的调和线束。"
            "接着看过M平行于AP的绿色截线，因为它平行于AP，所以它与AP的交点就跑到了右方的无穷远点。"
            "交比在射影下保持不变，当第一点取在无穷远时，交比直接退化成KQ撇除以KM等于负1，"
            "K必然是MQ撇的中点，因此NQ直接过A，瞬间秒杀！"
        ),
        "segments": [
            ("从 A 点作中心投影，得调和线束 A(P, R; M, N) = (AP, AB; AM, AN) = −1。",
             "Project from A to form the harmonic pencil A(P, R; M, N) = −1 right on the diagram."),
            ("平行截线 ℓ ∥ AP 与射线 AP 交于无穷远点 ∞，依次交 AB、AN 于 K、Q'。",
             "Cut the pencil with ℓ ∥ AP: parallel lines meet at ∞, while ℓ hits AB, AN at K, Q'."),
            ("交比退化为 (∞, K; M, Q') = KQ'/KM = −1 ⇒ KM⃗ = −KQ'⃗，K 为中点秒杀！",
             "Cross-ratio collapses to (∞, K; M, Q') = KQ'/KM = −1 ⇒ K bisects MQ' instantly!"),
        ],
        "sfx_rel": [(0.05, "whoosh", 0.36), (0.38, "pop", 0.38), (0.72, "tick", 0.32), (0.88, "chime", 0.58)],
    },
    {
        "id": "affine_and_conics",
        "act": "ACT IV · 08 / AFFINE & CONIC UNITY",
        "view": "view-split",
        "spoken": (
            "不仅如此，通过一个仿射伸缩变换，把椭圆沿纵轴拉伸成圆，"
            "切线、平行、中点和三点共线全部保持不变。"
            "更震撼的是，由于极点极线是所有非退化圆锥曲线的共性，"
            "把椭圆换成抛物线或者双曲线，这一整套结论依然一字不差地成立！"
        ),
        "segments": [
            ("仿射伸缩 (x, y) ↦ (x, a/b · y) 将椭圆化为圆，切线、平行、中点与共线全不变。",
             "Affine stretch (x, y) ↦ (x, a/b · y) turns the ellipse into a circle, preserving every condition."),
            ("极点极线统御一切二次曲线：抛物线 y² = 4x 与双曲线 x²/a² − y²/b² = 1 同样成立！",
             "Pole-polar geometry unifies all conics: identical for parabolas and hyperbolas too!"),
        ],
        "sfx_rel": [(0.05, "whoosh", 0.40), (0.48, "shatter", 0.36), (0.82, "chime", 0.45)],
    },
    {
        "id": "synthesis_matrix",
        "act": "ACT V · 09 / METHOD MATRIX",
        "view": "view-synthesis",
        "spoken": (
            "我们来对比三种视角：纯设点硬算往往陷入泥潭；"
            "高中参数方程加韦达定理，逻辑严密、满分稳拿；"
            "而极点极线与调和线束，则让你一眼看穿题目背后的射影骨架。"
            "高考实战的黄金法则是：高观点看穿本质，低观点严密落笔。"
        ),
        "segments": [
            ("暴力坐标运算易卡壳；高中参数方程 + 韦达定理是稳拿满分的高考通法。",
             "Brute-force coordinates stall; parametric secant + Vieta is the rock-solid Gaokao proof."),
            ("极点极线与无穷远交比直击本质——高观点看穿本质，低观点严密落笔。",
             "Pole-polar + point at infinity reveals the core: see with high geometry, write with rigor."),
        ],
        "sfx_rel": [(0.05, "whoosh", 0.36), (0.45, "pop", 0.35), (0.84, "chime", 0.50)],
    },
    {
        "id": "practice_exercise",
        "act": "ACT V · 10 / GAOKAO DRILL",
        "view": "view-exercise",
        "spoken": (
            "现在来实战检验一道高考压轴变形题。"
            "已知椭圆 x方除以4 加 y方除以3 等于1，外点 P 为 (4, 0)。"
            "过 P 作切线 PA、PB 与割线 PMN，再连接 AN 交过 M 且平行于 PA 的直线于 Q。"
            "请证明：线段 MQ 的中点 K 恒在一条定直线上。"
            "建议暂停三秒思考提示：先求出 P 点的极线方程，再逆用今天的定理。"
            "揭晓答案：由极线方程得 AB 就是定直线 x 等于1；"
            "因为 NQ 过 A，所以 K 必为 MQ 中点，于是中点 K 恒在定直线 x 等于1 上。"
        ),
        "segments": [
            ("【真题变式】椭圆 x²/4 + y²/3 = 1，P(4,0)，AN 交过 M 平行 PA 的直线于 Q，证 MQ 中点 K 在定直线上。",
             "Drill: On x²/4 + y²/3 = 1 with P(4,0), let Q = AN ∩ ℓ(M∥PA). Prove midpoint K of MQ lies on a fixed line."),
            ("【思考提示 · 建议暂停】先写出 P(4,0) 的极线 AB，再联系调和线束或 2/tᵣ = 1/tₘ + 1/tₙ。",
             "Hint (Pause to derive): Write the polar AB of P(4,0), then apply today's harmonic identity."),
            ("【答案揭晓】极线 AB 为 x = 1；由 (∞, K; M, Q) = −1 知 K ∈ AB，即 K 恒在定直线 x = 1 上。",
             "Solution: Polar AB is x = 1; by (∞, K; M, Q) = −1, midpoint K always lies on the fixed line x = 1."),
        ],
        "sfx_rel": [(0.05, "whoosh", 0.36), (0.37, "tick", 0.38), (0.65, "chime", 0.58)],
    },
    {
        "id": "closing_circle",
        "act": "ACT V · 11 / FULL CIRCLE",
        "view": "view-closing",
        "spoken": (
            "回到最初那条不停旋转的割线：M、N、K、Q在屏幕上不断起舞，"
            "而背后撑住这一切不动点的，正是极点、极线与无穷远点交织成的几何对称。"
            "感谢观看，欢迎把你的椭圆新发现分享在评论区。"
        ),
        "segments": [
            ("旋转的割线背后，是极点、极线与无穷远交比织就的不变结构。",
             "Behind the dancing secant lies the invariant symmetry of pole, polar, and infinity."),
            ("高观点看穿本质，低观点严密落笔——我们下期几何探索再见。",
             "See the essence from above, prove every step below. Thanks for watching!"),
        ],
        "sfx_rel": [(0.06, "sub_drop", 0.40), (0.78, "chime", 0.52)],
    },
]


async def synth_one(text: str, mp3_path: Path) -> None:
    comm = edge_tts.Communicate(text, VOICE, rate=RATE, pitch=PITCH)
    await comm.save(str(mp3_path))


def get_wav_duration(wav_path: Path) -> float:
    with wave.open(str(wav_path), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def decode_with_eq(mp3_path: Path, wav_path: Path) -> None:
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(mp3_path),
        "-af", VOCAL_EQ,
        "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le",
        str(wav_path),
    ]
    subprocess.run(cmd, check=True)


def read_wav_f64(wav_path: Path) -> np.ndarray:
    with wave.open(str(wav_path), "rb") as wf:
        raw = wf.readframes(wf.getnframes())
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float64) / 32768.0
    return arr.reshape(-1, 2)


def write_wav_f64(wav_path: Path, data: np.ndarray) -> None:
    clipped = np.clip(data, -0.99, 0.99)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def synth_warm_bgm(duration: float, out_wav: Path) -> None:
    """Synthesize warm D-key ambient drone pad and lowpass-filter rapidly via FFmpeg."""
    raw_bgm = BUILD / "bgm_raw.wav"
    n = int(np.ceil(duration * SR))
    t = np.linspace(0.0, n / SR, n, endpoint=False)

    # D minor / D sus2 warm pad: D2 (73.42), A2 (110.0), D3 (146.83), E3 (164.81), A3 (220.0), F#3/F3 gentle shimmer
    freqs = [73.416, 110.00, 146.832, 164.814, 220.00, 293.665]
    gains = [0.28, 0.22, 0.20, 0.12, 0.14, 0.08]
    pad_l = np.zeros(n, dtype=np.float64)
    pad_r = np.zeros(n, dtype=np.float64)

    for idx, (f, g) in enumerate(zip(freqs, gains)):
        lfo = 0.72 + 0.28 * np.sin(2.0 * np.pi * (0.045 + 0.013 * idx) * t + idx * 1.1)
        detune = 0.18 if idx % 2 == 0 else -0.15
        pad_l += g * lfo * np.sin(2.0 * np.pi * (f + detune) * t)
        pad_r += g * lfo * np.sin(2.0 * np.pi * (f - detune) * t)

    # Slow breathing fade in/out
    fade_in = np.minimum(1.0, t / 2.2)
    fade_out = np.minimum(1.0, np.maximum(0.0, (duration - t) / 2.5))
    env = fade_in * fade_out
    stereo = np.stack([pad_l * env, pad_r * env], axis=1) * 0.45
    write_wav_f64(raw_bgm, stereo)

    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(raw_bgm),
        "-af", "lowpass=f=850,lowpass=f=850",
        "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le",
        str(out_wav),
    ], check=True)


async def main() -> None:
    clip_wavs = []
    clip_durs = []

    for i, beat in enumerate(RAW_BEATS):
        key_str = f"{VOICE}|{RATE}|{PITCH}|{beat['spoken']}"
        h = hashlib.sha1(key_str.encode("utf-8")).hexdigest()[:16]
        mp3_path = CACHE / f"{i+1:02d}_{beat['id']}_{h}.mp3"
        wav_path = CACHE / f"{i+1:02d}_{beat['id']}_{h}.wav"

        if not mp3_path.exists() or mp3_path.stat().st_size < 1024:
            print(f"[tts] synthesizing {beat['id']}...")
            await synth_one(beat["spoken"], mp3_path)
        else:
            print(f"[tts] cache hit {beat['id']}")

        if not wav_path.exists() or wav_path.stat().st_size < 1024:
            decode_with_eq(mp3_path, wav_path)

        dur = get_wav_duration(wav_path)
        clip_wavs.append(wav_path)
        clip_durs.append(dur)
        print(f"      -> {dur:.2f}s")

    intro_pad = 0.40
    inter_pad = 0.55
    cursor = intro_pad

    beats_out = []
    voice_chunks = [np.zeros((int(round(intro_pad * SR)), 2), dtype=np.float64)]

    for i, (beat, wav_path, dur) in enumerate(zip(RAW_BEATS, clip_wavs, clip_durs)):
        start = round(cursor, 3)
        end = round(cursor + dur + inter_pad, 3)
        span = end - start

        # Allocate subtitle windows proportional to zh character count
        weights = [max(1, len(zh)) for zh, _ in beat["segments"]]
        total_w = sum(weights)
        sub_cursor = start
        subtitles = []
        for idx_s, ((zh, en), w) in enumerate(zip(beat["segments"], weights)):
            if idx_s == len(beat["segments"]) - 1:
                s_end = end
            else:
                s_end = round(sub_cursor + span * (w / total_w), 3)
            subtitles.append({
                "start": round(sub_cursor, 3),
                "end": s_end,
                "zh": zh,
                "en": en,
            })
            sub_cursor = s_end

        sfx_list = []
        for rel_t, sfx_type, gain in beat["sfx_rel"]:
            sfx_list.append({
                "time": round(start + span * rel_t, 3),
                "type": sfx_type,
                "gain": gain,
            })

        beat_entry = {
            "id": beat["id"],
            "act": beat["act"],
            "view": beat["view"],
            "start": start,
            "end": end,
            "spoken": beat["spoken"],
            "subtitles": subtitles,
            "sfx": sfx_list,
        }
        if "bb_index" in beat:
            beat_entry["bb_index"] = beat["bb_index"]
        beats_out.append(beat_entry)

        arr = read_wav_f64(wav_path)
        voice_chunks.append(arr)
        pad_samples = int(round((end - start) * SR)) - len(arr)
        if pad_samples > 0:
            voice_chunks.append(np.zeros((pad_samples, 2), dtype=np.float64))
        cursor = end

    total_duration = round(cursor + 0.45, 3)
    tail_pad = int(round((total_duration - cursor) * SR))
    if tail_pad > 0:
        voice_chunks.append(np.zeros((tail_pad, 2), dtype=np.float64))

    voice_full = np.concatenate(voice_chunks, axis=0)
    voice_wav = BUILD / "voice.wav"
    write_wav_f64(voice_wav, voice_full)

    bgm_wav = BUILD / "bgm.wav"
    synth_warm_bgm(total_duration, bgm_wav)

    timeline = {
        "title": "椭圆切线与平行中点性质 · 极点极线高观点",
        "subtitle": "Ellipse Tangent-Secant Midpoint & Pole-Polar Perspective",
        "preset": "obsidian-editorial",
        "width": 1920,
        "height": 1080,
        "fps": 30,
        "duration": total_duration,
        "beats": beats_out,
    }

    beats_json = ROOT / "beats.json"
    beats_json.write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")

    beats_js = ROOT / "beats_data.js"
    beats_js.write_text(
        "// Auto-generated by scripts/generate_audio.py — DO NOT EDIT\n"
        f"window.__BEATS_DATA__ = {json.dumps(timeline, ensure_ascii=False, indent=2)};\n",
        encoding="utf-8",
    )

    print(f"Generated voice ({total_duration:.2f}s), bgm, beats.json, and beats_data.js.")


if __name__ == "__main__":
    asyncio.run(main())
