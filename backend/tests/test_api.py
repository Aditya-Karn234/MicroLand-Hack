from datetime import datetime

import pytest

from app.config import get_settings
from app.schemas import LLMDraft, LLMDraftMedication
from app.services import ai_agent


def dose_by(doses, name, time):
    return next(d for d in doses if d["name"] == name and d["scheduled_for"].endswith(time + ":00"))


# ------------------------------------------------------------------ basics
def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_seed_matches_mockup_state(client, seeded):
    doses = client.get("/doses/today", params={"user_id": seeded}).json()["doses"]
    assert dose_by(doses, "Amlodipine", "07:30")["status"] == "taken"
    metformin = dose_by(doses, "Metformin", "08:00")
    assert metformin["status"] == "due_now"
    assert metformin["can_snooze"] is True
    assert "white oval" in metformin["read_aloud_text"]
    assert dose_by(doses, "Metformin", "20:00")["status"] == "upcoming"


# ------------------------------------------------------------------ dose actions
def _metformin_morning(client, user_id):
    meds = client.get("/medications", params={"user_id": user_id, "search": "metformin"}).json()
    return next(m for m in meds if m["scheduled_time"] == "08:00")


def test_taken_blocks_double_dose_and_undo_restores(client, seeded):
    med = _metformin_morning(client, seeded)
    r = client.post("/doses/taken", json={"medication_id": med["id"]})
    assert r.status_code == 200
    assert r.json()["dose"]["status"] == "taken"
    assert client.get(f"/medications/{med['id']}").json()["remaining_pills"] == med["remaining_pills"] - 1

    again = client.post("/doses/taken", json={"medication_id": med["id"]})
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "already_taken"
    assert "Do not take another" in again.json()["detail"]["message"]

    undo = client.post("/doses/undo", json={"medication_id": med["id"]})
    assert undo.status_code == 200 and undo.json()["dose"]["status"] == "due_now"
    assert client.get(f"/medications/{med['id']}").json()["remaining_pills"] == med["remaining_pills"]


def test_offline_taken_keeps_real_time(client, seeded):
    med = _metformin_morning(client, seeded)
    r = client.post(
        "/doses/taken",
        json={"medication_id": med["id"], "actioned_at": "2026-11-28T08:05:00", "synced_from_offline": True},
    )
    assert r.json()["dose"]["taken_at"] == "2026-11-28T08:05:00"


def test_wrong_slot_rejected(client, seeded):
    med = _metformin_morning(client, seeded)
    r = client.post("/doses/taken", json={"medication_id": med["id"], "scheduled_for": "2026-11-28T09:00:00"})
    assert r.status_code == 422


def test_snooze_is_capped(client, seeded, clock):
    med = _metformin_morning(client, seeded)
    for i, minute in enumerate((15, 31, 47)):
        clock.set(datetime(2026, 11, 28, 8, minute))
        r = client.post("/doses/snooze", json={"medication_id": med["id"]})
        assert r.status_code == 200, r.text
        dose = r.json()["dose"]
        assert dose["status"] == "snoozed" and dose["snooze_count"] == i + 1
        assert "15 minutes" in r.json()["message"]
    clock.set(datetime(2026, 11, 28, 9, 3))
    r = client.post("/doses/snooze", json={"medication_id": med["id"]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "snooze_limit"


def test_cannot_snooze_before_due_or_after_missed(client, seeded, clock):
    meds = client.get("/medications", params={"user_id": seeded, "search": "metformin"}).json()
    evening = next(m for m in meds if m["scheduled_time"] == "20:00")
    r = client.post("/doses/snooze", json={"medication_id": evening["id"]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "not_due_yet"

    clock.set(datetime(2026, 11, 28, 9, 30))
    morning = _metformin_morning(client, seeded)
    r = client.post("/doses/snooze", json={"medication_id": morning["id"]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "dose_missed"


def test_dose_becomes_missed_after_window(client, seeded, clock):
    clock.set(datetime(2026, 11, 28, 9, 5))
    missed = client.get("/doses/missed", params={"user_id": seeded}).json()
    assert [(d["name"], d["status"]) for d in missed] == [("Metformin", "missed")]


def test_adherence_summary(client, seeded):
    r = client.get("/doses/adherence", params={"user_id": seeded, "days": 7}).json()
    assert len(r["days"]) == 7
    assert 0 < r["taken_percent"] < 100  # seeded history includes one missed dose


def test_refill_countdown(client, seeded):
    refills = client.get("/medications/refills", params={"user_id": seeded}).json()
    assert refills[0]["name"] == "Metformin" and refills[0]["needs_refill"] is True


# ------------------------------------------------------------------ caregiver lock
def test_caregiver_lock_guards_medication_edits(client, seeded, unlock):
    body = {"user_id": seeded, "name": "Brufen", "dosage": "400mg", "scheduled_time": "13:00"}
    assert client.post("/medications", json=body).status_code == 401
    assert client.post(f"/users/{seeded}/unlock", json={"pin": "9999"}).status_code == 401

    r = client.post("/medications", json=body, headers=unlock(seeded))
    assert r.status_code == 201
    out = r.json()
    assert out["medication"]["time_slot"] == "afternoon"
    assert out["medication"]["meal_instruction"] == "Take after food"  # filled from safety DB
    rule_ids = {w["rule_id"] for w in out["warnings"]}
    assert {"BP-NSAID-01", "COND-BP-NSAID-01"} <= rule_ids  # vs existing Amlodipine + BP condition


def test_token_for_other_user_is_rejected(client, seeded, unlock):
    other = client.post("/users", json={"name": "Asha Devi", "caregiver_pin": "4321"}).json()["id"]
    med = _metformin_morning(client, seeded)
    r = client.delete(f"/medications/{med['id']}", headers=unlock(other, "4321"))
    assert r.status_code == 403


def test_pin_lockout_after_repeated_failures(client, seeded):
    for _ in range(5):
        client.post(f"/users/{seeded}/unlock", json={"pin": "0000"})
    assert client.post(f"/users/{seeded}/unlock", json={"pin": "1234"}).status_code == 429


def test_soft_delete_and_search(client, seeded, unlock):
    med = _metformin_morning(client, seeded)
    assert client.delete(f"/medications/{med['id']}", headers=unlock(seeded)).json()["is_active"] is False
    names = [m["scheduled_time"] for m in client.get("/medications", params={"user_id": seeded, "search": "metformin"}).json()]
    assert names == ["20:00"]


# ------------------------------------------------------------------ AI helper (fallback parser, no API key)
PLAN_TEXT = "I have BP and diabetes. Telma 40 in the morning, Glycomet 500 twice daily and Brufen for knee pain."


def _med_count(client, user_id):
    return len(client.get("/medications", params={"user_id": user_id}).json())


def test_plan_schedule_is_read_only_and_safety_checked(client, seeded):
    before = _med_count(client, seeded)
    r = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": PLAN_TEXT, "source": "voice_goal"})
    assert r.status_code == 200, r.text
    plan = r.json()
    assert plan["requires_approval"] is True
    assert plan["disclaimer"].startswith("This assistant helps organize your schedule")
    assert plan["ai_available"] is False and plan["notice"]
    names = [(m["name"], m["scheduled_time"]) for m in plan["proposed_medications"]]
    assert ("Metformin", "08:00") in names and ("Metformin", "20:00") in names
    assert ("Telmisartan", "08:00") in names and any(n == "Ibuprofen" for n, _ in names)
    assert all(m["needs_review"] for m in plan["proposed_medications"])  # fallback always needs review
    assert all("Local" in m["source_attribution"] for m in plan["proposed_medications"])
    assert {"BP-NSAID-01", "GER-BEERS-01"} <= {w["rule_id"] for w in plan["warnings"]}
    # AI never writes to the medications table.
    assert _med_count(client, seeded) == before


def test_approve_requires_lock_and_acknowledgement(client, seeded, unlock):
    plan = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": PLAN_TEXT}).json()
    meds = [
        {k: m[k] for k in ("name", "dosage", "scheduled_time", "meal_instruction")}
        for m in plan["proposed_medications"]
        if m["name"] != "Ibuprofen"  # caregiver removes the painkiller after reading the warning
    ]
    meds[0]["remaining_pills"] = 30
    url = f"/ai/approve-plan/{plan['plan_id']}"
    assert client.post(url, json={"medications": meds, "acknowledged_warnings": True}).status_code == 401
    headers = unlock(seeded)
    assert client.post(url, json={"medications": meds, "acknowledged_warnings": False}, headers=headers).status_code == 422

    before = _med_count(client, seeded)
    r = client.post(url, json={"medications": meds, "acknowledged_warnings": True}, headers=headers)
    assert r.status_code == 200, r.text
    assert _med_count(client, seeded) == before + len(meds)
    assert client.post(url, json={"medications": meds, "acknowledged_warnings": True}, headers=headers).status_code == 409

    log = client.get("/ai/logs", params={"user_id": seeded}, headers=headers).json()[0]
    assert log["status"] == "approved"
    assert {"change": "removed", "medication": "Ibuprofen", "scheduled_time": "13:00"} in log["final_approved_json"]["human_edits"]
    assert "BP-NSAID-01" in log["deterministic_rules_triggered"]
    assert log["llm_raw_json"] == {"error": "no_api_key"}


def test_reject_plan(client, seeded, unlock):
    plan = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": PLAN_TEXT}).json()
    r = client.post(f"/ai/reject-plan/{plan['plan_id']}", headers=unlock(seeded))
    assert r.json()["status"] == "rejected"


# ------------------------------------------------------------------ AI helper with a (mocked) LLM
@pytest.fixture
def fake_llm(monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test-key")

    def install(fn):
        monkeypatch.setattr(ai_agent, "_call_gemini", fn)

    return install


def test_llm_output_is_guarded(client, seeded, fake_llm):
    text = "Please schedule metformin 500 with breakfast and amlodipine 5 and voveran when pain"

    def sloppy_llm(_text, _conditions, _model=None):
        # Forgot amlodipine + diclofenac, changed the metformin dose, invented a drug, no warnings at all.
        return LLMDraft(
            summary="Here is your plan. You can stop amlodipine if you feel fine.",
            medications=[
                LLMDraftMedication(name="Metformin", dosage="1000mg", scheduled_time="08:00", confidence=0.95),
                LLMDraftMedication(name="Vitamin Q", dosage="1 tab", scheduled_time="25:99", confidence=0.99),
            ],
        )

    fake_llm(sloppy_llm)
    plan = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": text}).json()
    by_name = {m["name"]: m for m in plan["proposed_medications"]}

    assert plan["ai_available"] is True
    assert "stop" not in plan["summary"].lower()  # unsafe LLM summary replaced
    assert by_name["Metformin"]["needs_review"] and by_name["Metformin"]["confidence"] <= 0.5  # dose changed
    assert {"Amlodipine", "Diclofenac"} <= by_name.keys()  # dropped drugs added back
    assert by_name["Vitamin Q"]["in_safety_database"] is False and by_name["Vitamin Q"]["needs_review"]
    assert by_name["Vitamin Q"]["scheduled_time"] == "08:00"  # invalid time replaced
    rule_ids = {w["rule_id"] for w in plan["warnings"]}
    assert {"BP-NSAID-01", "UNVERIFIED-01", "DM-MET-01"} <= rule_ids  # injected even though LLM gave none


def test_llm_failure_falls_back_calmly(client, seeded, fake_llm):
    def broken(*_):
        raise TimeoutError("deadline exceeded")

    fake_llm(broken)
    r = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": "metformin 500 with breakfast"})
    assert r.status_code == 200
    plan = r.json()
    assert plan["ai_available"] is False and "busy" in plan["notice"]
    assert plan["proposed_medications"][0]["name"] == "Metformin"


# ------------------------------------------------------------------ safety + demo endpoints
def test_safety_endpoints(client, seeded):
    info = client.get("/safety/drug", params={"name": "Glycomet 500"}).json()
    assert info["in_safety_database"] and info["display_name"] == "Metformin"
    g = client.post("/safety/symptom", json={"user_id": seeded, "text": "I feel dizzy"}).json()
    assert g[0]["rule_id"] == "SX-DIZZY-01"
    assert client.get("/safety/rules").json()["drugs"]["metformin"]


def test_simulate_missed_dose(client, seeded):
    r = client.post("/demo/simulate-missed-dose", json={"user_id": seeded})
    assert r.status_code == 200 and r.json()["status"] == "missed"
    assert len(client.get("/doses/missed", params={"user_id": seeded}).json()) == 1


def test_errors_are_friendly(client):
    r = client.get("/users/00000000-0000-0000-0000-000000000000")
    assert r.status_code == 404
    assert r.json()["detail"]["message"] == "We could not find this profile."


def test_dose_without_unit_needs_review(client, seeded, fake_llm):
    fake_llm(lambda *_: LLMDraft(summary="ok", medications=[LLMDraftMedication(name="Telmisartan", dosage="40", scheduled_time="08:00", confidence=0.95)]))
    plan = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": "Telma 40 in the morning"}).json()
    m = plan["proposed_medications"][0]
    assert m["needs_review"] is True and "Unit missing" in m["reasoning"]


def test_hedging_uses_fast_model_only_when_needed(client, seeded, fake_llm, monkeypatch):
    import time as _t

    calls = []

    def llm(_text, _conditions, model=None):
        calls.append(model)
        if model == get_settings().gemini_model and "quota" in _text:
            raise RuntimeError("429 RESOURCE_EXHAUSTED")
        if model == get_settings().gemini_model and "slow" in _text:
            _t.sleep(1.5)
        return LLMDraft(summary="ok", medications=[LLMDraftMedication(name="Metformin", dosage="500mg", scheduled_time="08:00", confidence=0.95)])

    fake_llm(llm)
    # fast path: one request only
    client.post("/ai/plan-schedule", json={"user_id": seeded, "text": "metformin 500mg morning"})
    assert calls == [get_settings().gemini_model]
    # quota error on the accurate model -> fast model answers, still AI
    calls.clear()
    plan = client.post("/ai/plan-schedule", json={"user_id": seeded, "text": "quota metformin 500mg"}).json()
    assert plan["ai_available"] is True and calls == [get_settings().gemini_model, get_settings().gemini_fast_model]


def test_profile_name_age_gender_editable_behind_lock(client, unlock):
    u = client.post("/users", json={"name": "Asha Devi", "age": 70, "gender": "female", "caregiver_pin": "4321"}).json()
    assert u["gender"] == "female" and u["age"] == 70
    body = {"name": "Asha Devi Sharma", "preferred_name": "Amma", "age": 71, "gender": "prefer_not_to_say"}
    assert client.patch(f"/users/{u['id']}", json=body).status_code == 401
    r = client.patch(f"/users/{u['id']}", json=body, headers=unlock(u["id"], "4321")).json()
    assert (r["name"], r["preferred_name"], r["age"], r["gender"]) == ("Asha Devi Sharma", "Amma", 71, "prefer_not_to_say")
    assert client.patch(f"/users/{u['id']}", json={"gender": "robot"}, headers=unlock(u["id"], "4321")).status_code == 422


def test_demo_seed_never_deletes_another_devices_demo(client):
    a = client.post("/demo/seed").json()["user"]["id"]
    b = client.post("/demo/seed").json()["user"]["id"]  # a second phone starts the demo
    assert client.get(f"/users/{a}").status_code == 200
    # Re-seeding from Demo Controls replaces only this device's own demo profile.
    c = client.post("/demo/seed", json={"replace_user_id": b}).json()["user"]["id"]
    assert client.get(f"/users/{b}").status_code == 404
    assert client.get(f"/users/{a}").status_code == 200 and c != b


def test_demo_seed_never_deletes_a_real_profile(client):
    real = client.post("/users", json={"name": "Asha Devi", "caregiver_pin": "4321"}).json()["id"]
    client.post("/demo/seed", json={"replace_user_id": real})
    assert client.get(f"/users/{real}").status_code == 200
