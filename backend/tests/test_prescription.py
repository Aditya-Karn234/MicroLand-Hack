"""Phase 4: prescription scan / upload — in-memory, deterministic guards, nothing saved without approval."""

import base64

import pytest

from app.config import get_settings
from app.schemas import LLMDraftMedication, LLMScanDraft
from app.services import ai_agent

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def make_pdf(lines: list[str]) -> bytes:
    """Tiny valid one-page PDF with a text layer (what a clinic's e-prescription looks like)."""
    stream = "BT /F1 12 Tf 50 750 Td 16 TL " + " ".join(f"({line}) Tj T*" for line in lines) + " ET"
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = b"%PDF-1.4\n"
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return out


def post_scan(client, user_id, data: bytes, ctype: str):
    return client.post(
        "/ai/parse-prescription",
        json={"user_id": user_id, "content_type": ctype, "data_base64": base64.b64encode(data).decode(), "filename": "rx"},
    )


def med_count(client, user_id):
    return len(client.get("/medications", params={"user_id": user_id}).json())


PDF_LINES = ["Dr. Mehta Clinic", "Tab Glycomet 500 mg BD after food", "Tab Amlong 5 mg morning", "Stop Brufen after 5 days"]


# ------------------------------------------------------------------ no API key: deterministic PDF path
def test_pdf_text_layer_without_ai(client, seeded):
    assert "Glycomet" in ai_agent.pdf_text(make_pdf(PDF_LINES))
    before = med_count(client, seeded)
    r = post_scan(client, seeded, make_pdf(PDF_LINES), "application/pdf")
    assert r.status_code == 200, r.text
    plan = r.json()
    names = {(m["name"], m["scheduled_time"]) for m in plan["proposed_medications"]}
    assert {("Metformin", "08:00"), ("Metformin", "20:00"), ("Amlodipine", "08:00")} <= names
    assert all(m["needs_review"] for m in plan["proposed_medications"])
    assert all(m["source_attribution"].startswith("Uploaded Prescription") for m in plan["proposed_medications"])
    assert plan["ai_available"] is False and "PDF" in plan["notice"]
    rule_ids = {w["rule_id"] for w in plan["warnings"]}
    assert "SCOPE-01" not in rule_ids  # the doctor's "Stop ... after 5 days" is not a patient dose-change request
    assert "BP-NSAID-01" in rule_ids  # Brufen + Amlodipine still checked deterministically
    assert med_count(client, seeded) == before  # nothing saved without approval


def test_photo_without_ai_is_honest(client, seeded):
    plan = post_scan(client, seeded, PNG, "image/png").json()
    assert plan["proposed_medications"] == []
    assert "Type Manually" in plan["notice"]


# ------------------------------------------------------------------ validation (in-memory, friendly)
def test_rejects_wrong_file_signature(client, seeded):
    r = post_scan(client, seeded, b"MZ\x90\x00 not an image", "image/jpeg")
    assert r.status_code == 422 and r.json()["detail"]["code"] == "bad_file"


def test_rejects_bad_base64(client, seeded):
    r = client.post("/ai/parse-prescription", json={"user_id": seeded, "content_type": "image/png", "data_base64": "!!!not-base64!!!"})
    assert r.status_code == 422


def test_rejects_unsupported_type(client, seeded):
    r = client.post("/ai/parse-prescription", json={"user_id": seeded, "content_type": "image/gif", "data_base64": base64.b64encode(PNG).decode()})
    assert r.status_code == 422


def test_rejects_too_large(client, seeded):
    big = b"\xff\xd8\xff" + b"\x00" * (10 * 1024 * 1024)
    r = post_scan(client, seeded, big, "image/jpeg")
    assert r.status_code == 413 and r.json()["detail"]["code"] == "file_too_large"


def test_audit_log_never_stores_the_upload(client, seeded, unlock):
    data = make_pdf(PDF_LINES)
    post_scan(client, seeded, data, "application/pdf")
    log = client.get("/ai/logs", params={"user_id": seeded}, headers=unlock(seeded)).json()[0]
    assert log["source"] == "prescription_scan"
    assert log["prompt_summary"].startswith("Prescription upload (application/pdf")
    dumped = str(log)
    assert base64.b64encode(data).decode()[:40] not in dumped and "%PDF" not in dumped


# ------------------------------------------------------------------ vision LLM (mocked)
@pytest.fixture
def fake_vision(monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test-key")

    def install(fn):
        monkeypatch.setattr(ai_agent, "_call_gemini_scan", fn)

    return install


def test_vision_output_is_cross_checked(client, seeded, fake_vision):
    def vision(_data, _mime, _conditions, _model=None):
        return LLMScanDraft(
            summary="Your doctor prescribed two medicines.",
            raw_text="Tab Glycomet 500mg 1-0-1 after food\nTab Telma 40mg 1-0-0",
            medications=[
                LLMDraftMedication(name="Metformin", dosage="500mg", scheduled_time="08:00", meal_instruction="After food", confidence=0.95),
                LLMDraftMedication(name="Metformin", dosage="500mg", scheduled_time="20:00", meal_instruction="After food", confidence=0.95),
                LLMDraftMedication(name="Telmisartan", dosage="80mg", scheduled_time="08:00", confidence=0.9),  # misread dose
                LLMDraftMedication(name="Zyxolol", dosage="5mg", scheduled_time="21:30", confidence=0.4),  # not on the paper
            ],
        )

    fake_vision(vision)
    before = med_count(client, seeded)
    plan = post_scan(client, seeded, PNG, "image/png").json()
    by = {(m["name"], m["scheduled_time"]): m for m in plan["proposed_medications"]}

    assert plan["ai_available"] is True
    clean = by[("Metformin", "08:00")]
    assert clean["needs_review"] is False and clean["in_safety_database"]
    assert clean["source_attribution"] == "Uploaded Prescription + Local Rule [DM-MET-01, DM-MET-02]"
    assert by[("Telmisartan", "08:00")]["needs_review"] is True  # 80 is not on the paper (40 is)
    assert by[("Telmisartan", "08:00")]["confidence"] <= 0.5
    ghost = by[("Zyxolol", "21:30")]
    assert ghost["needs_review"] and not ghost["in_safety_database"]
    assert "UNVERIFIED-01" in {w["rule_id"] for w in plan["warnings"]}
    assert med_count(client, seeded) == before


def test_vision_failure_falls_back_calmly(client, seeded, fake_vision):
    def broken(*_):
        raise TimeoutError("deadline")

    fake_vision(broken)
    plan = post_scan(client, seeded, make_pdf(PDF_LINES), "application/pdf").json()
    assert plan["ai_available"] is False and "busy" in plan["notice"]
    assert any(m["name"] == "Metformin" for m in plan["proposed_medications"])  # PDF text layer rescued it


def test_scan_plan_approval_reuses_caregiver_gate(client, seeded, unlock):
    plan = post_scan(client, seeded, make_pdf(PDF_LINES), "application/pdf").json()
    meds = [{"name": m["name"], "dosage": m["dosage"] or "500mg", "scheduled_time": m["scheduled_time"]} for m in plan["proposed_medications"]]
    url = f"/ai/approve-plan/{plan['plan_id']}"
    assert client.post(url, json={"medications": meds, "acknowledged_warnings": True}).status_code == 401
    r = client.post(url, json={"medications": meds, "acknowledged_warnings": True}, headers=unlock(seeded))
    assert r.status_code == 200 and len(r.json()["medications"]) == len(meds)


# ------------------------------------------------------------------ fallback parser: WHEN and HOW are separate
@pytest.mark.parametrize(
    "line,times,meal",
    [
        ("Tab Telma 40 mg morning before food", ["08:00"], "Before food"),
        ("Tab Glycomet 500 mg 1-0-1 after food", ["08:00", "20:00"], "After food"),
        ("Tab Glycomet 500 mg BD after meals", ["08:00", "20:00"], "After food"),
        ("Tab Atorva 10 mg 0-0-1", ["21:30"], None),
        ("Tab Thyronorm 50 mcg empty stomach", ["06:30"], "Take on an empty stomach"),
        ("Tab Glycomet 500 mg TDS with food", ["08:00", "14:00", "20:00"], "Take with food"),
    ],
)
def test_fallback_never_rewrites_food_instruction(line, times, meal):
    from app.services.safety_engine import get_engine

    draft = ai_agent.fallback_parse(line, get_engine(), "on the prescription")
    assert [m.scheduled_time for m in draft.medications] == times
    assert {m.meal_instruction for m in draft.medications} == {meal}


def test_audit_log_never_keeps_the_transcription(client, seeded, fake_vision, unlock):
    secret_line = "Patient: Kamla Devi, 68, HIV positive"

    def vision(_data, _mime, _conditions, _model=None):
        return LLMScanDraft(
            summary="One medicine.",
            raw_text=f"{secret_line}\nTab Glycomet 500mg 1-0-1 [unclear]",
            medications=[LLMDraftMedication(name="Metformin", dosage="500mg", scheduled_time="08:00", confidence=0.95)],
        )

    fake_vision(vision)
    plan = post_scan(client, seeded, PNG, "image/png").json()
    assert plan["proposed_medications"][0]["needs_review"] is False  # cross-check still used the transcription
    log = client.get("/ai/logs", params={"user_id": seeded}, headers=unlock(seeded)).json()[0]
    raw = log["llm_raw_json"]
    assert "raw_text" not in raw and "Kamla" not in str(log) and "HIV" not in str(log)
    assert raw["raw_text_chars"] == len(f"{secret_line}\nTab Glycomet 500mg 1-0-1 [unclear]") and raw["raw_text_unclear_marks"] == 1
