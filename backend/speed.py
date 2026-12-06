"""Seed demo accounts, assignments and historical ECG recordings.

Run:  cd /app/backend && python seed.py
Idempotent: existing accounts are kept; recordings are only seeded when a patient has none.

The waveform synthesis comes from lib/ecg_synth.py (mirrors frontend/src/lib/ecg-sim.ts).
"""

import asyncio
import random
from datetime import datetime, timedelta, timezone

from lib.db import db, ensure_indexes
from lib.ecg_synth import synthesize_session
from lib.recordings import upsert_recording
from lib.security import hash_password
from models.doctor import Assignment
from models.users import User

DOMAIN = "ecgcarehub.com"

DOCTOR = {
    "email": f"dr.mehta@{DOMAIN}",
    "password": "Doctor@123",
    "full_name": "Dr. Anil Mehta",
    "role": "doctor",
}
PATIENTS = [
    {
        "email": f"rahul@{DOMAIN}",
        "password": "Patient@123",
        "full_name": "Rahul Sharma",
        "role": "patient",
        "base_bpm": 72,
        "days": 14,
        "count": 12,
    },
    {
        "email": f"priya@{DOMAIN}",
        "password": "Patient@123",
        "full_name": "Priya Verma",
        "role": "patient",
        "base_bpm": 88,
        "days": 10,
        "count": 9,
    },
]


async def upsert_user(email: str, password: str, full_name: str, role: str) -> User:
    doc = await db.users.find_one({"email": email})
    if doc:
        return User(**{**doc, "created_at": doc["created_at"]})
    user = User(
        email=email,
        full_name=full_name,
        role=role,
        hashed_password=hash_password(password),
    )
    await db.users.insert_one(user.model_dump())
    print(f"  + user {email} ({role})")
    return user


async def seed() -> None:
    print("Seeding ECG Care Hub demo data…")
    doctor = await upsert_user(DOCTOR["email"], DOCTOR["password"], DOCTOR["full_name"], DOCTOR["role"])

    for spec in PATIENTS:
        patient = await upsert_user(spec["email"], spec["password"], spec["full_name"], spec["role"])

        if not await db.assignments.find_one({"doctor_id": doctor.id, "patient_id": patient.id}):
            await db.assignments.insert_one(Assignment(doctor_id=doctor.id, patient_id=patient.id).model_dump())
            print(f"  + assigned {patient.email} → {doctor.email}")

        if await db.recordings.count_documents({"patient_id": patient.id}) > 0:
            print(f"  = {patient.email} already has recordings — skipping")
            continue

        now = datetime.now(timezone.utc)
        for i in range(spec["count"]):
            days_ago = random.uniform(0.2, spec["days"])
            recorded_at = now - timedelta(days=days_ago)
            quality = random.choices(
                ("excellent", "good", "artifact_noise"), weights=(0.5, 0.35, 0.15)
            )[0]
            # Occasional tachycardic / bradycardic sessions so trends are interesting.
            base = spec["base_bpm"] + random.choice([-8, -4, 0, 0, 6, 12, 18])
            wave, avg, lo, hi = synthesize_session(base, quality)
            summary, _ = await upsert_recording(
                patient_id=patient.id,
                client_recording_id=f"seed-{patient.email}-{i}",
                duration_seconds=15.0,
                avg_bpm=avg,
                min_bpm=lo,
                max_bpm=hi,
                quality=quality,
                waveform=wave,
                source="simulated",
                recorded_at=recorded_at,
            )
        print(f"  + {spec['count']} recordings for {patient.email}")

    # 12-month history so the analytics "Last 12 Months" view has data (additive, idempotent).
    for spec in PATIENTS:
        pdoc = await db.users.find_one({"email": spec["email"]})
        old_cut = datetime.now(timezone.utc) - timedelta(days=30)
        if await db.recordings.count_documents({"patient_id": pdoc["id"], "recorded_at": {"$lt": old_cut}}) > 0:
            continue
        now = datetime.now(timezone.utc)
        added = 0
        for month in range(1, 12):
            for k in range(2):
                recorded_at = now - timedelta(days=month * 30 + random.uniform(0, 25))
                quality = random.choices(("excellent", "good", "artifact_noise"), weights=(0.55, 0.35, 0.10))[0]
                base = spec["base_bpm"] + random.choice([-6, -3, 0, 0, 3, 8])
                wave, avg, lo, hi = synthesize_session(base, quality)
                await upsert_recording(
                    patient_id=pdoc["id"],
                    client_recording_id=f"seed12m-{spec['email']}-{month}-{k}",
                    duration_seconds=15.0,
                    avg_bpm=avg,
                    min_bpm=lo,
                    max_bpm=hi,
                    quality=quality,
                    waveform=wave,
                    source="simulated",
                    recorded_at=recorded_at,
                )
                added += 1
        print(f"  + {added} older (12-month) recordings for {spec['email']}")

    await ensure_indexes()
    print("Done. Demo logins:")
    print(f"  doctor  {DOCTOR['email']}  / {DOCTOR['password']}")
    for spec in PATIENTS:
        print(f"  patient {spec['email']}  / {spec['password']}")


if __name__ == "__main__":
    asyncio.run(seed())
