import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.timeutil import now_local

# JSONB on Postgres, plain JSON elsewhere (SQLite for local tests).
JSONType = JSON().with_variant(JSONB(), "postgresql")


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(120))
    preferred_name: Mapped[str | None] = mapped_column(String(60))  # e.g. "Dadaji"
    age: Mapped[int | None] = mapped_column(Integer)
    gender: Mapped[str | None] = mapped_column(String(20))  # female | male | other | prefer_not_to_say
    role: Mapped[str] = mapped_column(String(20), default="elderly")
    caregiver_pin_hash: Mapped[str] = mapped_column(String(128))
    caregiver_name: Mapped[str | None] = mapped_column(String(120))
    emergency_phone: Mapped[str | None] = mapped_column(String(32))
    doctor_phone: Mapped[str | None] = mapped_column(String(32))
    conditions: Mapped[list] = mapped_column(JSONType, default=list)  # ["BP", "Diabetes"]
    theme: Mapped[str] = mapped_column(String(10), default="light")
    large_text: Mapped[bool] = mapped_column(Boolean, default=False)
    voice_locale: Mapped[str] = mapped_column(String(10), default="en-IN")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_local)

    medications: Mapped[list["Medication"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    ai_logs: Mapped[list["AIActionLog"]] = relationship(cascade="all, delete-orphan")


class Medication(Base):
    __tablename__ = "medications"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    dosage: Mapped[str] = mapped_column(String(60))
    condition_tag: Mapped[str | None] = mapped_column(String(40))
    time_slot: Mapped[str] = mapped_column(String(20))
    scheduled_time: Mapped[str] = mapped_column(String(5))  # HH:MM local
    meal_instruction: Mapped[str | None] = mapped_column(String(120))
    pill_color: Mapped[str | None] = mapped_column(String(40))
    pill_shape: Mapped[str | None] = mapped_column(String(40))
    pills_per_dose: Mapped[int] = mapped_column(Integer, default=1)
    remaining_pills: Mapped[int] = mapped_column(Integer, default=0)
    refill_threshold_days: Mapped[int] = mapped_column(Integer, default=5)
    precautions: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_local)

    user: Mapped[User] = relationship(back_populates="medications")
    dose_logs: Mapped[list["DoseLog"]] = relationship(back_populates="medication", cascade="all, delete-orphan")


class DoseLog(Base):
    __tablename__ = "dose_logs"
    __table_args__ = (Index("ix_dose_logs_med_sched", "medication_id", "scheduled_for"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    medication_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("medications.id", ondelete="CASCADE"), index=True)
    scheduled_for: Mapped[datetime] = mapped_column(DateTime, index=True)
    status: Mapped[str] = mapped_column(String(10))  # taken | missed | snoozed
    actioned_at: Mapped[datetime] = mapped_column(DateTime, default=now_local)
    synced_from_offline: Mapped[bool] = mapped_column(Boolean, default=False)

    medication: Mapped[Medication] = relationship(back_populates="dose_logs")


class AIActionLog(Base):
    __tablename__ = "ai_action_logs"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(20))  # voice_goal | text_goal | prescription_scan
    prompt_summary: Mapped[str] = mapped_column(Text)
    llm_raw_json: Mapped[dict | None] = mapped_column(JSONType)  # exactly what the LLM returned (or the error)
    deterministic_rules_triggered: Mapped[list] = mapped_column(JSONType, default=list)
    proposal_json: Mapped[dict] = mapped_column(JSONType)  # safety-enriched proposal shown to the human
    final_approved_json: Mapped[dict | None] = mapped_column(JSONType)  # approved meds + human edits
    status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | approved | rejected
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_local)
