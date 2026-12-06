"""Backend coverage for Cardio Copilot chat (/api/chat/*).

Covers: streaming happy path, message persistence, cross-patient privacy
isolation, and doctor read-only access (assigned vs unauthorized role).
"""
import uuid

import httpx
import pytest

from tests.conftest import api_url

RAHUL = {"email": "rahul@ecgcarehub.com", "password": "Patient@123"}
PRIYA = {"email": "priya@ecgcarehub.com", "password": "Patient@123"}
DOCTOR = {"email": "dr.mehta@ecgcarehub.com", "password": "Doctor@123"}


def _login(creds: dict) -> httpx.Client:
    """Fresh client (own cookie jar) logged in as creds; returns the authenticated client."""
    c = httpx.Client(base_url=api_url(), timeout=30.0)
    r = c.post(api_url("/auth/login"), json=creds)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text[:200]}"
    return c


def _send_and_collect(session: httpx.Client, message: str) -> str:
    """POST /api/chat/stream, parse SSE frames, return concatenated assistant text."""
    full_text = ""
    saw_done = False
    with session.stream(
        "POST",
        api_url("/chat/stream"),
        json={"message": message, "language": "en"},
        timeout=90.0,
    ) as r:
        assert r.status_code == 200, f"stream status {r.status_code}"
        for line in r.iter_lines():
            if not line or not line.startswith("data:"):
                continue
            payload = line[len("data:"):].strip()
            if '"type": "delta"' in payload or '"type":"delta"' in payload:
                import json as _json
                try:
                    obj = _json.loads(payload)
                    full_text += obj.get("content", "")
                except Exception:
                    pass
            if '"type": "done"' in payload or '"type":"done"' in payload:
                saw_done = True
                break
            if '"type": "error"' in payload or '"type":"error"' in payload:
                pytest.fail(f"stream returned error frame: {payload[:300]}")
    assert saw_done, "never received a 'done' SSE frame"
    assert full_text.strip(), "assistant reply text was empty"
    return full_text


@pytest.fixture
def rahul_session():
    c = _login(RAHUL)
    yield c
    c.close()


@pytest.fixture
def priya_session():
    c = _login(PRIYA)
    yield c
    c.close()


@pytest.fixture
def doctor_session():
    c = _login(DOCTOR)
    yield c
    c.close()


def test_chat_stream_happy_path_and_persistence(rahul_session):
    marker = f"tscheck-{uuid.uuid4().hex[:8]}"
    question = f"[{marker}] In one short sentence, what is a normal resting heart rate range?"
    reply = _send_and_collect(rahul_session, question)
    assert len(reply) > 0

    msgs = rahul_session.get(api_url("/chat/messages"))
    assert msgs.status_code == 200, msgs.text[:300]
    rows = msgs.json()
    assert isinstance(rows, list)
    user_rows = [m for m in rows if m.get("role") == "user" and marker in m.get("content", "")]
    assert user_rows, f"sent question with marker {marker} not found in /chat/messages: {rows[-3:]}"
    assistant_rows = [m for m in rows if m.get("role") == "assistant"]
    assert assistant_rows, "no assistant message persisted"


def test_chat_privacy_cross_patient_isolation(rahul_session, priya_session):
    marker = f"tscheck-priv-{uuid.uuid4().hex[:8]}"
    question = f"[{marker}] Quick check: is sinus tachycardia dangerous?"
    _send_and_collect(rahul_session, question)

    # Priya must never see Rahul's marker in her own message list.
    priya_msgs = priya_session.get(api_url("/chat/messages"))
    assert priya_msgs.status_code == 200
    priya_content = " ".join(m.get("content", "") for m in priya_msgs.json())
    assert marker not in priya_content, "cross-patient leakage: priya saw rahul's chat marker"

    # Rahul must see his own marker.
    rahul_msgs = rahul_session.get(api_url("/chat/messages"))
    rahul_content = " ".join(m.get("content", "") for m in rahul_msgs.json())
    assert marker in rahul_content


def test_doctor_readonly_access_assigned_vs_role_rejection(rahul_session, doctor_session, priya_session):
    marker = f"tscheck-docview-{uuid.uuid4().hex[:8]}"
    question = f"[{marker}] Does walking daily help heart health?"
    _send_and_collect(rahul_session, question)

    me = rahul_session.get(api_url("/auth/me"))
    assert me.status_code == 200
    rahul_id = me.json()["id"]

    # Assigned doctor (dr.mehta) can read rahul's conversation read-only.
    doc_view = doctor_session.get(api_url(f"/chat/patients/{rahul_id}/messages"))
    assert doc_view.status_code == 200, doc_view.text[:300]
    doc_content = " ".join(m.get("content", "") for m in doc_view.json())
    assert marker in doc_content, "assigned doctor could not see patient's chat message"

    # A patient role (not a doctor) hitting the doctor-only endpoint must be rejected.
    patient_attempt = priya_session.get(api_url(f"/chat/patients/{rahul_id}/messages"))
    assert patient_attempt.status_code in (403, 404), (
        f"expected rejection for non-doctor role, got {patient_attempt.status_code}"
    )
