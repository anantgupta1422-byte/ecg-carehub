"""Backend coverage for the firmware <-> server device-ingest contract (/api/device/ingest).

Verifies: a packet built exactly like the ESP32 firmware's JSON (device_id, patient_id,
msg_id, duration_seconds, avg_bpm, min_bpm, max_bpm, quality, waveform) with the
X-Device-Key header from backend/.env is accepted (201, source=device), and that
re-sending the same msg_id is idempotent (no duplicate recording created).
"""
import os
import uuid

import httpx
import pytest

from tests.conftest import api_url

RAHUL = {"email": "rahul@ecgcarehub.com", "password": "Patient@123"}


def _device_key() -> str:
    key = os.environ.get("ECG_DEVICE_KEY", "")
    if not key:
        # tests run in the same env as uvicorn (supervisor loads backend/.env); try loading it directly
        from dotenv import dotenv_values

        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        vals = dotenv_values(os.path.join(here, ".env"))
        key = vals.get("ECG_DEVICE_KEY", "")
    return key


@pytest.fixture
def rahul_id() -> str:
    c = httpx.Client(base_url=api_url(), timeout=30.0)
    r = c.post(api_url("/auth/login"), json=RAHUL)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text[:200]}"
    me = c.get(api_url("/auth/me"))
    assert me.status_code == 200
    pid = me.json()["id"]
    c.close()
    return pid


def _firmware_packet(patient_id: str, msg_id: str) -> dict:
    """Shape matches esp32_ecg_monitor.ino's JsonDocument exactly: device_id, patient_id,
    msg_id, duration_seconds, avg_bpm, min_bpm, max_bpm, quality, waveform (1875 samples
    @ 125 Hz for a 15s session, as the firmware downsamples 250Hz -> 125Hz)."""
    return {
        "device_id": "esp32-tscheck-01",
        "patient_id": patient_id,
        "msg_id": msg_id,
        "duration_seconds": 15,
        "avg_bpm": 72.3,
        "min_bpm": 65.0,
        "max_bpm": 81.0,
        "quality": "good",
        "waveform": [round(0.05 * ((i % 125) - 62), 4) for i in range(1875)],
    }


def test_device_ingest_matches_firmware_contract_and_is_idempotent(rahul_id):
    key = _device_key()
    assert key, "ECG_DEVICE_KEY not found in backend/.env — cannot build X-Device-Key header"

    msg_id = f"tscheck-dev-{uuid.uuid4().hex[:10]}"
    packet = _firmware_packet(rahul_id, msg_id)

    with httpx.Client(base_url=api_url(), timeout=30.0) as c:
        r1 = c.post(
            api_url("/device/ingest"),
            json=packet,
            headers={"X-Device-Key": key},
        )
        assert r1.status_code == 201, f"ingest failed: {r1.status_code} {r1.text[:300]}"
        body1 = r1.json()
        assert body1.get("source") == "device", f"expected source=device, got {body1}"
        recording_id_1 = body1.get("id")
        assert recording_id_1, f"no recording id returned: {body1}"

        # Re-send the exact same msg_id (as a firmware retry would) -> same recording id, no duplicate.
        r2 = c.post(
            api_url("/device/ingest"),
            json=packet,
            headers={"X-Device-Key": key},
        )
        assert r2.status_code == 201, f"retry ingest failed: {r2.status_code} {r2.text[:300]}"
        body2 = r2.json()
        recording_id_2 = body2.get("id")
        assert recording_id_2 == recording_id_1, (
            f"idempotency broken: retry with same msg_id created a new recording "
            f"({recording_id_1} != {recording_id_2})"
        )

        # Wrong / missing device key must be rejected.
        r3 = c.post(
            api_url("/device/ingest"),
            json=_firmware_packet(rahul_id, f"tscheck-dev-bad-{uuid.uuid4().hex[:8]}"),
            headers={"X-Device-Key": "wrong-key-value"},
        )
        assert r3.status_code == 401, f"expected 401 for bad device key, got {r3.status_code}"
