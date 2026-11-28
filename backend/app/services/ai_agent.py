"""Bounded AI agent: the LLM is only a *parser and plain-text drafter*.

Pipeline (CLAUDE.md Pillar B):
  1. LLM (Gemini) extracts medicines + draft times as JSON matching `LLMDraft`.
     If the key is missing, the call fails, times out, or returns invalid JSON, we use
     a deterministic text parser instead and tell the user calmly.
  2. Deterministic guards: drugs mentioned in the text that the LLM missed are added back;
     names or doses the LLM invented (not in the user's text) are flagged `needs_review`.
  3. `safety_engine.evaluate` produces ALL warnings (the LLM cannot add or remove any).
  4. The result is stored as a *pending* proposal in ai_action_logs. Nothing is written to
     `medications` until a caregiver approves it.
"""

from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app import timeutil
from app.config import get_settings
from app.models import AIActionLog, User
from app.schemas import AIPlanResponse, LLMDraft, LLMDraftMedication, ProposedMedication
from app.services.dose_service import active_medications
from app.services.safety_engine import _SCOPE_RE, SafetyEngine, get_engine

log = logging.getLogger(__name__)

REVIEW_THRESHOLD = 0.85

SYSTEM_PROMPT = """You extract a medicine schedule for an elderly patient in India from their own words.
Rules you MUST follow:
- Only list medicines the user actually mentioned. Never add, suggest or substitute a medicine.
- Copy each dosage exactly as the user said it (e.g. "500mg"). If no dosage was said, use "".
- Never change a dose, never suggest stopping or starting anything, never diagnose.
- Anchor times to meals when the user mentions them: breakfast 08:00, lunch 13:00, dinner 20:00,
  bedtime 21:30, empty stomach early morning 06:30. Use 24h "HH:MM".
- If a medicine is taken more than once a day, list it once per time.
- "reasoning" is ONE short, plain sentence about the timing only (no medical advice).
- "confidence" is 0..1: how sure you are that you heard the name and dose correctly.
- "summary" is 1-2 warm, simple sentences suitable for reading aloud to a senior.
- Do NOT include warnings or interactions. A separate safety system handles that."""

_MEAL_CUES: list[tuple[re.Pattern, str, str]] = [
    (re.compile(r"empty stomach|before breakfast|before tea|on waking"), "06:30", "Take on an empty stomach, before breakfast"),
    (re.compile(r"breakfast|morning|subah"), "08:00", "Take with breakfast"),
    (re.compile(r"lunch|afternoon|dopahar"), "13:00", "Take after lunch"),
    (re.compile(r"dinner|evening|shaam"), "20:00", "Take with dinner"),
    (re.compile(r"bed ?time|night|sleep|raat"), "21:30", "Take at bedtime"),
]
_TWICE_RE = re.compile(r"twice|two times|2 times|\bbd\b|\bbid\b|morning and (night|evening)|din me do")


@dataclass
class DraftResult:
    draft: LLMDraft
    raw: dict | None
    ai_available: bool
    notice: str | None
    source_label: str


# ------------------------------------------------------------------ LLM call
def _call_gemini(text: str, conditions: list[str]) -> LLMDraft:
    from google import genai
    from google.genai import types

    settings = get_settings()
    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=types.HttpOptions(timeout=int(settings.llm_timeout_seconds * 1000)),
    )
    prompt = f"Patient conditions: {', '.join(conditions) or 'not given'}\nPatient said: {text}"
    resp = client.models.generate_content(
        model=settings.gemini_model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_schema=LLMDraft,
            temperature=0.1,
        ),
    )
    return LLMDraft.model_validate_json(resp.text or "{}")


def draft_from_text(text: str, conditions: list[str], source: str) -> DraftResult:
    settings = get_settings()
    label = "User Voice Input" if source == "voice_goal" else "User Text Input"
    if settings.gemini_api_key:
        try:
            draft = _call_gemini(text, conditions)
            return DraftResult(draft, draft.model_dump(), True, None, label)
        except (ValidationError, ValueError) as exc:
            log.warning("LLM returned invalid JSON: %s", exc)
            raw = {"error": "invalid_json", "message": str(exc)[:500]}
        except Exception as exc:  # timeouts, network, quota: never crash the senior's screen
            log.warning("LLM call failed: %s", exc)
            raw = {"error": type(exc).__name__, "message": str(exc)[:500]}
        notice = "The AI helper is busy right now, so we read your message with our basic checker. Please review each item carefully."
    else:
        raw = {"error": "no_api_key"}
        notice = "The AI helper is offline, so we read your message with our basic checker. Please review each item carefully."
    return DraftResult(fallback_parse(text, get_engine()), raw, False, notice, label)


# ------------------------------------------------------------------ deterministic fallback parser
def _alias_dose(text: str, canonical: str, engine: SafetyEngine) -> tuple[str, int]:
    """Return (dosage, position) for the first mention of this drug in the text."""
    entry = engine.drugs[canonical]
    lowered = text.lower()
    best = (len(lowered), "")
    for alias in sorted({canonical, entry["display_name"].lower(), *entry.get("aliases", [])}, key=len, reverse=True):
        m = re.search(rf"\b{re.escape(alias)}\b[\s\-:]*(\d+(?:\.\d+)?)?\s*(mg|mcg|g|iu)?", lowered)
        if m and m.start() < best[0]:
            dose = ""
            if m.group(1):
                dose = m.group(1) + (m.group(2) or "mg")
            best = (m.start(), dose)
    return best[1], best[0]


def fallback_parse(text: str, engine: SafetyEngine) -> LLMDraft:
    found = engine.find_drugs_in_text(text)
    lowered = text.lower()
    positioned = sorted(((*_alias_dose(text, c, engine), c) for c in found), key=lambda t: t[1])
    meds: list[LLMDraftMedication] = []
    for i, (dose, pos, canonical) in enumerate(positioned):
        end = positioned[i + 1][1] if i + 1 < len(positioned) else len(lowered)
        clause = lowered[pos:end]
        times: list[tuple[str, str | None]] = []
        if _TWICE_RE.search(clause):
            times = [("08:00", "Take with breakfast"), ("20:00", "Take with dinner")]
        else:
            for pattern, hhmm, meal in _MEAL_CUES:
                if pattern.search(clause):
                    times = [(hhmm, meal)]
                    break
        if not times:
            times = [(engine.drugs[canonical].get("default_time", "08:00"), None)]
        for hhmm, meal in times:
            meds.append(
                LLMDraftMedication(
                    name=engine.display_name(canonical),
                    dosage=dose,
                    condition_tag=engine.drugs[canonical].get("condition_tag"),
                    scheduled_time=hhmm,
                    meal_instruction=meal,
                    reasoning=None,
                    confidence=0.7,  # always < 0.85 -> forces human review
                )
            )
    names = ", ".join(dict.fromkeys(m.name for m in meds))
    summary = (
        f"I found these medicines in your message: {names}. Please check the times and doses below."
        if meds
        else "I could not find any medicine names I know in your message. Please add them using Type Manually, or try again."
    )
    return LLMDraft(summary=summary, medications=meds)


# ------------------------------------------------------------------ deterministic guards + enrichment
def _digits(s: str) -> str:
    return "".join(re.findall(r"\d+(?:\.\d+)?", s))


def enrich(draft: LLMDraft, user_text: str, source_label: str, engine: SafetyEngine) -> list[ProposedMedication]:
    text_l = user_text.lower()
    mentioned = set(engine.find_drugs_in_text(user_text))
    meds = list(draft.medications)

    # Guard: add back known drugs the LLM silently dropped.
    llm_canon = {engine.resolve(m.name) for m in meds}
    for canonical in sorted(mentioned - llm_canon):
        dose, _ = _alias_dose(user_text, canonical, engine)
        meds.append(
            LLMDraftMedication(
                name=engine.display_name(canonical),
                dosage=dose,
                condition_tag=engine.drugs[canonical].get("condition_tag"),
                scheduled_time=engine.drugs[canonical].get("default_time"),
                reasoning="Found in your message by our safety checker.",
                confidence=0.6,
            )
        )

    proposed: list[ProposedMedication] = []
    for m in meds:
        canonical = engine.resolve(m.name)
        notes: list[str] = []
        confidence = max(0.0, min(1.0, m.confidence))

        name = engine.display_name(canonical) if canonical else m.name.strip()
        if canonical and canonical not in mentioned:
            notes.append("This name was not clearly in your message.")
            confidence = min(confidence, 0.6)
        if not canonical and m.name.strip().lower() not in text_l:
            notes.append("This name was not clearly in your message.")
            confidence = min(confidence, 0.6)

        dosage = (m.dosage or "").strip()
        if not dosage:
            notes.append("Dose not given — please copy it from the prescription.")
            confidence = min(confidence, 0.5)
        elif _digits(dosage) and _digits(dosage) not in _digits(user_text):
            # The LLM must never invent or change a dose.
            notes.append("Dose was not in your message — please check it.")
            confidence = min(confidence, 0.5)

        hhmm = m.scheduled_time if m.scheduled_time and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", m.scheduled_time) else None
        if not hhmm:
            hhmm = (engine.default_time(name) if canonical else None) or "08:00"
            notes.append("Time was guessed — please confirm.")
            confidence = min(confidence, 0.6)

        meal = m.meal_instruction or (engine.default_meal_instruction(name) if canonical else None)

        reasoning = (m.reasoning or "").strip()
        if not reasoning or len(reasoning) > 240 or _SCOPE_RE.search(reasoning):
            reasoning = f"Set for {timeutil.friendly_time(timeutil.slot_datetime(timeutil.now_local().date(), hhmm))}"
            reasoning += f" — {meal.lower()}." if meal else "."
        if notes:
            reasoning += " " + " ".join(notes)

        if canonical:
            rule_ids = [r["rule_id"] for r in engine.drugs[canonical].get("rules", [])]
            attribution = f"{source_label} + Local Rule [{', '.join(rule_ids)}]" if rule_ids else f"{source_label} + Local Safety Database"
        else:
            attribution = f"{source_label} + Not in Local Safety Database"

        proposed.append(
            ProposedMedication(
                name=name,
                dosage=dosage or "",
                condition_tag=m.condition_tag or (engine.default_condition_tag(name) if canonical else None),
                time_slot=timeutil.slot_for_time(hhmm),
                scheduled_time=hhmm,
                meal_instruction=meal,
                pill_color=m.pill_color,
                pill_shape=m.pill_shape,
                reasoning=reasoning,
                source_attribution=attribution,
                in_safety_database=canonical is not None,
                confidence=round(confidence, 2),
                needs_review=bool(notes) or canonical is None or confidence < REVIEW_THRESHOLD,
            )
        )
    return sorted(proposed, key=lambda p: (p.scheduled_time, p.name))


# ------------------------------------------------------------------ public entry point
def plan_schedule(db: Session, user: User, text: str, source: str) -> AIPlanResponse:
    engine = get_engine()
    result = draft_from_text(text, user.conditions or [], source)
    proposed = enrich(result.draft, text, result.source_label, engine)

    # Safety covers the new proposal AND what the patient already takes.
    existing = [m.name for m in active_medications(db, user.id)]
    warnings = engine.evaluate([p.name for p in proposed] + existing, user.conditions or [], text)

    plan_id = uuid.uuid4()
    summary = (result.draft.summary or "").strip()
    if not summary or _SCOPE_RE.search(summary):
        summary = f"Here is a suggested schedule with {len(proposed)} item(s). Please review it with your caregiver."
    response = AIPlanResponse(
        plan_id=plan_id,
        summary=summary,
        proposed_medications=proposed,
        warnings=warnings,
        ai_available=result.ai_available,
        notice=result.notice,
    )
    db.add(
        AIActionLog(
            id=plan_id,
            user_id=user.id,
            source=source,
            prompt_summary=text[:2000],
            llm_raw_json=result.raw,
            deterministic_rules_triggered=[w.rule_id for w in warnings],
            proposal_json=response.model_dump(mode="json"),
            status="pending",
        )
    )
    db.commit()
    return response
