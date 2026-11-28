"""Proves the safety engine is deterministic and never relies on an LLM."""

import pytest

from app.services.safety_engine import ASK_PREFIX, get_engine


@pytest.fixture(scope="module")
def engine():
    return get_engine()


def ids(warnings):
    return {w.rule_id for w in warnings}


# ------------------------------------------------------------------ data integrity
def test_rule_table_is_well_formed(engine):
    seen = set()
    for key, drug in engine.drugs.items():
        assert {"display_name", "class", "meal_instruction", "rules"} <= drug.keys(), key
        assert drug["class"] in engine.class_labels, f"{key}: unknown class {drug['class']}"
        for r in drug["rules"]:
            assert r["severity"] in {"high", "medium", "info"}
            assert r["rule_id"] not in seen, f"duplicate rule id {r['rule_id']}"
            seen.add(r["rule_id"])
    for group, classes in engine.groups.items():
        assert classes <= engine.class_labels.keys(), group
    for r in engine.data["interaction_rules"]:
        assert r["rule_id"] not in seen
        seen.add(r["rule_id"])


# ------------------------------------------------------------------ name resolution
@pytest.mark.parametrize(
    "raw,expected",
    [
        ("Metformin 500mg", "metformin"),
        ("Tab. Glycomet 500 mg", "metformin"),
        ("METFORMIN", "metformin"),
        ("Telma 40", "telmisartan"),
        ("Ecosprin 75", "aspirin"),
        ("Brufen 400", "ibuprofen"),
        ("Dolo 650", "paracetamol"),
        ("Thyronorm 50 mcg", "levothyroxine"),
        ("Shelcal 500", "calcium carbonate"),
        ("Zyxolinamide 10mg", None),
        ("", None),
    ],
)
def test_resolve_generic_and_indian_brand_names(engine, raw, expected):
    assert engine.resolve(raw) == expected


# ------------------------------------------------------------------ core guarantees
def test_known_drug_gets_its_precaution(engine):
    w = engine.evaluate(["Metformin 500mg"])
    assert "DM-MET-01" in ids(w)
    assert "UNVERIFIED-01" not in ids(w)


def test_bp_plus_nsaid_interaction_fires(engine):
    w = engine.evaluate(["Amlodipine 5mg", "Ibuprofen 400mg"])
    hit = [x for x in w if x.rule_id == "BP-NSAID-01"]
    assert len(hit) == 1
    assert hit[0].severity == "high"
    assert hit[0].related_medications == ["Amlodipine", "Ibuprofen"]


def test_interaction_fires_via_brand_names(engine):
    assert "BP-NSAID-01" in ids(engine.evaluate(["Telma 40", "Combiflam"]))


def test_unknown_drug_is_flagged_never_guessed(engine):
    w = engine.evaluate(["Zyxolinamide 10mg", "Ibuprofen"])
    unverified = [x for x in w if x.rule_id == "UNVERIFIED-01"]
    assert len(unverified) == 1
    assert unverified[0].related_medications == ["Zyxolinamide 10mg"]
    assert "not in our local safety database" in unverified[0].detail.lower()
    assert "doctor or pharmacist" in unverified[0].detail.lower()
    # No interaction is invented for the unknown drug.
    assert all("Zyxolinamide 10mg" not in x.related_medications for x in w if x.rule_id != "UNVERIFIED-01")


def test_output_is_deterministic_and_order_independent(engine):
    a = engine.evaluate(["Ibuprofen", "Amlodipine", "Mystery pill", "Metformin"], ["BP"], "can I stop it?")
    b = engine.evaluate(["Metformin", "Mystery pill", "Amlodipine", "Ibuprofen"], ["BP"], "can I stop it?")
    assert [w.model_dump() for w in a] == [w.model_dump() for w in b]
    assert [w.model_dump() for w in a] == [w.model_dump() for w in engine.evaluate(
        ["Ibuprofen", "Amlodipine", "Mystery pill", "Metformin"], ["BP"], "can I stop it?")]


def test_warnings_sorted_high_first(engine):
    w = engine.evaluate(["Amlodipine", "Ibuprofen"])
    order = {"high": 0, "medium": 1, "info": 2}
    assert [order[x.severity] for x in w] == sorted(order[x.severity] for x in w)


def test_every_warning_is_an_ask_doctor_prompt(engine):
    w = engine.evaluate(["Amlodipine", "Ibuprofen", "Warfarin", "Aspirin", "Unknownium"], ["BP", "Kidney"], "should I double my dose")
    assert w
    assert all(x.title.startswith(ASK_PREFIX) for x in w)
    assert all(x.source == "deterministic_safety_engine" for x in w)


def test_duplicate_class_but_not_same_drug_twice(engine):
    assert "DUP-CLASS-01" in ids(engine.evaluate(["Telmisartan", "Losartan"]))
    # Metformin morning + evening is one drug, not a duplicate.
    assert "DUP-CLASS-01" not in ids(engine.evaluate(["Metformin", "Glycomet"]))


def test_condition_rule_fires_without_bp_drug(engine):
    assert "COND-BP-NSAID-01" in ids(engine.evaluate(["Ibuprofen"], ["High Blood Pressure"]))
    assert "COND-BP-NSAID-01" not in ids(engine.evaluate(["Ibuprofen"], []))


@pytest.mark.parametrize(
    "meds,rule",
    [
        (["Telmisartan", "Spironolactone"], "K-RAAS-01"),
        (["Ramipril", "Losartan"], "RAAS-DUAL-01"),
        (["Warfarin", "Aspirin"], "BLEED-DUAL-01"),
        (["Clopidogrel", "Ibuprofen"], "BLEED-NSAID-01"),
        (["Clopidogrel", "Omeprazole"], "CLO-PPI-01"),
        (["Levothyroxine", "Shelcal"], "TH-MIN-01"),
        (["Glimepiride", "Metoprolol"], "DM-BB-01"),
        (["Alprazolam", "Zolpidem"], "CNS-FALL-01"),
        (["Glimepiride"], "GER-BEERS-01"),
    ],
)
def test_interaction_and_geriatric_rules(engine, meds, rule):
    assert rule in ids(engine.evaluate(meds))


def test_scope_boundary_on_dose_change_requests(engine):
    assert "SCOPE-01" in ids(engine.evaluate(["Metformin"], user_text="Can I stop my metformin?"))
    assert "SCOPE-01" in ids(engine.evaluate(["Metformin"], user_text="should I increase the dose"))
    assert "SCOPE-01" not in ids(engine.evaluate(["Metformin"], user_text="make a simple schedule"))


def test_find_drugs_in_free_text(engine):
    text = "I have BP and diabetes. Telma 40 in the morning, Glycomet 500 after breakfast, atorva at night."
    assert engine.find_drugs_in_text(text) == ["telmisartan", "metformin", "atorvastatin"]


def test_symptom_guidance(engine):
    dizzy = engine.symptom_guidance("I feel dizzy after my BP medicine", ["Amlodipine"])
    assert dizzy[0].rule_id == "SX-DIZZY-01" and dizzy[0].show_call_caregiver
    emergency = engine.symptom_guidance("dizzy and chest pain", ["Amlodipine"])
    assert emergency[0].emergency is True
    unknown = engine.symptom_guidance("my toe itches", ["Amlodipine"])
    assert unknown[0].rule_id == "SX-GENERIC-01"
