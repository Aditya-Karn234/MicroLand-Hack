import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.models import Medication
from app.schemas import MedicationCreate, MedicationOut, MedicationUpdate, MedicationWriteResult
from app.security import caregiver_user_id, ensure_same_user
from app.services.dose_service import active_medications, get_med_or_404, get_user_or_404, medication_out
from app.services.safety_engine import get_engine

router = APIRouter(prefix="/medications", tags=["medications"])


def _fill_from_safety_db(med: Medication) -> None:
    engine = get_engine()
    med.time_slot = med.time_slot or timeutil.slot_for_time(med.scheduled_time)
    med.meal_instruction = med.meal_instruction or engine.default_meal_instruction(med.name)
    med.condition_tag = med.condition_tag or engine.default_condition_tag(med.name)
    med.precautions = med.precautions or engine.precautions_text(med.name)


def _result(db: Session, med: Medication) -> MedicationWriteResult:
    user = get_user_or_404(db, med.user_id)
    names = [m.name for m in active_medications(db, med.user_id)]
    if not med.is_active:
        names.append(med.name)
    return MedicationWriteResult(
        medication=medication_out(med),
        warnings=get_engine().evaluate(names, user.conditions or []),
    )


@router.get("", response_model=list[MedicationOut])
def list_medications(
    user_id: uuid.UUID,
    search: str | None = Query(default=None, description="Matches name, dosage or condition"),
    condition_tag: str | None = None,
    time_slot: Literal["morning", "afternoon", "evening", "bedtime"] | None = None,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
):
    get_user_or_404(db, user_id)
    q = select(Medication).where(Medication.user_id == user_id)
    if not include_inactive:
        q = q.where(Medication.is_active.is_(True))
    if search:
        like = f"%{search.strip()}%"
        q = q.where(or_(Medication.name.ilike(like), Medication.dosage.ilike(like), Medication.condition_tag.ilike(like)))
    if condition_tag:
        q = q.where(Medication.condition_tag.ilike(condition_tag))
    if time_slot:
        q = q.where(Medication.time_slot == time_slot)
    q = q.order_by(Medication.scheduled_time, Medication.name)
    return [medication_out(m) for m in db.scalars(q)]


@router.get("/refills", response_model=list[MedicationOut])
def refills(user_id: uuid.UUID, db: Session = Depends(get_db)):
    """Active medicines sorted by fewest days left (refill countdown)."""
    get_user_or_404(db, user_id)
    return sorted((medication_out(m) for m in active_medications(db, user_id)), key=lambda m: m.days_left)


@router.get("/{medication_id}", response_model=MedicationOut)
def get_medication(medication_id: uuid.UUID, db: Session = Depends(get_db)):
    return medication_out(get_med_or_404(db, medication_id))


@router.post("", response_model=MedicationWriteResult, status_code=status.HTTP_201_CREATED)
def create_medication(
    body: MedicationCreate, db: Session = Depends(get_db), token_user: uuid.UUID = Depends(caregiver_user_id)
):
    ensure_same_user(token_user, body.user_id)
    get_user_or_404(db, body.user_id)
    med = Medication(**body.model_dump())
    _fill_from_safety_db(med)
    db.add(med)
    db.commit()
    return _result(db, med)


@router.patch("/{medication_id}", response_model=MedicationWriteResult)
def update_medication(
    medication_id: uuid.UUID,
    body: MedicationUpdate,
    db: Session = Depends(get_db),
    token_user: uuid.UUID = Depends(caregiver_user_id),
):
    med = get_med_or_404(db, medication_id)
    ensure_same_user(token_user, med.user_id)
    data = body.model_dump(exclude_unset=True)
    for key, value in data.items():
        setattr(med, key, value)
    if "scheduled_time" in data and "time_slot" not in data:
        med.time_slot = timeutil.slot_for_time(med.scheduled_time)
    if "name" in data and "precautions" not in data:
        med.precautions = get_engine().precautions_text(med.name)
    _fill_from_safety_db(med)
    db.commit()
    return _result(db, med)


@router.delete("/{medication_id}", response_model=MedicationOut)
def delete_medication(
    medication_id: uuid.UUID, db: Session = Depends(get_db), token_user: uuid.UUID = Depends(caregiver_user_id)
):
    """Soft delete: keeps dose history for the adherence report."""
    med = get_med_or_404(db, medication_id)
    ensure_same_user(token_user, med.user_id)
    med.is_active = False
    db.commit()
    return medication_out(med)
