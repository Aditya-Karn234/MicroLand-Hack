"""Dose state machine for one medication slot on one day.

Status (derived from dose_logs + clock):
  taken     a 'taken' log exists (always wins)
  missed    a 'missed' log exists, or the dose is still untaken `missed_after_minutes` after its time
  snoozed   latest snooze has not expired yet
  due_now   time has come, not taken
  upcoming  later today
"""

import uuid
from datetime import date, datetime, timedelta

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import timeutil
from app.config import get_settings
from app.models import DoseLog, Medication, User
from app.schemas import AdherenceDay, AdherenceSummary, MedicationOut, TodayDose
from app.security import friendly_error
from app.services.safety_engine import get_engine


# ------------------------------------------------------------------ helpers
def pill_phrase(med: Medication) -> str:
    look = " ".join(p for p in (med.pill_color, med.pill_shape) if p)
    noun = "pill" if med.pills_per_dose == 1 else "pills"
    return f"{med.pills_per_dose} {look} {noun}".replace("  ", " ")


def days_left(med: Medication) -> int:
    return med.remaining_pills // max(med.pills_per_dose, 1)


def medication_out(med: Medication) -> MedicationOut:
    left = days_left(med)
    return MedicationOut.model_validate(
        {
            **{c: getattr(med, c) for c in MedicationOut.model_fields if hasattr(med, c)},
            "days_left": left,
            "needs_refill": left <= med.refill_threshold_days,
            "in_safety_database": get_engine().resolve(med.name) is not None,
        }
    )


def get_user_or_404(db: Session, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if not user:
        raise friendly_error(status.HTTP_404_NOT_FOUND, "user_not_found", "We could not find this profile.")
    return user


def get_med_or_404(db: Session, medication_id: uuid.UUID) -> Medication:
    med = db.get(Medication, medication_id)
    if not med:
        raise friendly_error(status.HTTP_404_NOT_FOUND, "medication_not_found", "We could not find this medicine.")
    return med


def active_medications(db: Session, user_id: uuid.UUID) -> list[Medication]:
    return list(
        db.scalars(
            select(Medication)
            .where(Medication.user_id == user_id, Medication.is_active.is_(True))
            .order_by(Medication.scheduled_time, Medication.name)
        )
    )


def resolve_slot(med: Medication, scheduled_for: datetime | None, now: datetime) -> datetime:
    """Default to today's slot; reject times that are not this medicine's slot."""
    if scheduled_for is None:
        return timeutil.slot_datetime(now.date(), med.scheduled_time)
    scheduled_for = scheduled_for.replace(tzinfo=None, second=0, microsecond=0)
    if scheduled_for.strftime("%H:%M") != med.scheduled_time:
        raise friendly_error(
            422,
            "wrong_slot",
            f"{med.name} is scheduled at {med.scheduled_time}, not {scheduled_for.strftime('%H:%M')}.",
        )
    return scheduled_for


def _logs(db: Session, med_id: uuid.UUID, scheduled_for: datetime) -> list[DoseLog]:
    return list(
        db.scalars(
            select(DoseLog)
            .where(DoseLog.medication_id == med_id, DoseLog.scheduled_for == scheduled_for)
            .order_by(DoseLog.actioned_at)
        )
    )


# ------------------------------------------------------------------ status
def dose_state(db: Session, med: Medication, scheduled_for: datetime, now: datetime) -> TodayDose:
    settings = get_settings()
    logs = _logs(db, med.id, scheduled_for)
    taken = [log for log in logs if log.status == "taken"]
    snoozes = [log for log in logs if log.status == "snoozed"]
    missed_logged = any(log.status == "missed" for log in logs)
    snoozed_until = (snoozes[-1].actioned_at + timedelta(minutes=settings.snooze_minutes)) if snoozes else None

    if taken:
        state = "taken"
    elif missed_logged:
        state = "missed"
    elif snoozed_until and snoozed_until > now:
        state = "snoozed"
    elif now >= scheduled_for + timedelta(minutes=settings.missed_after_minutes):
        state = "missed"
    elif now >= scheduled_for:
        state = "due_now"
    else:
        state = "upcoming"

    when = timeutil.friendly_time(scheduled_for)
    text = f"{med.name} {med.dosage} at {when}. {pill_phrase(med)}."
    if med.meal_instruction:
        text += f" {med.meal_instruction}."
    if state == "taken":
        text = f"You took {med.name} {med.dosage} at {timeutil.friendly_time(taken[0].actioned_at)}. Do not take another one now."

    return TodayDose(
        medication_id=med.id,
        name=med.name,
        dosage=med.dosage,
        condition_tag=med.condition_tag,
        time_slot=med.time_slot,
        scheduled_for=scheduled_for,
        meal_instruction=med.meal_instruction,
        pill_color=med.pill_color,
        pill_shape=med.pill_shape,
        pills_per_dose=med.pills_per_dose,
        status=state,
        taken_at=taken[0].actioned_at if taken else None,
        snoozed_until=snoozed_until if state == "snoozed" else None,
        snooze_count=len(snoozes),
        can_snooze=state == "due_now" and len(snoozes) < settings.max_snoozes,
        read_aloud_text=text,
    )


def today_doses(db: Session, user_id: uuid.UUID, now: datetime) -> list[TodayDose]:
    return [
        dose_state(db, med, timeutil.slot_datetime(now.date(), med.scheduled_time), now)
        for med in active_medications(db, user_id)
    ]


# ------------------------------------------------------------------ actions
def mark_taken(
    db: Session, med: Medication, scheduled_for: datetime, now: datetime, actioned_at: datetime | None, offline: bool
) -> TodayDose:
    current = dose_state(db, med, scheduled_for, now)
    if current.status == "taken":
        # Double-dosing protection: never log the same dose twice.
        raise friendly_error(
            status.HTTP_409_CONFLICT,
            "already_taken",
            f"You already took {med.name} {med.dosage} at {timeutil.friendly_time(current.taken_at)}. "
            "Do not take another one now.",
        )
    db.add(
        DoseLog(
            medication_id=med.id,
            scheduled_for=scheduled_for,
            status="taken",
            actioned_at=(actioned_at.replace(tzinfo=None) if actioned_at else now),
            synced_from_offline=offline,
        )
    )
    med.remaining_pills = max(0, med.remaining_pills - med.pills_per_dose)
    db.commit()
    return dose_state(db, med, scheduled_for, now)


def undo_taken(db: Session, med: Medication, scheduled_for: datetime, now: datetime) -> TodayDose:
    taken = [log for log in _logs(db, med.id, scheduled_for) if log.status == "taken"]
    if not taken:
        raise friendly_error(status.HTTP_409_CONFLICT, "not_taken", f"{med.name} is not marked as taken, so there is nothing to undo.")
    for log in taken:
        db.delete(log)
    med.remaining_pills += med.pills_per_dose
    db.commit()
    return dose_state(db, med, scheduled_for, now)


def snooze(db: Session, med: Medication, scheduled_for: datetime, now: datetime, offline: bool) -> TodayDose:
    settings = get_settings()
    current = dose_state(db, med, scheduled_for, now)
    if current.status == "taken":
        raise friendly_error(status.HTTP_409_CONFLICT, "already_taken", f"{med.name} is already taken. No reminder needed.")
    if current.status == "upcoming":
        raise friendly_error(
            status.HTTP_409_CONFLICT,
            "not_due_yet",
            f"{med.name} is not due yet. I will remind you at {timeutil.friendly_time(scheduled_for)}.",
        )
    if current.snooze_count >= settings.max_snoozes:
        raise friendly_error(
            status.HTTP_409_CONFLICT,
            "snooze_limit",
            f"You have snoozed {med.name} {settings.max_snoozes} times. Please take it now, or call your caregiver.",
        )
    if current.status == "missed":
        raise friendly_error(
            status.HTTP_409_CONFLICT,
            "dose_missed",
            f"{med.name} was due at {timeutil.friendly_time(scheduled_for)} and is now marked missed. "
            "Please ask your caregiver or doctor what to do.",
        )
    db.add(DoseLog(medication_id=med.id, scheduled_for=scheduled_for, status="snoozed", actioned_at=now, synced_from_offline=offline))
    db.commit()
    return dose_state(db, med, scheduled_for, now)


def mark_missed(db: Session, med: Medication, scheduled_for: datetime, now: datetime) -> TodayDose:
    db.add(DoseLog(medication_id=med.id, scheduled_for=scheduled_for, status="missed", actioned_at=now))
    db.commit()
    return dose_state(db, med, scheduled_for, now)


# ------------------------------------------------------------------ reports
def adherence(db: Session, user_id: uuid.UUID, days: int, now: datetime) -> AdherenceSummary:
    meds = active_medications(db, user_id)
    out: list[AdherenceDay] = []
    total_sched = total_taken = 0
    for offset in range(days - 1, -1, -1):
        day: date = now.date() - timedelta(days=offset)
        scheduled = taken = missed = 0
        for med in meds:
            if med.created_at.date() > day:
                continue
            slot = timeutil.slot_datetime(day, med.scheduled_time)
            if slot > now:
                continue  # not due yet
            state = dose_state(db, med, slot, now).status
            scheduled += 1
            taken += state == "taken"
            missed += state == "missed"
        out.append(AdherenceDay(date=day.isoformat(), scheduled=scheduled, taken=taken, missed=missed))
        total_sched += scheduled
        total_taken += taken
    percent = round(100 * total_taken / total_sched) if total_sched else 100
    return AdherenceSummary(user_id=user_id, days=out, taken_percent=percent)
