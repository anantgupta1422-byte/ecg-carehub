"""AI Analytics dashboard response models (rule-based, computed server-side)."""

from datetime import datetime

from pydantic import BaseModel

from models.ecg import RecordingSummary
from models.users import UserPublic


class TrendPoint(BaseModel):
    label: str  # "5 Dec" (4w) or "Dec 2026" (12m)
    start: datetime
    avg_bpm: float | None = None
    min_bpm: float | None = None
    max_bpm: float | None = None
    quality_score: float | None = None
    count: int = 0


class ParameterRow(BaseModel):
    name: str
    value: str
    status: str  # display chip text, e.g. "Normal", "High", "Review"
    level: str  # "good" | "warn" | "bad" | "info"


class Insight(BaseModel):
    text: str
    level: str  # "good" | "warn" | "info"


class OverallStatus(BaseModel):
    status: str  # "normal" | "attention" | "no_data"
    title: str
    text: str


class DeviceStatus(BaseModel):
    connected: bool
    label: str
    last_seen: datetime | None = None


class AnalyticsResponse(BaseModel):
    patient: UserPublic
    range: str  # "4w" | "12m"
    total_records: int
    period_records: int
    latest: RecordingSummary | None = None
    device: DeviceStatus
    trend: list[TrendPoint]
    parameters: list[ParameterRow]
    insights: list[Insight]
    overall: OverallStatus
    recent: list[RecordingSummary]
