import uuid

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import DrugInfo, SafetyWarning, SymptomGuidance
from app.services.dose_service import active_medications, get_user_or_404
from app.services.safety_engine import get_engine

router = APIRouter(prefix="/safety", tags=["deterministic safety"])


class SafetyCheckRequest(BaseModel):
    medication_names: list[str] = Field(min_length=1)
    conditions: list[str] = Field(default_factory=list)


class SymptomRequest(BaseModel):
    user_id: uuid.UUID
    text: str = Field(min_length=1, max_length=500)


@router.get("/drug", response_model=DrugInfo)
def drug_info(name: str):
    """Voice intent: 'Can I take Metformin on an empty stomach?'"""
    return get_engine().drug_info(name)


@router.post("/check", response_model=list[SafetyWarning])
def check(body: SafetyCheckRequest):
    return get_engine().evaluate(body.medication_names, body.conditions)


@router.post("/symptom", response_model=list[SymptomGuidance])
def symptom(body: SymptomRequest, db: Session = Depends(get_db)):
    """Voice intent: 'I feel dizzy after my BP medicine.' Rule-based, never diagnoses."""
    get_user_or_404(db, body.user_id)
    names = [m.name for m in active_medications(db, body.user_id)]
    return get_engine().symptom_guidance(body.text, names)


@router.get("/rules")
def rules():
    """Full rule table, so the phone can answer precaution questions offline."""
    return get_engine().data
