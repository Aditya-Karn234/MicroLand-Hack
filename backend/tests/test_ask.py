"""Voice 'ask anything' fallback: grounded, guarded, read-only."""

import pytest

from app.config import get_settings
from app.schemas import AskDraft
from app.services import ask_agent


def ask(client, user_id, q):
    r = client.post("/ai/ask", json={"user_id": user_id, "question": q})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def fake_ask(monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test-key")
    calls = []

    def install(answer: str, needs_doctor: bool = False):
        def llm(question, context, model):
            calls.append({"question": question, "context": context, "model": model})
            return AskDraft(answer=answer, needs_doctor=needs_doctor)

        monkeypatch.setattr(ask_agent, "_call_gemini_ask", llm)
        return calls

    return install


def test_grounded_answer_passes(client, seeded, fake_ask):
    calls = fake_ask("Atorvastatin is your cholesterol medicine. You take it at bedtime.")
    r = ask(client, seeded, "Why do I take Atorvastatin?")
    assert r["source"] == "ai" and r["ai_available"] is True
    assert r["answer"].startswith("Atorvastatin is your cholesterol medicine")
    # The model only ever sees this patient's own data.
    ctx = calls[0]["context"]
    assert "Atorvastatin 10mg" in ctx and "Metformin 500mg" in ctx and "Conditions: BP, Diabetes" in ctx


def test_answer_telling_to_stop_is_replaced(client, seeded, fake_ask):
    fake_ask("You can stop Amlodipine if your BP is normal.")
    r = ask(client, seeded, "Is Amlodipine important?")
    assert r["answer"] == ask_agent.SAFE_DOCTOR_ANSWER and r["show_call_caregiver"] is True


def test_answer_introducing_new_medicine_is_replaced(client, seeded, fake_ask):
    fake_ask("For better sugar control people often take Glimepiride.")
    r = ask(client, seeded, "How can I control my sugar?")
    assert r["answer"] == ask_agent.SAFE_DOCTOR_ANSWER


def test_overlong_answer_is_replaced(client, seeded, fake_ask):
    fake_ask("word " * 100)
    assert ask(client, seeded, "Tell me about my day")["answer"] == ask_agent.SAFE_DOCTOR_ANSWER


def test_dose_change_question_never_reaches_llm(client, seeded, fake_ask):
    calls = fake_ask("anything")
    r = ask(client, seeded, "Can I double my metformin today?")
    assert r["source"] == "rules" and "cannot change or stop" in r["answer"]
    assert calls == []


def test_emergency_never_reaches_llm(client, seeded, fake_ask):
    calls = fake_ask("anything")
    r = ask(client, seeded, "I have chest pain")
    assert r["source"] == "rules" and "108" in r["answer"] and r["show_call_caregiver"]
    assert calls == []


def test_llm_failure_is_calm(client, seeded, monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test-key")

    def broken(*_):
        raise TimeoutError("deadline")

    monkeypatch.setattr(ask_agent, "_call_gemini_ask", broken)
    r = ask(client, seeded, "Why do I take Atorvastatin?")
    assert r["ai_available"] is False and "try again" in r["answer"]


def test_no_key_gives_simple_help(client, seeded):
    r = ask(client, seeded, "Why do I take Atorvastatin?")
    assert r["ai_available"] is False and "next medicine" in r["answer"]


def test_ask_is_read_only_and_audited(client, seeded, fake_ask, unlock):
    fake_ask("Metformin is for your sugar.")
    before = len(client.get("/medications", params={"user_id": seeded}).json())
    ask(client, seeded, "Metformin kis liye hai?")
    assert len(client.get("/medications", params={"user_id": seeded}).json()) == before
    log = client.get("/ai/logs", params={"user_id": seeded}, headers=unlock(seeded)).json()[0]
    assert log["source"] == "voice_question" and log["proposal_json"]["answer"] == "Metformin is for your sugar."
