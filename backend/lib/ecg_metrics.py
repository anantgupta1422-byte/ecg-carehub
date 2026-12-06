"""Per-recording measurements computed from the stored waveform (125 Hz, mV).

Only what the signal actually supports: R-peak count, RR interval mean/variation,
rhythm regularity (beat-spacing consistency) and a noise-based quality score.
No PR/QRS/QT/ST estimates — a single-lead 15 s strip can't support them reliably.
"""

import statistics

STORE_HZ = 125
# noise index (median |Δsample|) → 0-100 score; calibrated on synthetic sessions:
# excellent ≈ 0.012-0.016, good ≈ 0.033-0.037, artifact_noise ≈ 0.13
NOISE_CLEAN = 0.012
NOISE_BAD = 0.16


def compute_metrics(wave: list[float], quality: str, hz: int = STORE_HZ) -> dict:
    out: dict = {
        "r_peaks": 0,
        "rr_mean_ms": None,
        "rr_sd_ms": None,
        "rhythm": "undetermined",
        "quality_score": None,
    }
    if len(wave) < hz * 3:
        return out

    diffs = [abs(b - a) for a, b in zip(wave, wave[1:])]
    noise = statistics.median(diffs)
    score = 100 - (noise - NOISE_CLEAN) / (NOISE_BAD - NOISE_CLEAN) * 100
    out["quality_score"] = round(max(0.0, min(100.0, score)), 1)

    refractory = int(0.25 * hz)
    peaks: list[int] = []
    for i in range(1, len(wave) - 1):
        if wave[i] > 0.6 and wave[i] >= wave[i - 1] and wave[i] >= wave[i + 1]:
            if not peaks or i - peaks[-1] > refractory:
                peaks.append(i)
            elif wave[i] > wave[peaks[-1]]:
                peaks[-1] = i  # keep the taller sample inside the refractory window
    out["r_peaks"] = len(peaks)
    if len(peaks) < 4:
        return out

    rr = [(b - a) / hz * 1000 for a, b in zip(peaks, peaks[1:])]
    mean = statistics.mean(rr)
    sd = statistics.pstdev(rr)
    out["rr_mean_ms"] = round(mean, 0)
    out["rr_sd_ms"] = round(sd, 0)
    if quality == "artifact_noise":
        out["rhythm"] = "undetermined"  # beat spacing unreliable on a noisy strip
    else:
        out["rhythm"] = "regular" if sd / mean < 0.12 else "irregular"
    return out
