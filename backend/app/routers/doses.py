import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app import timeutil
from app.config import get_settings
from app.database import get_db
from app.schemas import AdherenceSummary, DoseActionRequest, DoseActionResponse, SnoozeRequest, TodayDose, TodaySchedule
from app.services import dose_service as svc

router = APIRouter(prefix="/doses", tags=["doses"])


@router.get("/today", response_model=TodaySchedule)
def today(user_id: uuid.UUID, db: Session = Depends(get_db)):
    """Everything the senior's home screen needs (also cached on the phone for offline use)."""
    svc.get_user_or_404(db, user_id)
    now = timeutil.now_local()
    return TodaySchedule(user_id=user_id, date=now.date().isoformat(), generated_at=now, doses=svc.today_doses(db, user_id, now))


@router.post("/taken", response_model=DoseActionResponse)
def taken(body: DoseActionRequest, db: Session = Depends(get_db)):
    now = timeutil.now_local()
    med = svc.get_med_or_404(db, body.medication_id)
    slot = svc.resolve_slot(med, body.scheduled_for, now)
    dose = svc.mark_taken(db, med, slot, now, body.actioned_at, body.synced_from_offline)
    return DoseActionResponse(ok=True, message=f"Well done. {med.name} {med.dosage} is marked as taken.", dose=dose)


@router.post("/undo", response_model=DoseActionResponse)
def undo(body: DoseActionRequest, db: Session = Depends(get_db)):
    """Forgiving undo for 'Marked taken by mistake'."""
    now = timeutil.now_local()
    med = svc.get_med_or_404(db, body.medication_id)
    slot = svc.resolve_slot(med, body.scheduled_for, now)
    dose = svc.undo_taken(db, med, slot, now)
    return DoseActionResponse(ok=True, message=f"Okay. {med.name} is marked as not taken yet.", dose=dose)


@router.post("/snooze", response_model=DoseActionResponse)
def snooze(body: SnoozeRequest, db: Session = Depends(get_db)):
    now = timeutil.now_local()
    med = svc.get_med_or_404(db, body.medication_id)
    slot = svc.resolve_slot(med, body.scheduled_for, now)
    dose = svc.snooze(db, med, slot, now, body.synced_from_offline)
    minutes = get_settings().snooze_minutes
    return DoseActionResponse(
        ok=True, message=f"Okay, I will remind you again in {minutes} minutes for {med.name} {med.dosage}.", dose=dose
    )


@router.get("/missed", response_model=list[TodayDose])
def missed_today(user_id: uuid.UUID, db: Session = Depends(get_db)):
    """Feeds the Missed-Dose Alert Banner in the Caregiver view."""
    svc.get_user_or_404(db, user_id)
    return [d for d in svc.today_doses(db, user_id, timeutil.now_local()) if d.status == "missed"]


@router.get("/adherence", response_model=AdherenceSummary)
def adherence(user_id: uuid.UUID, days: int = Query(default=7, ge=1, le=60), db: Session = Depends(get_db)):
    svc.get_user_or_404(db, user_id)
    return svc.adherence(db, user_id, days, timeutil.now_local())
