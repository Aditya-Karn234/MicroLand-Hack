"""Deterministic medication safety engine.

100% rule-based: reads app/data/drug_safety.json and never calls an LLM. Every AI proposal,
manual medication edit and approval passes through `SafetyEngine.evaluate`, so a warning
fires even if the LLM "forgot" it. Unknown drugs are never guessed about: they get the
UNVERIFIED-01 warning instead.

Output is deterministic: same inputs -> same warnings in the same order.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from app.schemas import DrugInfo, SafetyWarning, SymptomGuidance

DATA_PATH = Path(__file__).resolve().parent.parent / "data" / "drug_safety.json"

ASK_PREFIX = "Ask Doctor / Pharmacist: "
SEVERITY_ORDER = {"high": 0, "medium": 1, "info": 2}

# Words that are part of how people write a medicine, not its name.
_NOISE_WORDS = {
    "tab", "tabs", "tablet", "tablets", "cap", "caps", "capsule", "capsules", "pill", "pills",
    "mg", "mcg", "g", "ml", "iu", "unit", "units", "od", "bd", "tds", "hs", "once", "twice",
    "daily", "a", "day", "my", "the", "of", "and",
}
_DOSE_RE = re.compile(r"\b\d+(\.\d+)?\s*(mg|mcg|g|ml|iu|units?)\b")
_PAREN_RE = re.compile(r"\([^)]*\)")
_NON_WORD_RE = re.compile(r"[^a-z0-9+ ]+")

_CONDITION_SYNONYMS = {
    "BP": {"bp", "blood pressure", "hypertension", "high bp", "high blood pressure", "htn"},
    "Diabetes": {"diabetes", "sugar", "dm", "type 2 diabetes", "t2dm", "madhumeh"},
    "Kidney": {"kidney", "ckd", "renal", "kidney disease", "chronic kidney disease"},
    "Heart": {"heart", "cardiac", "heart disease", "cad", "heart failure"},
}

_SCOPE_RE = re.compile(
    r"\b(stop|stopping|quit|discontinue|increase|decrease|reduce|double|half|halve|skip|"
    r"change (my |the )?dose|more (pills|tablets)|diagnos\w*|do i have|what disease)\b",
    re.IGNORECASE,
)


def normalize_condition(value: str) -> str | None:
    v = value.strip().lower()
    for canonical, synonyms in _CONDITION_SYNONYMS.items():
        if v == canonical.lower() or v in synonyms:
            return canonical
    return None


class SafetyEngine:
    def __init__(self, data: dict):
        self.data = data
        self.drugs: dict[str, dict] = data["drugs"]
        self.class_labels: dict[str, str] = data["class_labels"]
        self.groups: dict[str, set[str]] = {k: set(v) for k, v in data["class_groups"].items()}
        self._alias_index: dict[str, str] = {}
        for canonical, entry in self.drugs.items():
            for alias in [canonical, entry["display_name"], *entry.get("aliases", [])]:
                self._alias_index[self._clean(alias)] = canonical

    # ------------------------------------------------------------ name resolution
    @staticmethod
    def _clean(name: str) -> str:
        s = name.lower()
        s = _PAREN_RE.sub(" ", s)
        s = _DOSE_RE.sub(" ", s)
        s = _NON_WORD_RE.sub(" ", s)
        return " ".join(s.split())

    def resolve(self, name: str) -> str | None:
        """Map a free-text medicine name / brand to a canonical drug key, or None if unknown."""
        cleaned = self._clean(name)
        if not cleaned:
            return None
        if cleaned in self._alias_index:
            return self._alias_index[cleaned]
        tokens = [t for t in cleaned.split() if t not in _NOISE_WORDS and not t.isdigit()]
        # Longest phrase first, so "calcium carbonate" wins over "calcium".
        for size in range(len(tokens), 0, -1):
            for start in range(0, len(tokens) - size + 1):
                phrase = " ".join(tokens[start:start + size])
                if phrase in self._alias_index:
                    return self._alias_index[phrase]
        return None

    def drug_class(self, canonical: str) -> str:
        return self.drugs[canonical]["class"]

    def display_name(self, canonical: str) -> str:
        return self.drugs[canonical]["display_name"]

    def _matches(self, canonical: str, term: dict) -> bool:
        cls = self.drug_class(canonical)
        if "drug" in term:
            return canonical == term["drug"]
        if "class" in term:
            return cls == term["class"]
        if "group" in term:
            return cls in self.groups.get(term["group"], set())
        return False

    @staticmethod
    def _warning(rule: dict, related: list[str], **fmt: str) -> SafetyWarning:
        return SafetyWarning(
            rule_id=rule["rule_id"],
            severity=rule["severity"],
            title=ASK_PREFIX + rule["title"],
            detail=rule["detail"].format(**fmt) if fmt else rule["detail"],
            related_medications=sorted(set(related)),
        )

    # ------------------------------------------------------------ main entry point
    def evaluate(
        self,
        medication_names: list[str],
        conditions: list[str] | None = None,
        user_text: str | None = None,
    ) -> list[SafetyWarning]:
        known: dict[str, str] = {}  # canonical -> display name
        unknown: dict[str, str] = {}  # cleaned -> original
        for raw in medication_names:
            if not raw or not raw.strip():
                continue
            canonical = self.resolve(raw)
            if canonical:
                known.setdefault(canonical, self.display_name(canonical))
            else:
                unknown.setdefault(self._clean(raw) or raw.strip().lower(), raw.strip())

        out: list[SafetyWarning] = []

        # 1. Fail-safe: never guess about drugs we don't know.
        rule = self.data["unverified_rule"]
        for original in unknown.values():
            out.append(self._warning(rule, [original], drug=original))

        # 2. Per-drug precautions.
        for canonical, display in known.items():
            for r in self.drugs[canonical].get("rules", []):
                out.append(self._warning(r, [display]))

        # 3. Geriatric (Beers-style) caution.
        rule = self.data["geriatric_rule"]
        for canonical, display in known.items():
            if self.drugs[canonical].get("beers"):
                out.append(self._warning(rule, [display], drug=display))

        # 4. Duplicate therapy: two different drugs of the same class.
        by_class: dict[str, list[str]] = {}
        for canonical in known:
            by_class.setdefault(self.drug_class(canonical), []).append(canonical)
        rule = self.data["duplicate_rule"]
        for cls, members in sorted(by_class.items()):
            if len(members) >= 2:
                names = [known[m] for m in members]
                out.append(
                    self._warning(rule, names, drugs=" and ".join(sorted(names)), label=self.class_labels.get(cls, cls))
                )

        # 5. Pairwise / class interaction rules.
        for r in self.data["interaction_rules"]:
            matched_per_term = [[c for c in known if self._matches(c, term)] for term in r["when_all"]]
            if all(matched_per_term):
                involved = {c for group in matched_per_term for c in group}
                if len(involved) >= 2:
                    out.append(self._warning(r, [known[c] for c in involved]))

        # 6. "Too many of a kind" rules (e.g. several sedatives -> falls).
        for r in self.data["count_rules"]:
            members = [c for c in known if self._matches(c, {"group": r["group"]})]
            if len(members) >= r["min_distinct"]:
                out.append(self._warning(r, [known[c] for c in members]))

        # 7. Patient-condition rules (e.g. BP patient + NSAID even without a BP drug listed).
        patient_conditions = {normalize_condition(c) for c in (conditions or [])} - {None}
        for r in self.data["condition_rules"]:
            if r["condition"] in patient_conditions:
                members = [c for c in known if self._matches(c, r["when"])]
                if members:
                    out.append(self._warning(r, [known[c] for c in members]))

        # 8. Clinical scope boundary: the assistant never changes doses.
        if user_text and _SCOPE_RE.search(user_text):
            out.append(self._warning(self.data["scope_rule"], []))

        return self._dedupe_sort(out)

    @staticmethod
    def _dedupe_sort(warnings: list[SafetyWarning]) -> list[SafetyWarning]:
        seen: set[tuple[str, tuple[str, ...]]] = set()
        unique = []
        for w in warnings:
            key = (w.rule_id, tuple(w.related_medications))
            if key not in seen:
                seen.add(key)
                unique.append(w)
        return sorted(unique, key=lambda w: (SEVERITY_ORDER[w.severity], w.rule_id, w.related_medications))

    # ------------------------------------------------------------ helpers for UI / voice
    def drug_info(self, name: str) -> DrugInfo:
        canonical = self.resolve(name)
        if not canonical:
            return DrugInfo(query=name, in_safety_database=False, warnings=self.evaluate([name]))
        entry = self.drugs[canonical]
        cls = entry["class"]
        return DrugInfo(
            query=name,
            in_safety_database=True,
            canonical_name=canonical,
            display_name=entry["display_name"],
            drug_class=cls,
            class_label=self.class_labels.get(cls),
            condition_tag=entry.get("condition_tag"),
            meal_instruction=entry.get("meal_instruction"),
            warnings=self.evaluate([name]),
        )

    def precautions_text(self, name: str) -> str | None:
        """Plain text stored on a medication for offline read-aloud."""
        canonical = self.resolve(name)
        if not canonical:
            return None
        details = [r["detail"] for r in self.drugs[canonical].get("rules", [])]
        return " ".join(details) or None

    def default_meal_instruction(self, name: str) -> str | None:
        canonical = self.resolve(name)
        return self.drugs[canonical].get("meal_instruction") if canonical else None

    def default_condition_tag(self, name: str) -> str | None:
        canonical = self.resolve(name)
        return self.drugs[canonical].get("condition_tag") if canonical else None

    def default_time(self, name: str) -> str | None:
        canonical = self.resolve(name)
        return self.drugs[canonical].get("default_time") if canonical else None

    def find_drugs_in_text(self, text: str) -> list[str]:
        """Deterministic extraction of known drug names / brands from free text (LLM fallback)."""
        cleaned = f" {self._clean(text)} "
        found: dict[int, str] = {}
        # Longest aliases first so multi-word names win.
        for alias in sorted(self._alias_index, key=len, reverse=True):
            idx = cleaned.find(f" {alias} ")
            if idx != -1:
                canonical = self._alias_index[alias]
                if canonical not in found.values():
                    found[idx] = canonical
        return [found[i] for i in sorted(found)]

    def symptom_guidance(self, text: str, medication_names: list[str]) -> list[SymptomGuidance]:
        lowered = text.lower()
        meds = [c for c in (self.resolve(n) for n in medication_names) if c]
        results: list[SymptomGuidance] = []
        for r in self.data["symptom_guidance"]:
            if not any(k in lowered for k in r["keywords"]):
                continue
            filters = [{"group": g} for g in r.get("groups", [])] + [{"class": c} for c in r.get("classes", [])]
            if filters and not any(self._matches(m, f) for m in meds for f in filters):
                continue
            results.append(
                SymptomGuidance(
                    rule_id=r["rule_id"],
                    text=r["text"],
                    show_call_caregiver=r.get("show_call_caregiver", True),
                    emergency=r.get("emergency", False),
                )
            )
        if not results:
            results.append(
                SymptomGuidance(
                    rule_id="SX-GENERIC-01",
                    text="I can't safely answer that. If you feel unwell, please call your doctor or caregiver.",
                    show_call_caregiver=True,
                )
            )
        # Emergencies first.
        return sorted(results, key=lambda g: (not g.emergency, g.rule_id))


@lru_cache
def get_engine() -> SafetyEngine:
    with DATA_PATH.open(encoding="utf-8") as f:
        return SafetyEngine(json.load(f))
