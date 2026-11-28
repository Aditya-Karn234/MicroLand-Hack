# AayuMitra Backend (FastAPI)

## Run locally

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate        # Windows (macOS/Linux: source .venv/bin/activate)
pip install -r requirements-dev.txt
cp .env.example .env          # optional: add GEMINI_API_KEY, DATABASE_URL
uvicorn app.main:app --reload
```

- API docs: http://localhost:8000/docs
- Without `DATABASE_URL` a local SQLite file (`aayumitra.db`) is used.
- Without `GEMINI_API_KEY` the AI helper uses the deterministic fallback parser (always marked "needs review").

## Tests

```bash
pytest -q
```

## Demo in 30 seconds

1. `POST /demo/seed` → creates "Dadaji" (Ramesh Sharma), caregiver PIN `1234`.
2. `GET /doses/today?user_id=...` → the home screen.
3. `POST /users/{id}/unlock {"pin":"1234"}` → caregiver token for edits / approvals.

## Endpoints

| Area | Endpoint | Lock |
| --- | --- | --- |
| Profile | `POST /users`, `GET /users/{id}`, `PATCH /users/{id}/preferences` | – |
| Profile | `PATCH /users/{id}` | Caregiver |
| Caregiver Lock | `POST /users/{id}/unlock` (PIN → 15-min token, 5 tries then 5-min lockout) | – |
| Medications | `GET /medications` (search / condition / slot filters), `GET /medications/refills`, `GET /medications/{id}` | – |
| Medications | `POST`, `PATCH /medications/{id}`, `DELETE /medications/{id}` (soft) | Caregiver |
| Doses | `GET /doses/today`, `POST /doses/taken`, `POST /doses/undo`, `POST /doses/snooze`, `GET /doses/missed`, `GET /doses/adherence` | – |
| Safety | `GET /safety/drug`, `POST /safety/check`, `POST /safety/symptom`, `GET /safety/rules` | – |
| AI | `POST /ai/plan-schedule`, `GET /ai/plans/{id}` | – |
| AI | `POST /ai/approve-plan/{id}`, `POST /ai/reject-plan/{id}`, `GET /ai/logs` | Caregiver |
| Demo | `POST /demo/seed`, `POST /demo/simulate-missed-dose` (only when `DEMO_MODE=true`) | – |

## Safety design

- `app/services/safety_engine.py` is 100% rule-based (`app/data/drug_safety.json`). It produces **every**
  warning; the LLM's output schema has no warnings field at all.
- Unknown drugs always get `UNVERIFIED-01`; nothing is guessed.
- LLM output is checked against the user's own words: dropped drugs are added back, invented names or
  changed doses are flagged `needs_review`, unsafe summaries/reasoning are replaced.
- AI endpoints only create *pending* proposals in `ai_action_logs`. Medicines are created only by
  `approve-plan` with a Caregiver Lock token and `acknowledged_warnings: true`.
- Taking a dose twice returns `409 already_taken`; snoozes are capped at 3; doses become `missed`
  60 minutes after their time.
- Times are local wall-clock times in `APP_TIMEZONE` (default `Asia/Kolkata`).
