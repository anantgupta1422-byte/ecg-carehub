"""Doctor console routes — /api/doctor/*: assigned patients, assignment management."""

from fastapi import APIRouter, Depends, HTTPException

from lib.db import db
from lib.security import require_doctor, user_from_doc
from models.doctor import Assignment, AssignmentCreate, DoctorPatientDetail, PatientSummary
from models.ecg import to_summary
from models.users import User, UserPublic

router = APIRouter(prefix="/doctor")


def _public(user: User) -> UserPublic:
    from routers.auth import to_public

    return to_public(user)


async def _patient_summaries(doctor: User) -> list[PatientSummary]:
    links = await db.assignments.find({"doctor_id": doctor.id}).sort("created_at", -1).to_list(500)
    out: list[PatientSummary] = []
    for link in links:
        pdoc = await db.users.find_one({"id": link["patient_id"]})
        if not pdoc:
            continue
        patient = user_from_doc(pdoc)
        count = await db.recordings.count_documents({"patient_id": patient.id})
        latest = await db.recordings.find_one(
            {"patient_id": patient.id}, sort=[("recorded_at", -1)]
        )
        out.append(
            PatientSummary(
                patient=_public(patient),
                assignment_id=link["id"],
                recording_count=count,
                latest_recording=to_summary(latest) if latest else None,
            )
        )
    return out


@router.get("/patients", response_model=list[PatientSummary])
async def list_patients(doctor: User = Depends(require_doctor)) -> list[PatientSummary]:
    return await _patient_summaries(doctor)


@router.post("/assignments", response_model=list[PatientSummary], status_code=201)
async def create_assignment(
    payload: AssignmentCreate, doctor: User = Depends(require_doctor)
) -> list[PatientSummary]:
    pdoc = await db.users.find_one({"email": payload.patient_email.lower()})
    if not pdoc or pdoc.get("role") != "patient":
        raise HTTPException(status_code=404, detail="No patient account found with that email")
    if await db.assignments.find_one({"doctor_id": doctor.id, "patient_id": pdoc["id"]}):
        raise HTTPException(status_code=409, detail="This patient is already assigned to you")
    assignment = Assignment(doctor_id=doctor.id, patient_id=pdoc["id"], note=payload.note)
    await db.assignments.insert_one(assignment.model_dump())
    return await _patient_summaries(doctor)


@router.delete("/assignments/{assignment_id}")
async def delete_assignment(assignment_id: str, doctor: User = Depends(require_doctor)) -> dict:
    result = await db.assignments.delete_one({"id": assignment_id, "doctor_id": doctor.id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Assignment not found")
    return {"ok": True}


@router.get("/patients/{patient_id}", response_model=DoctorPatientDetail)
async def patient_detail(patient_id: str, doctor: User = Depends(require_doctor)) -> DoctorPatientDetail:
    link = await db.assignments.find_one({"doctor_id": doctor.id, "patient_id": patient_id})
    if not link:
        raise HTTPException(status_code=403, detail="Patient not assigned to you")
    pdoc = await db.users.find_one({"id": patient_id})
    if not pdoc:
        raise HTTPException(status_code=404, detail="Patient not found")
    docs = (
        await db.recordings.find({"patient_id": patient_id})
        .sort("recorded_at", -1)
        .to_list(500)
    )
    return DoctorPatientDetail(
        patient=_public(user_from_doc(pdoc)),
        assignment_id=link["id"],
        recordings=[to_summary(d) for d in docs],
    )
