"""AI Analytics dashboard — /api/analytics/patients/{patient_id}?range=4w|12m.

Fixed, transparent rules over measured values only (no AI calls, no credit use).
Access: the patient themself, or a doctor the patient is assigned to.
"""

import statistics
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.db import db
from lib.recordings import backfill_metrics
from lib.security import get_current_user, require_patient_access, user_from_doc
from models.analytics import (
    AnalyticsResponse,
    DeviceStatus,
    Insight,
    OverallStatus,
    ParameterRow,
    TrendPoint,
)
from models.ecg import RecordingSummary, ensure_utc, to_summary
from models.users import User, UserPublic

router = APIRouter(prefix="/analytics")

HR_LOW, HR_HIGH = 60.0, 100.0
DEVICE_LIVE_WINDOW = timedelta(minutes=10)
LIST_PROJECTION = {"waveform": 0}


def _hr_rule(bpm: float) -> tuple[str, str]:
    if bpm < HR_LOW:
        return "Low", "warn"
    if bpm > HR_HIGH:
        return "High", "warn"
    return "Normal", "good"


def _quality_rule(score: float | None, quality: str) -> tuple[str, str]:
    if score is None:
        return {"excellent": ("Excellent", "good"), "good": ("Good", "good")}.get(quality, ("Poor", "bad"))
    if score >= 90:
        return "Excellent", "good"
    if score >= 70:
        return "Good", "good"
    return "Poor", "bad"


def _rhythm_rule(rhythm: str | None) -> tuple[str, str, str]:
    """(value, chip, level)"""
    if rhythm == "regular":
        return "Regular", "Normal", "good"
    if rhythm == "irregular":
        return "Irregular", "Review", "warn"
    return "Undetermined", "Unclear", "info"


def _bucket_start(dt: datetime, rng: str) -> datetime:
    if rng == "12m":
        return dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return dt.replace(hour=0, minute=0, second=0, microsecond=0)


def _build_trend(recs: list[RecordingSummary], rng: str, now: datetime) -> list[TrendPoint]:
    # Fixed bucket grid so the x-axis always spans the whole period.
    starts: list[datetime] = []
    if rng == "12m":
        y, m = now.year, now.month
        for _ in range(12):
            starts.append(datetime(y, m, 1, tzinfo=timezone.utc))
            m -= 1
            if m == 0:
                y, m = y - 1, 12
        starts.reverse()
    else:
        today = _bucket_start(now, "4w")
        starts = [today - timedelta(days=i) for i in range(27, -1, -1)]

    groups: dict[datetime, list[RecordingSummary]] = {s: [] for s in starts}
    for r in recs:
        key = _bucket_start(ensure_utc(r.recorded_at), rng)
        if key in groups:
            groups[key].append(r)

    points: list[TrendPoint] = []
    for s in starts:
        items = groups[s]
        label = s.strftime("%b %Y") if rng == "12m" else s.strftime("%d %b").lstrip("0")
        if not items:
            points.append(TrendPoint(label=label, start=s))
            continue
        scores = [r.quality_score for r in items if r.quality_score is not None]
        points.append(
            TrendPoint(
                label=label,
                start=s,
                avg_bpm=round(statistics.mean(r.avg_bpm for r in items), 1),
                min_bpm=round(min(r.min_bpm for r in items), 1),
                max_bpm=round(max(r.max_bpm for r in items), 1),
                quality_score=round(statistics.mean(scores), 1) if scores else None,
                count=len(items),
            )
        )
    return points


def _parameters(latest: RecordingSummary) -> list[ParameterRow]:
    hr_chip, hr_level = _hr_rule(latest.avg_bpm)
    rhythm_value, rhythm_chip, rhythm_level = _rhythm_rule(latest.rhythm)
    q_chip, q_level = _quality_rule(latest.quality_score, latest.quality)
    rows = [
        ParameterRow(name="Heart rate (avg)", value=f"{latest.avg_bpm:.0f} BPM", status=hr_chip, level=hr_level),
        ParameterRow(
            name="Session range",
            value=f"{latest.min_bpm:.0f}–{latest.max_bpm:.0f} BPM",
            status="Normal" if 50 <= latest.min_bpm and latest.max_bpm <= 120 else "Review",
            level="good" if 50 <= latest.min_bpm and latest.max_bpm <= 120 else "warn",
        ),
        ParameterRow(name="Heart rhythm", value=rhythm_value, status=rhythm_chip, level=rhythm_level),
    ]
    if latest.rr_mean_ms is not None:
        ok = 600 <= latest.rr_mean_ms <= 1000
        rows.append(
            ParameterRow(
                name="RR interval (avg)",
                value=f"{latest.rr_mean_ms:.0f} ms",
                status="Normal" if ok else "Review",
                level="good" if ok else "warn",
            )
        )
    if latest.rr_sd_ms is not None:
        rows.append(
            ParameterRow(name="Beat-to-beat variation", value=f"±{latest.rr_sd_ms:.0f} ms", status="Measured", level="info")
        )
    score_txt = f"{latest.quality_score:.0f}%" if latest.quality_score is not None else latest.quality
    rows.append(ParameterRow(name="Signal quality", value=score_txt, status=q_chip, level=q_level))
    rows.append(
        ParameterRow(
            name="Data source",
            value="Hardware" if latest.source == "device" else "Simulated",
            status="ESP32" if latest.source == "device" else "Demo",
            level="good" if latest.source == "device" else "info",
        )
    )
    return rows


def _period_word(rng: str) -> str:
    return "the last 12 months" if rng == "12m" else "the last 4 weeks"


def _insights(period: list[RecordingSummary], rng: str) -> list[Insight]:
    out: list[Insight] = []
    if not period:
        return [Insight(text=f"No recordings in {_period_word(rng)} — record an ECG to see insights.", level="info")]
    reliable = [r for r in period if r.quality != "artifact_noise"]
    base = reliable or period
    avgs = [r.avg_bpm for r in base]
    mean = statistics.mean(avgs)
    spread = statistics.pstdev(avgs) if len(avgs) > 1 else 0.0
    if len(avgs) >= 3 and spread < 6:
        out.append(Insight(text=f"Your heart rate has stayed stable over {_period_word(rng)}, averaging {mean:.0f} BPM.", level="good"))
    elif len(avgs) >= 3:
        out.append(
            Insight(text=f"Your average heart rate varied between {min(avgs):.0f} and {max(avgs):.0f} BPM over {_period_word(rng)}.", level="info")
        )
    else:
        out.append(Insight(text=f"Average heart rate {mean:.0f} BPM — record a few more sessions to see a trend.", level="info"))

    outside = [r for r in base if not HR_LOW <= r.avg_bpm <= HR_HIGH]
    if outside:
        out.append(
            Insight(
                text=f"{len(outside)} of {len(base)} recordings had an average outside 60–100 BPM — mention this to your doctor.",
                level="warn",
            )
        )
    else:
        out.append(Insight(text="Every reliable recording averaged within the normal 60–100 BPM range.", level="good"))

    irregular = [r for r in reliable if r.rhythm == "irregular"]
    checked = [r for r in reliable if r.rhythm in ("regular", "irregular")]
    if irregular:
        out.append(
            Insight(text=f"{len(irregular)} recording(s) showed uneven beat spacing — worth a clinician review.", level="warn")
        )
    elif checked:
        out.append(Insight(text=f"No irregular beat spacing found in {len(checked)} clean recordings.", level="good"))

    noisy = len(period) - len(reliable)
    good_pct = len(reliable) / len(period) * 100
    if noisy:
        out.append(
            Insight(
                text=f"{good_pct:.0f}% of recordings had a clean signal; {noisy} {'was' if noisy == 1 else 'were'} noisy — sit still and check electrode contact.",
                level="warn" if good_pct < 70 else "info",
            )
        )
    else:
        out.append(Insight(text="Signal quality was clean on every recording in this period.", level="good"))

    if all(r.source == "simulated" for r in period):
        out.append(Insight(text="All data in this period is SIMULATED — connect your ESP32 for real readings.", level="info"))
    return out


def _overall(latest: RecordingSummary | None, period: list[RecordingSummary]) -> OverallStatus:
    if latest is None:
        return OverallStatus(status="no_data", title="No ECG data yet", text="Record your first ECG session to see your status.")
    reliable = [r for r in period if r.quality != "artifact_noise"]
    concerns = []
    if not HR_LOW <= latest.avg_bpm <= HR_HIGH:
        concerns.append("latest heart rate")
    if latest.rhythm == "irregular":
        concerns.append("rhythm")
    if latest.quality == "artifact_noise":
        concerns.append("signal quality")
    if any(not HR_LOW <= r.avg_bpm <= HR_HIGH for r in reliable):
        concerns.append("past readings")
    if concerns:
        return OverallStatus(
            status="attention",
            title="Some readings need attention",
            text="Check: " + ", ".join(dict.fromkeys(concerns)) + ". Share with your doctor if it continues.",
        )
    return OverallStatus(
        status="normal",
        title="All parameters are normal",
        text="Your measured ECG readings are within normal range (screening only, not a diagnosis).",
    )


@router.get("/patients/{patient_id}", response_model=AnalyticsResponse)
async def patient_analytics(
    patient_id: str,
    range: str = Query(default="4w", pattern="^(4w|12m)$"),
    user: User = Depends(get_current_user),
) -> AnalyticsResponse:
    await require_patient_access(patient_id, user)
    pdoc = await db.users.find_one({"id": patient_id})
    if not pdoc:
        raise HTTPException(status_code=404, detail="Patient not found")
    patient = user_from_doc(pdoc)
    await backfill_metrics(patient_id)

    now = datetime.now(timezone.utc)
    since = now - (timedelta(days=365) if range == "12m" else timedelta(days=28))
    docs = (
        await db.recordings.find({"patient_id": patient_id, "recorded_at": {"$gte": since}}, LIST_PROJECTION)
        .sort("recorded_at", -1)
        .to_list(2000)
    )
    period = [to_summary(d) for d in docs]
    latest_doc = await db.recordings.find_one({"patient_id": patient_id}, LIST_PROJECTION, sort=[("recorded_at", -1)])
    latest = to_summary(latest_doc) if latest_doc else None
    total = await db.recordings.count_documents({"patient_id": patient_id})

    dev = await db.recordings.find_one(
        {"patient_id": patient_id, "source": "device"}, {"recorded_at": 1}, sort=[("recorded_at", -1)]
    )
    last_seen = ensure_utc(dev["recorded_at"]) if dev else None
    connected = bool(last_seen and now - last_seen <= DEVICE_LIVE_WINDOW)
    device = DeviceStatus(
        connected=connected,
        label="ESP32 · Live" if connected else ("ESP32 · Offline" if last_seen else "Simulator mode"),
        last_seen=last_seen,
    )

    recent_docs = await db.recordings.find({"patient_id": patient_id}, LIST_PROJECTION).sort("recorded_at", -1).to_list(5)
    return AnalyticsResponse(
        patient=UserPublic(**patient.model_dump(exclude={"hashed_password"})),
        range=range,
        total_records=total,
        period_records=len(period),
        latest=latest,
        device=device,
        trend=_build_trend(period, range, now),
        parameters=_parameters(latest) if latest else [],
        insights=_insights(period, range),
        overall=_overall(latest, period),
        recent=[to_summary(d) for d in recent_docs],
    )
