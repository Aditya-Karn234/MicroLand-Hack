import base64
import binascii
import uuid

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import timeutil
from app.database import get_db
from app.models import AIActionLog, Medication
from app.schemas import (
    MAX_SCAN_BYTES,
    AIPlanResponse,
    ApprovePlanRequest,
    ApprovePlanResponse,
    AskRequest,
    AskResponse,
    ParsePrescriptionRequest,
    PlanScheduleRequest,
)
from app.security import caregiver_user_id, ensure_same_user, friendly_error
from app.services import ai_agent, ask_agent
from app.services.dose_service import active_medications, get_user_or_404, medication_out
from app.services.safety_engine import get_engine

router = APIRouter(prefix="/ai", tags=["ai helper"])

_COMPARE_FIELDS = ("name", "dosage", "scheduled_time", "meal_instruction", "pill_color", "pill_shape")


class AILogOut(BaseModel):
    id: uuid.UUID
    source: str
    prompt_summary: str
    status: str
    deterministic_rules_triggered: list
    llm_raw_json: dict | None
    proposal_json: dict
    final_approved_json: dict | None
    created_at: str


def _get_plan(db: Session, plan_id: uuid.UUID) -> AIActionLog:
    plan = db.get(AIActionLog, plan_id)
    if not plan:
        raise friendly_error(status.HTTP_404_NOT_FOUND, "plan_not_found", "We could not find this suggested schedule.")
    return plan


def _human_edits(proposed: list[dict], approved: list[dict]) -> list[dict]:
    engine = get_engine()

    def key(m: dict) -> str:
        return (engine.resolve(m["name"]) or m["name"].strip().lower()) + "@" + m["scheduled_time"]

    before = {key(p): p for p in proposed}
    after = {key(a): a for a in approved}
    edits: list[dict] = []
    for k, a in after.items():
        p = before.get(k)
        if p is None:
            edits.append({"change": "added_or_retimed", "medication": a["name"], "scheduled_time": a["scheduled_time"]})
            continue
        for f in _COMPARE_FIELDS:
            if (p.get(f) or None) != (a.get(f) or None):
                edits.append({"change": "edited", "medication": a["name"], "field": f, "from": p.get(f), "to": a.get(f)})
    for k, p in before.items():
        if k not in after:
            edits.append({"change": "removed", "medication": p["name"], "scheduled_time": p["scheduled_time"]})
    return edits


@router.post("/plan-schedule", response_model=AIPlanResponse)
def plan_schedule(body: PlanScheduleRequest, db: Session = Depends(get_db)):
    """Draft only. Read-only with respect to medications: creates a *pending* proposal."""
    user = get_user_or_404(db, body.user_id)
    return ai_agent.plan_schedule(db, user, body.text, body.source)


@router.post("/parse-prescription", response_model=AIPlanResponse)
def parse_prescription(body: ParsePrescriptionRequest, db: Session = Depends(get_db)):
    """Photo / PDF prescription -> editable *pending* proposal. Processed in memory only; never stored."""
    user = get_user_or_404(db, body.user_id)
    raw_b64 = body.data_base64.split(",", 1)[1] if body.data_base64.startswith("data:") else body.data_base64
    try:
        data = base64.b64decode(raw_b64, validate=True)
    except (binascii.Error, ValueError):
        raise friendly_error(422, "bad_file", "We could not open this file. Please try another photo or PDF.") from None
    if len(data) > MAX_SCAN_BYTES:
        raise friendly_error(413, "file_too_large", "This file is too big. Please use a photo or PDF under 10 MB.")
    if not ai_agent.sniff_ok(data, body.content_type):
        raise friendly_error(422, "bad_file", "This does not look like a JPG, PNG or PDF. Please try another file.")
    try:
        return ai_agent.parse_prescription(db, user, data, body.content_type)
    finally:
        del data  # drop the only reference to the upload


@router.get("/plans/{plan_id}", response_model=AIPlanResponse)
def get_plan(plan_id: uuid.UUID, db: Session = Depends(get_db)):
    return AIPlanResponse.model_validate(_get_plan(db, plan_id).proposal_json)


@router.post("/approve-plan/{plan_id}", response_model=ApprovePlanResponse)
def approve_plan(
    plan_id: uuid.UUID,
    body: ApprovePlanRequest,
    db: Session = Depends(get_db),
    token_user: uuid.UUID = Depends(caregiver_user_id),
):
    """Human-in-the-loop gate: Caregiver Lock + acknowledged warnings + reviewed (editable) fields."""
    plan = _get_plan(db, plan_id)
    ensure_same_user(token_user, plan.user_id)
    if plan.status != "pending":
        raise friendly_error(status.HTTP_409_CONFLICT, "plan_closed", f"This schedule was already {plan.status}.")
    user = get_user_or_404(db, plan.user_id)
    engine = get_engine()

    created: list[Medication] = []
    for item in body.medications:
        med = Medication(
            user_id=user.id,
            name=item.name.strip(),
            dosage=item.dosage.strip(),
            condition_tag=item.condition_tag or engine.default_condition_tag(item.name),
            time_slot=item.time_slot or timeutil.slot_for_time(item.scheduled_time),
            scheduled_time=item.scheduled_time,
            meal_instruction=item.meal_instruction or engine.default_meal_instruction(item.name),
            pill_color=item.pill_color,
            pill_shape=item.pill_shape,
            pills_per_dose=item.pills_per_dose,
            remaining_pills=item.remaining_pills,
            precautions=engine.precautions_text(item.name),
        )
        db.add(med)
        created.append(med)
    db.flush()

    # Re-check with the human's edits applied (they may have changed names) + existing meds.
    warnings = engine.evaluate([m.name for m in active_medications(db, user.id)], user.conditions or [])
    approved = [i.model_dump() for i in body.medications]
    plan.final_approved_json = {
        "medications": approved,
        "human_edits": _human_edits(plan.proposal_json.get("proposed_medications", []), approved),
        "acknowledged_rule_ids": [w.rule_id for w in warnings],
        "approved_at": timeutil.now_local().isoformat(),
    }
    plan.status = "approved"
    db.commit()
    return ApprovePlanResponse(
        plan_id=plan.id, status="approved", medications=[medication_out(m) for m in created], warnings=warnings
    )


@router.post("/reject-plan/{plan_id}")
def reject_plan(plan_id: uuid.UUID, db: Session = Depends(get_db), token_user: uuid.UUID = Depends(caregiver_user_id)):
    plan = _get_plan(db, plan_id)
    ensure_same_user(token_user, plan.user_id)
    if plan.status != "pending":
        raise friendly_error(status.HTTP_409_CONFLICT, "plan_closed", f"This schedule was already {plan.status}.")
    plan.status = "rejected"
    db.commit()
    return {"plan_id": plan.id, "status": "rejected"}


@router.get("/logs", response_model=list[AILogOut])
def audit_logs(
    user_id: uuid.UUID,
    limit: int = Query(default=20, ge=1, le=200),
    db: Session = Depends(get_db),
    token_user: uuid.UUID = Depends(caregiver_user_id),
):
    """Audit trail of every AI interaction (Caregiver Lock)."""
    ensure_same_user(token_user, user_id)
    rows = db.scalars(
        select(AIActionLog).where(AIActionLog.user_id == user_id).order_by(AIActionLog.created_at.desc()).limit(limit)
    )
    return [
        AILogOut(
            id=r.id,
            source=r.source,
            prompt_summary=r.prompt_summary,
            status=r.status,
            deterministic_rules_triggered=r.deterministic_rules_triggered or [],
            llm_raw_json=r.llm_raw_json,
            proposal_json=r.proposal_json,
            final_approved_json=r.final_approved_json,
            created_at=r.created_at.isoformat(),
        )
        for r in rows
    ]


@router.post("/ask", response_model=AskResponse)
def ask(body: AskRequest, db: Session = Depends(get_db)):
    """Voice fallback for questions the on-device intents don't cover. Read-only, grounded, guarded."""
    user = get_user_or_404(db, body.user_id)
    return ask_agent.ask(db, user, body.question.strip())
