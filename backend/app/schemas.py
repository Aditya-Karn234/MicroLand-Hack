import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

TimeSlot = Literal["morning", "afternoon", "evening", "bedtime"]
Severity = Literal["high", "medium", "info"]
Gender = Literal["female", "male", "other", "prefer_not_to_say"]
HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"

DISCLAIMER = "This assistant helps organize your schedule. It is not a doctor. Always follow your prescription."


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- users / auth
class UserBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    preferred_name: str | None = Field(default=None, max_length=60)
    age: int | None = Field(default=None, ge=0, le=130)
    gender: Gender | None = None
    caregiver_name: str | None = None
    emergency_phone: str | None = None
    doctor_phone: str | None = None
    conditions: list[str] = Field(default_factory=list)
    theme: Literal["light", "dark"] = "light"
    large_text: bool = False
    voice_locale: Literal["en-IN", "hi-IN"] = "en-IN"


class UserCreate(UserBase):
    caregiver_pin: str = Field(pattern=r"^\d{4}$", description="4-digit caregiver PIN")


class UserOut(UserBase, ORM):
    id: uuid.UUID
    role: str
    created_at: datetime


class UserPreferencesUpdate(BaseModel):
    """Non-sensitive settings the senior can change without the Caregiver Lock."""

    preferred_name: str | None = None
    theme: Literal["light", "dark"] | None = None
    large_text: bool | None = None
    voice_locale: Literal["en-IN", "hi-IN"] | None = None


class UserProfileUpdate(BaseModel):
    """Sensitive profile fields: Caregiver Lock required."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    preferred_name: str | None = Field(default=None, max_length=60)
    age: int | None = Field(default=None, ge=0, le=130)
    gender: Gender | None = None
    caregiver_name: str | None = None
    emergency_phone: str | None = None
    doctor_phone: str | None = None
    conditions: list[str] | None = None
    new_caregiver_pin: str | None = Field(default=None, pattern=r"^\d{4}$")


class CaregiverUnlockRequest(BaseModel):
    pin: str = Field(pattern=r"^\d{4}$")


class CaregiverToken(BaseModel):
    token: str
    expires_at: datetime


# ---------------------------------------------------------------- safety
class SafetyWarning(BaseModel):
    rule_id: str
    source: Literal["deterministic_safety_engine"] = "deterministic_safety_engine"
    severity: Severity
    title: str
    detail: str
    related_medications: list[str] = Field(default_factory=list)


class DrugInfo(BaseModel):
    query: str
    in_safety_database: bool
    canonical_name: str | None = None
    display_name: str | None = None
    drug_class: str | None = None
    class_label: str | None = None
    condition_tag: str | None = None
    meal_instruction: str | None = None
    warnings: list[SafetyWarning]


class SymptomGuidance(BaseModel):
    rule_id: str
    text: str
    show_call_caregiver: bool
    emergency: bool = False


# ---------------------------------------------------------------- medications
class MedicationFields(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    dosage: str = Field(min_length=1, max_length=60)
    condition_tag: str | None = None
    time_slot: TimeSlot | None = None  # derived from scheduled_time when omitted
    scheduled_time: str = Field(pattern=HHMM)
    meal_instruction: str | None = None
    pill_color: str | None = None
    pill_shape: str | None = None
    pills_per_dose: int = Field(default=1, ge=1, le=10)
    remaining_pills: int = Field(default=0, ge=0)
    refill_threshold_days: int = Field(default=5, ge=0, le=60)
    precautions: str | None = None


class MedicationCreate(MedicationFields):
    user_id: uuid.UUID


class MedicationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    dosage: str | None = Field(default=None, min_length=1, max_length=60)
    condition_tag: str | None = None
    time_slot: TimeSlot | None = None
    scheduled_time: str | None = Field(default=None, pattern=HHMM)
    meal_instruction: str | None = None
    pill_color: str | None = None
    pill_shape: str | None = None
    pills_per_dose: int | None = Field(default=None, ge=1, le=10)
    remaining_pills: int | None = Field(default=None, ge=0)
    refill_threshold_days: int | None = Field(default=None, ge=0, le=60)
    precautions: str | None = None
    is_active: bool | None = None


class MedicationOut(ORM):
    id: uuid.UUID
    user_id: uuid.UUID
    name: str
    dosage: str
    condition_tag: str | None
    time_slot: TimeSlot
    scheduled_time: str
    meal_instruction: str | None
    pill_color: str | None
    pill_shape: str | None
    pills_per_dose: int
    remaining_pills: int
    refill_threshold_days: int
    precautions: str | None
    is_active: bool
    days_left: int
    needs_refill: bool
    in_safety_database: bool


class MedicationWriteResult(BaseModel):
    medication: MedicationOut
    warnings: list[SafetyWarning]


# ---------------------------------------------------------------- doses
DoseStatus = Literal["upcoming", "due_now", "snoozed", "taken", "missed"]


class TodayDose(BaseModel):
    medication_id: uuid.UUID
    name: str
    dosage: str
    condition_tag: str | None
    time_slot: TimeSlot
    scheduled_for: datetime
    meal_instruction: str | None
    pill_color: str | None
    pill_shape: str | None
    pills_per_dose: int
    status: DoseStatus
    taken_at: datetime | None = None
    snoozed_until: datetime | None = None
    snooze_count: int = 0
    can_snooze: bool
    read_aloud_text: str


class TodaySchedule(BaseModel):
    user_id: uuid.UUID
    date: str
    generated_at: datetime
    doses: list[TodayDose]


class DoseActionRequest(BaseModel):
    medication_id: uuid.UUID
    scheduled_for: datetime | None = Field(default=None, description="Defaults to today's slot for this medication")
    actioned_at: datetime | None = Field(default=None, description="When it really happened (offline queue)")
    synced_from_offline: bool = False


class SnoozeRequest(DoseActionRequest):
    """Snooze is always settings.snooze_minutes (15) so the native alarm and the server agree."""


class DoseActionResponse(BaseModel):
    ok: bool
    message: str  # plain, speakable sentence for TTS
    dose: TodayDose


class AdherenceDay(BaseModel):
    date: str
    scheduled: int
    taken: int
    missed: int


class AdherenceSummary(BaseModel):
    user_id: uuid.UUID
    days: list[AdherenceDay]
    taken_percent: int


# ---------------------------------------------------------------- AI contract (CLAUDE.md §8)
class ProposedMedication(BaseModel):
    name: str
    dosage: str
    condition_tag: str | None = None
    time_slot: TimeSlot
    scheduled_time: str = Field(pattern=HHMM)
    meal_instruction: str | None = None
    pill_color: str | None = None
    pill_shape: str | None = None
    reasoning: str
    source_attribution: str
    in_safety_database: bool
    confidence: float = Field(ge=0, le=1)
    needs_review: bool


class AIPlanResponse(BaseModel):
    plan_id: uuid.UUID
    disclaimer: str = DISCLAIMER
    summary: str
    proposed_medications: list[ProposedMedication]
    warnings: list[SafetyWarning]
    requires_approval: Literal[True] = True
    ai_available: bool = True
    notice: str | None = None  # calm fallback message when the LLM was unavailable


class PlanScheduleRequest(BaseModel):
    user_id: uuid.UUID
    text: str = Field(min_length=1, max_length=2000)
    source: Literal["voice_goal", "text_goal"] = "text_goal"


class ApprovedMedication(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    dosage: str = Field(min_length=1, max_length=60)
    condition_tag: str | None = None
    time_slot: TimeSlot | None = None
    scheduled_time: str = Field(pattern=HHMM)
    meal_instruction: str | None = None
    pill_color: str | None = None
    pill_shape: str | None = None
    pills_per_dose: int = Field(default=1, ge=1, le=10)
    remaining_pills: int = Field(default=0, ge=0)


class ApprovePlanRequest(BaseModel):
    medications: list[ApprovedMedication] = Field(min_length=1)
    acknowledged_warnings: bool

    @field_validator("acknowledged_warnings")
    @classmethod
    def must_acknowledge(cls, v: bool) -> bool:
        if not v:
            raise ValueError("Please read the safety warnings and tick the box before approving.")
        return v


class ApprovePlanResponse(BaseModel):
    plan_id: uuid.UUID
    status: Literal["approved"]
    medications: list[MedicationOut]
    warnings: list[SafetyWarning]


# LLM-side draft. Deliberately has NO warnings field: safety comes only from safety_engine.
class LLMDraftMedication(BaseModel):
    name: str
    dosage: str = ""
    condition_tag: str | None = None
    scheduled_time: str | None = None
    meal_instruction: str | None = None
    pill_color: str | None = None
    pill_shape: str | None = None
    reasoning: str | None = None
    confidence: float = 0.5


class LLMDraft(BaseModel):
    summary: str = ""
    medications: list[LLMDraftMedication] = Field(default_factory=list)


class LLMScanDraft(LLMDraft):
    """Vision output: the verbatim transcription lets deterministic code cross-check every name and dose."""

    raw_text: str = ""


ALLOWED_SCAN_TYPES = ("image/jpeg", "image/png", "application/pdf")
MAX_SCAN_BYTES = 10 * 1024 * 1024


class ParsePrescriptionRequest(BaseModel):
    """Base64 in a JSON body: the upload stays in memory (multipart spools large files to disk)."""

    user_id: uuid.UUID
    content_type: Literal["image/jpeg", "image/png", "application/pdf"]
    data_base64: str = Field(min_length=8, max_length=14_500_000)  # ~10 MB decoded
    filename: str | None = Field(default=None, max_length=200)


# ---------------------------------------------------------------- voice "ask anything" (bounded)
class AskRequest(BaseModel):
    user_id: uuid.UUID
    question: str = Field(min_length=1, max_length=500)


class AskDraft(BaseModel):
    """LLM output for a free-form question. No warnings, no advice fields."""

    answer: str = ""
    needs_doctor: bool = False


class AskResponse(BaseModel):
    answer: str
    source: Literal["ai", "rules"]
    ai_available: bool
    show_call_caregiver: bool = False
    disclaimer: str = DISCLAIMER
