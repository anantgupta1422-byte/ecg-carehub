"""Shared synthetic ECG waveform generator (Lead-II PQRST gaussians).

Mirrors frontend/src/lib/ecg-sim.ts — used by seed.py (history) and the device
test-packet endpoint (hardware-pipeline demo). Stored rate is 125 Hz.
"""

import math
import random

NOISE_SIGMA = {"excellent": 0.008, "good": 0.03, "artifact_noise": 0.12}
SIM_HZ = 125


def gauss(t: float, mu: float, sigma: float, amp: float) -> float:
    return amp * math.exp(-((t - mu) ** 2) / (2 * sigma * sigma))


def beat_wave(t_ms: float) -> float:
    """Lead-II style PQRST at t_ms relative to the R peak (mV)."""
    return (
        gauss(t_ms, -160, 25, 0.15)  # P
        + gauss(t_ms, -30, 8, -0.12)  # Q
        + gauss(t_ms, 0, 12, 1.2)  # R
        + gauss(t_ms, 35, 10, -0.25)  # S
        + gauss(t_ms, 200, 40, 0.30)  # T
    )


def synthesize_session(base_bpm: float, quality: str, duration_s: float = 15.0):
    """Return (waveform, avg_bpm, min_bpm, max_bpm) for one synthetic session."""
    sigma = NOISE_SIGMA[quality]
    # Beat times with sinus drift + random walk (sinus rhythm with HRV).
    beats: list[float] = []
    t = 0.0
    walk = 0.0
    while t < duration_s * 1000:
        beats.append(t)
        drift = 5.0 * math.sin((t / 1000) * (2 * math.pi) / 45)
        walk = max(-6.0, min(6.0, walk + random.uniform(-1.2, 1.2)))
        hr = max(45.0, min(130.0, base_bpm + drift + walk))
        t += 60000.0 / hr

    rr_bpms = [60000.0 / rr for rr in (b - a for a, b in zip(beats, beats[1:]))]
    avg = sum(rr_bpms) / len(rr_bpms) if rr_bpms else base_bpm

    step_ms = 1000.0 / SIM_HZ
    n = int(duration_s * SIM_HZ)
    wave: list[float] = []
    beat_idx = 0
    for i in range(n):
        t_ms = i * step_ms
        while beat_idx + 1 < len(beats) and beats[beat_idx + 1] <= t_ms:
            beat_idx += 1
        phase = t_ms - beats[beat_idx]
        wander = 0.05 * math.sin(t_ms / 1000 * 2 * math.pi * 0.25) + 0.02 * math.sin(
            t_ms / 1000 * 2 * math.pi * 0.1
        )
        noise = random.gauss(0, sigma)
        wave.append(beat_wave(phase) + wander + noise)
    return wave, round(avg, 1), round(min(rr_bpms), 1), round(max(rr_bpms), 1)
