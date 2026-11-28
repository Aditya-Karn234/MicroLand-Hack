"""Hackathon demo utilities (CLAUDE.md §5.6). Disabled when DEMO_MODE=false."""

import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import timeutil
from app.config import get_settings
from app.database import get_db
from app.models import DoseLog, Medication, User
from app.schemas import TodayDose, UserOut
from app.security import friendly_error, hash_pin
from app.services import dose_service as svc
from app.services.safety_engine import get_engine

router = APIRouter(prefix="/demo", tags=["demo"])

DEMO_PIN = "1234"

DEMO_MEDS = [
    dict(name="Amlodipine", dosage="5mg", scheduled_time="07:30", meal_instruction="Before food",
         pill_color="small white", pill_shape="round", remaining_pills=26),
    dict(name="Metformin", dosage="500mg", scheduled_time="08:00", meal_instruction="Take with breakfast",
         pill_color="white", pill_shape="oval", remaining_pills=4),
    dict(name="Metformin", dosage="500mg", scheduled_time="20:00", meal_instruction="Take with dinner",
         pill_color="white", pill_shape="oval", remaining_pills=4),
    dict(name="Atorvastatin", dosage="10mg", scheduled_time="21:30", meal_instruction="Take at bedtime",
         pill_color="yellow", pill_shape="round", remaining_pills=18),
]


class SeedResponse(BaseModel):
    user: UserOut
    caregiver_pin: str
    medication_count: int
    message: str


class SimulateMissedRequest(BaseModel):
    user_id: uuid.UUID


def _require_demo() -> None:
    if not get_settings().demo_mode:
        raise friendly_error(status.HTTP_404_NOT_FOUND, "demo_disabled", "Demo controls are turned off.")


class SeedRequest(BaseModel):
    # The demo profile this device is replacing. Only that one is removed, so several phones and laptops
    # can run the demo at the same time without wiping each other's profile.
    replace_user_id: uuid.UUID | None = None


@router.post("/seed", response_model=SeedResponse, dependencies=[Depends(_require_demo)])
def seed(body: SeedRequest | None = None, db: Session = Depends(get_db)):
    """Fresh 'Dadaji / Ramesh Sharma' profile with BP + diabetes meds and 5 days of history."""
    if body and body.replace_user_id:
        old = db.get(User, body.replace_user_id)
        if old is not None and old.name == "Ramesh Sharma" and old.preferred_name == "Dadaji":  # never a real profile
            db.delete(old)
            db.flush()

    now = timeutil.now_local()
    engine = get_engine()
    user = User(
        name="Ramesh Sharma",
        preferred_name="Dadaji",
        age=72,
        gender="male",
        caregiver_pin_hash=hash_pin(DEMO_PIN),
        caregiver_name=get_settings().demo_caregiver_name,
        emergency_phone=get_settings().demo_caregiver_phone,
        doctor_phone=get_settings().demo_doctor_phone,
        conditions=["BP", "Diabetes"],
        created_at=now - timedelta(days=6),
    )
    db.add(user)
    db.flush()

    meds: list[Medication] = []
    for spec in DEMO_MEDS:
        med = Medication(
            user_id=user.id,
            time_slot=timeutil.slot_for_time(spec["scheduled_time"]),
            condition_tag=engine.default_condition_tag(spec["name"]),
            precautions=engine.precautions_text(spec["name"]),
            created_at=now - timedelta(days=6),
            **spec,
        )
        db.add(med)
        meds.append(med)
    db.flush()

    # 5 past days: mostly taken, one missed evening dose and one late morning dose.
    for back in range(5, 0, -1):
        day = now.date() - timedelta(days=back)
        for med in meds:
            slot = timeutil.slot_datetime(day, med.scheduled_time)
            if back == 2 and med.scheduled_time == "20:00":
                db.add(DoseLog(medication_id=med.id, scheduled_for=slot, status="missed", actioned_at=slot + timedelta(hours=1)))
                continue
            late = timedelta(minutes=40 if (back == 4 and med.scheduled_time == "08:00") else 5)
            db.add(DoseLog(medication_id=med.id, scheduled_for=slot, status="taken", actioned_at=slot + late))

    # Today: like the design mockup, the 7:30 BP pill is already taken if it's past 7:30.
    amlo_slot = timeutil.slot_datetime(now.date(), "07:30")
    if now >= amlo_slot:
        db.add(DoseLog(medication_id=meds[0].id, scheduled_for=amlo_slot, status="taken", actioned_at=amlo_slot))
        meds[0].remaining_pills -= 1

    db.commit()
    return SeedResponse(
        user=UserOut.model_validate(user),
        caregiver_pin=DEMO_PIN,
        medication_count=len(meds),
        message="Demo profile for Dadaji is ready. Caregiver PIN is 1234.",
    )


@router.post("/simulate-missed-dose", response_model=TodayDose, dependencies=[Depends(_require_demo)])
def simulate_missed_dose(body: SimulateMissedRequest, db: Session = Depends(get_db)):
    """Marks the earliest not-yet-taken dose today as missed (activates the caregiver alert banner)."""
    svc.get_user_or_404(db, body.user_id)
    now = timeutil.now_local()
    pending = [d for d in svc.today_doses(db, body.user_id, now) if d.status in ("due_now", "snoozed", "upcoming")]
    if not pending:
        raise friendly_error(status.HTTP_409_CONFLICT, "nothing_pending", "All of today's doses are already taken or missed.")
    target = pending[0]
    med = svc.get_med_or_404(db, target.medication_id)
    return svc.mark_missed(db, med, target.scheduled_for, now)
