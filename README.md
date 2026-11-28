# AayuMitra — Medicine Companion for Elders

<p align="center"><img src="frontend/public/logo.svg" width="140" alt="AayuMitra logo"></p>

AayuMitra helps older adults (65+) take the right medicine at the right time, and helps their
caregivers stay in control. It is a **web app and an Android app built from one React codebase**,
backed by a **FastAPI server with a deterministic safety engine**.

- **For the senior:** big, calm "Today's Pills" cards, *I Took This* / *Snooze 15m*, read-aloud,
  tap-to-speak questions ("Did I take my morning pill?"), loud alarms that ring even offline.
- **For the caregiver (PIN / fingerprint lock):** add medicines by typing, describing them to the AI
  helper, or scanning the prescription; refill countdown, 7-day adherence, missed-dose alerts.
- **Safety first:** the AI only *drafts*. Every warning comes from a rule-based safety engine, and
  nothing is saved until a caregiver reviews and approves it.

Design references: [`design-refs/`](design-refs/) · Full product spec: [`CLAUDE.md`](CLAUDE.md)

---

## How it fits together

```
 Senior / caregiver
        │
 ┌──────▼─────────────────────────────┐        ┌──────────────────────────────────────┐
 │ frontend/  React + Vite + Tailwind │  HTTPS │ backend/  FastAPI + Postgres          │
 │  • web app (desktop + mobile)      ├───────►│  • doses, medications, caregiver lock │
 │  • Android app via Capacitor       │  JSON  │  • safety_engine.py  (rules, no AI)   │
 │    alarms, voice, fingerprint,     │        │  • ai_agent.py  (Gemini drafts only,  │
 │    camera, offline cache           │        │    checked by the safety engine)      │
 └────────────────────────────────────┘        └──────────────────────────────────────┘
```

| Folder | What's inside | Details |
| --- | --- | --- |
| [`backend/`](backend/) | FastAPI API, SQLAlchemy models, safety engine + rule table, Gemini agent, 73 tests | [backend/README.md](backend/README.md) |
| [`frontend/`](frontend/) | React app (web), Capacitor Android project in `frontend/android/` | [frontend/README.md](frontend/README.md) |
| [`docker-compose.yml`](docker-compose.yml) | Postgres + API for local use | — |
| [`render.yaml`](render.yaml) | One-click backend deploy to Render | — |

---

## Run it locally (about 5 minutes)

**You need:** Docker Desktop, Node.js 20+, and (optional) a Gemini API key.

```bash
git clone https://github.com/Aditya-Karn234/MicroLand-Hack.git
cd MicroLand-Hack

# 1) Backend + database
cp backend/.env.example backend/.env      # optional: paste GEMINI_API_KEY=... inside
docker compose up --build -d              # API docs: http://localhost:8000/docs

# 2) Web app
cd frontend
npm install
cp .env.example .env                      # VITE_API_URL=http://localhost:8000
npm run dev                               # http://localhost:5174
```

Open http://localhost:5174 → **Try the Demo (Dadaji)**. Caregiver PIN: **1234**.

> No Gemini key? Everything still works: the AI helper falls back to a rule-based reader
> (always marked "please check"), and prescription PDFs are read from their text layer.

### Android app

Needs **JDK 21** and the **Android SDK** (Android Studio includes both).

```bash
cd frontend
cp .env.android.example .env.android      # VITE_API_URL = backend reachable from the phone
npm run android:sync                      # build web assets + copy into android/
npm run android:open                      # open in Android Studio → Run
# or: npm run android:apk  → android/app/build/outputs/apk/debug/app-debug.apk
```

Testing on a phone over USB without any network setup:

```bash
adb reverse tcp:8000 tcp:8000             # phone's localhost:8000 → your PC
# and set VITE_API_URL=http://localhost:8000 in .env.android
```

---

## 2-minute demo script

1. **Try the Demo** → Dadaji's day: one dose taken, one due, one missed (with a missed-dose banner).
2. Tap the **mic** → ask *"Did I already take my morning pill?"* or *"What is my next medicine?"*
3. **Caregiver** → PIN 1234 → **Demo Controls → Test Alert (5 sec)** → lock the phone → chime +
   lock-screen **I Took This / Snooze 15m**.
4. **Ask AI Helper** → *"Telma 40 morning before food, Glycomet 500 twice a day, Brufen for knee pain"*
   → editable plan + **Ask Doctor / Pharmacist** warnings (BP medicine + painkiller) → approve with PIN.
5. **Caregiver → Scan / Upload Prescription** → photo or PDF → "Hard to read" fields highlighted
   → nothing is saved until approved.

---

## Safety design (why the AI can't hurt anyone)

1. **The AI drafts, code decides.** Gemini only extracts medicine names, doses and times. Its output
   schema has *no* field for warnings.
2. **Deterministic safety engine** ([`safety_engine.py`](backend/app/services/safety_engine.py) +
   [`drug_safety.json`](backend/app/data/drug_safety.json)): ~40 common Indian BP / diabetes / heart
   medicines incl. brand names, interactions, duplicate therapy, over-65 cautions, condition rules.
   Same input → same warnings, every time.
3. **Unknown drug → never guessed:** always flagged *"Unverified Medication — ask your doctor or pharmacist"*.
4. **Cross-checks:** names or doses the AI invented, changed or dropped are flagged for review;
   doses without a unit are flagged; "stop / double my dose" questions get a scope warning.
5. **Human-in-the-loop:** AI plans and scans are *pending* until a caregiver unlocks, reads the
   warnings, ticks the checkbox and approves. Every AI interaction is in an audit log.
6. **Privacy:** prescription photos are processed in memory and never stored.

---

## Accessibility (built for 65+)

Atkinson Hyperlegible font · 56 px buttons · Large Text (+25 %) · light/dark "Warm Clinical Trust"
palette · status always colour **+ icon + text** · no truncated text · no auto-dismissing alerts ·
read-aloud at 0.85× speed · nothing hidden under the Android system bars.

---

## Configuration

| File | Key settings |
| --- | --- |
| `backend/.env` (from `.env.example`) | `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash`), `GEMINI_FAST_MODEL`, `JWT_SECRET`, `DATABASE_URL`, `DEMO_MODE` |
| `frontend/.env` | `VITE_API_URL` for the web app |
| `frontend/.env.android` | `VITE_API_URL` baked into the Android app |

Secrets (`.env` files) are git-ignored — never commit them.

## Tests

```bash
cd backend && python -m venv .venv && .venv/Scripts/activate   # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt && pytest -q                # 73 tests
cd ../frontend && npm run build                                 # type-check + build
```

## Status & known limits

- Tested: backend (73 tests), web app at 320 / 360 / 1280 px, Android on a Samsung Galaxy A14
  (Android 15): alarms, lock-screen snooze, fingerprint, voice, offline sync, safe areas.
- Gemini free-tier quotas are small; the app falls back gracefully when exhausted.
- Android shows lock-screen notification text only if the phone allows it ("show content").
- The drug rule table is a curated hackathon set and should be reviewed by a pharmacist before real use.
- *This app helps organise a schedule. It is not a doctor. Always follow your prescription.*
