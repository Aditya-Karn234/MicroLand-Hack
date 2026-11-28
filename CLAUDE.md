# CLAUDE.md — AayuMitra: Medicine Companion for Elderly (Hybrid Mobile + Web)

## 1. Core Philosophy: Demographic-First & Safety-First

This is a **24-hour hackathon build** for **AayuMitra**, a **Medicine Companion for Elderly (Adherence + Safety)** application. Because this is a **medical adherence application for older adults ($\ge 65$ years)** and **LLMs are probabilistic black boxes**, every architectural and UI decision MUST follow two non-negotiable pillars:

### Pillar A: Put the Elderly Demographic at the Center of Everything

Design every screen around the real physical, sensory, and cognitive realities of older adults:

* **Vision & Contrast:** Assume presbyopia, cataracts, or reduced contrast sensitivity. Use minimum `18px` body text (`22px–24px` in Large Text mode), WCAG AAA contrast ($\ge 7:1$ where possible), and **never rely on color alone** (always pair color with an icon + clear text label like `Taken`, `Due Now`, `Missed`).

* **Motor Control & Tremors:** Assume arthritis or shaky hands. Every interactive element MUST have a minimum tap target of `56px x 56px` with generous spacing (`16px+` gap) to prevent accidental mis-taps. **Zero swipe-only gestures, zero hover-only menus, zero double-tap requirements, zero hold-to-talk mic buttons.**

* **Cognitive Load & Memory:** Follow a **"One Primary Action Per Screen"** mindset. Avoid dense SaaS sidebars, complex data tables, medical jargon, or cluttered charts on default screens. Use plain, warm, reassuring language (5th–6th grade reading level).

* **Fear of Making Mistakes & Double-Dosing Prevention:** Seniors often abandon apps out of fear of "breaking something" or accidentally taking a pill twice. Provide **forgiving Undo buttons** (e.g., *"Marked taken by mistake? Undo"*), **no auto-dismissing alerts**, voice checks for *"Did I already take my morning pill?"*, and lock all destructive/edit actions behind the **Caregiver Lock**.

* **Multimodal Support:** Typing is hard on mobile screens for seniors. Support **Tap-to-Speak Voice Input** and **Read-Aloud (Text-to-Speech)** on every daily card, notification summary, and AI explanation.

* **Progressive Disclosure (Dual-Persona Split):**

  1. **Default View (Both Mobile & Web — Senior-First):** Ultra-simple daily pill tracker (`Today's Pills`), pill visual identifiers, `Listen (Read Aloud)`, `Speak to AayuMitra` voice button, offline schedule, and one-tap `Call Caregiver`.

  2. **Caregiver Mode (Behind Caregiver Lock on Mobile & Web):** Prescription scanning/uploading, manual medication add/edit/delete, search/filter, adherence summary, refill countdowns, and missed-dose escalations.

### Pillar B: Taming the AI Black Box (Deterministic Safety-First Architecture)

**Never trust an LLM alone with medical safety.** Treat the LLM strictly as a *language parser and plain-text drafter*, wrapped inside deterministic code guardrails:

1. **Neuro-Symbolic / Guardrail-First Pipeline:**

   * Step 1 (LLM): Extracts structured medication names, dosages, and draft timing from user voice/text or prescription images.

   * Step 2 (**Deterministic Python Safety Engine**): Independently inspects every extracted drug against a curated, rule-based `drug_safety.json` lookup table. **Even if the LLM forgets a warning, the deterministic engine MUST inject it.**

   * Step 3 (**Fail-Safe Unknown Drug Policy**): If a medication is NOT found in `drug_safety.json`, the system MUST NOT guess interactions. It MUST inject an explicit warning: *"Unverified Medication — Not in our local safety database. Please confirm schedule and interactions with your doctor or pharmacist."*

2. **Strict Clinical Scope Boundaries:**

   * The AI MUST NEVER diagnose conditions, recommend stopping/starting a drug, or change a prescribed dosage.

   * Every warning MUST be phrased as an actionable **"Ask Doctor / Pharmacist"** prompt.

   * Every AI screen MUST display a persistent, plain-language disclaimer: *"This assistant helps organize your schedule. It is not a doctor. Always follow your prescription."*

3. **Explainability & Source Attribution ("Why" + "Where From"):**

   * Every proposed schedule item and warning MUST tell the user **why** it is suggested and **what source** triggered it (e.g., `Source: Local Safety Rule [BP-NSAID-01]` or `Source: Uploaded Prescription`).

4. **Mandatory Human-in-the-Loop + Caregiver Gate:**

   * The AI is **strictly read-only** with respect to the core `medications` database. It can only create a `pending` proposal.

   * Nothing is saved or scheduled as a reminder until a human reviews editable fields, reads the warnings, passes the **Biometric/PIN Caregiver Lock**, and explicitly clicks **"Approve & Set Reminders"**.

5. **Full Auditability:**

   * Log every AI interaction (`raw_input`, `llm_raw_output`, `deterministic_rules_triggered`, `human_edits`, and `approval_status`) in `ai_action_logs`.

## 2. Best-Suited Tech Stack (24-Hour Optimal)

**Core Architectural Mandate:** Build **one** React web codebase that powers both the standalone Web App and the embedded WebView inside the Capacitor Android Native Shell.

| Layer | Selected Technology | Rationale |
| ----- | ----- | ----- |
| **Frontend (Web + WebView)** | **React 18+ (Vite) + TypeScript + Tailwind CSS + Lucide Icons** | Single responsive UI for both desktop web and mobile WebView. Fast HMR, clean Light/Dark mode (`class` strategy), fluid responsive breakpoints, and Large Text scaling. |
| **Native Mobile Shell** | **Capacitor (Ionic) + Android SDK** | Wraps the Vite `dist/` bundle into a native Android `.apk` with drop-in plugins for Biometrics, Exact Local Notifications + Custom Sound + Snooze Actions, Offline Preferences/Storage, Speech Recognition/TTS, and Camera. |
| **Backend API** | **Python 3.11+ with FastAPI + Pydantic v2** | Rapid REST API development, automatic OpenAPI `/docs`, and strict Pydantic schema enforcement for structured AI outputs and deterministic safety validation. |
| **Database** | **PostgreSQL (Supabase or Render) + SQLAlchemy** | Reliable relational store for users, medications, dose logs, refill tracking, and AI audit logs. Use SQLite fallback only for local unit tests if `DATABASE_URL` is unset. |
| **Agentic AI & Vision** | **Google Gemini API (`gemini-2.5-flash`)** *(or OpenAI `gpt-4o-mini`)* | Fast structured JSON outputs, native tool calling, and multimodal vision for parsing printed prescription images/PDFs without fragile OCR pipelines. |
| **Hosting & VCS** | **Vercel (Frontend Web) + Render / GCP Cloud Run (FastAPI + Postgres)** | HTTPS out of the box (required for mobile WebView APIs and notifications). All code committed to a public GitHub repo under a folder with the team name. |

## 3. Visual Design System, Branding & UI Architecture (AayuMitra)

### 3.1 Brand Identity & Visual References

* **App Name:** `AayuMitra`

* **Logo Asset:** `frontend/public/logo.svg` (Modern Minimalist circular emblem featuring an elderly Indian couple inside a teal + coral ring with a heart-plus badge).

* **Design References:** Always inspect `design-refs/mobile-ui.png` and `design-refs/web-ui.png` (when present) before styling components. *(Note: Use the brand name `AayuMitra` in all headers and voice prompts regardless of placeholder labels in reference mockups.)*

* **Anti-Vibe-Coding Rules:** Build a calm, real-world clinical product. **Strictly NO neon glows, NO glassmorphism/frosted blur overlays, NO decorative background gradients, NO floating particles, and NO dense SaaS sidebars on default screens.** Use crisp flat surfaces, clear borders, generous whitespace, and purposeful elevation.

### 3.2 "Warm Clinical Trust" Color Palette (Light & Dark Mode)

Avoid pure `#FFFFFF` page backgrounds and pure `#000000` dark backgrounds to reduce halation/glare for aging eyes:

| Token Role | Light Mode (Default) | Dark Mode | Usage |
| ----- | ----- | ----- | ----- |
| **App Background** | `#F8FAF9` (Warm Off-White) | `#111827` (Deep Slate) | Main viewport canvas |
| **Card Surface** | `#FFFFFF` (Crisp White) | `#1F2937` (Soft Charcoal) | Medication cards, quick help card, modals |
| **Primary Text** | `#111827` (Near-Black) | `#F9FAFB` (Soft White) | Headings, medicine names, primary labels |
| **Secondary Text** | `#374151` (Dark Gray) | `#D1D5DB` (Light Gray) | Dosages, timestamps, meal instructions |
| **Primary Action** | `#0F766E` (Deep Teal) | `#2DD4BF` (Bright Teal) | `I Took This`, `Speak to AayuMitra`, `Approve`, active tab |
| **Primary Action Text** | `#FFFFFF` | `#042F2E` (Deep Dark Teal) | High-contrast button text on primary buttons |
| **Card Borders** | `#CBD5E1` (Clear Slate) | `#374151` (Muted Slate) | Clear boundaries around cards and secondary buttons |

#### Semantic Status Colors (ALWAYS Pair with Icon + Text Label)

* **Taken / Completed:** `#15803D` (light) / `#4ADE80` (dark) + Checkmark icon + `Taken` badge.

* **Due Now / Action Needed:** `#B45309` (light) / `#FBBF24` (dark) + Clock icon + `Due Now` badge + warm amber card highlight border.

* **Missed Dose / Urgent:** `#B91C1C` (light) / `#F87171` (dark) + Alert triangle icon + `Missed` badge.

* **AI "Ask Doctor / Pharmacist" Warning:** Light mode `#FEF3C7` background, `#92400E` text, thick `4px` `#D97706` left border. Dark mode `#451A03` background, `#FDE68A` text, `#F59E0B` left border.

### 3.3 Dynamic Typography, Screen-Size Scaling & Zero-Truncation Rules

Elderly users frequently enable **OS-level Large Font / Display Scaling** on their phones in addition to using the app's `Aa` toggle. Truncating a medicine name or dosage (e.g., `Metform... 50...`) is a **patient safety hazard**.

* **Font Family:** Load **Atkinson Hyperlegible** (from Google Fonts, designed by the Braille Institute for low-vision readers) with `Inter, system-ui, sans-serif` fallback.

* **Fluid & Relative Sizing (`rem` + `clamp()`):**

  * Define ALL font sizes, spacing, and card paddings in relative `rem` units (never hard-coded `px` for text) so the UI naturally honors Android/iOS system font scaling inside the Capacitor WebView and browser zoom on PC.

  * Use fluid `clamp()` scales based on viewport width (`vw`):

    * Base body: `clamp(1rem, 0.95rem + 0.5vw, 1.125rem)` (scales to `+25%` when the in-app **Large Text `Aa`** toggle is active).

    * Headings: `clamp(1.25rem, 1.1rem + 1vw, 1.75rem)`.

* **OS Font-Scale Detection (Mobile App):**

  * Create `frontend/src/hooks/useDeviceProfile.ts` that detects:

    1. `isNative` (`Capacitor.isNativePlatform()`),

    2. `viewportWidth` and `deviceType` (`'mobile' | 'tablet' | 'desktop'`),

    3. Computed root font scale (`parseFloat(getComputedStyle(document.documentElement).fontSize) / 16` + WebView `textZoom` check).

  * If OS font scale is $\ge 1.25\times$ or the viewport is narrow (`< 400px`) with `Large Text` enabled, automatically switch multi-button rows (`I Took This` + `Snooze 15m`) to **full-width vertical stacking** and adjust bottom-nav label sizing so nothing clips or overflows.

* **Strict Zero-Truncation Rules:**

  * **NEVER** use `truncate`, `text-ellipsis`, `line-clamp-*`, or `overflow-hidden` on medication names, dosages, meal instructions, warnings, or button labels.

  * **NEVER** use fixed heights (`h-14`, `h-32`) on cards or buttons. Always use `min-h-[56px]`, `h-auto`, `py-3 px-4`, `whitespace-normal`, and `break-words`.

  * Allow card header rows (Medicine Name + Status Badge) to `flex-wrap gap-2` so badges drop cleanly to a second line instead of squeezing text.

* **Time-of-Day Cues:** Pair **Morning, Afternoon, Evening, and Bedtime** section headers with distinct icons (Sunrise, Sun, Sunset, Moon).

### 3.4 Adaptive Device Detection (PC vs. Mobile) & Unified Senior-First Layout

The single React app MUST automatically detect PC/Desktop vs. Mobile via `useDeviceProfile()` (combining `Capacitor.isNativePlatform()`, viewport width `< 768px` vs. `>= 768px`, and `(pointer: coarse)`):

#### A. Mobile Layout (Capacitor Native App & Mobile Web Browsers `< 768px`)

* **Safe Areas (MANDATORY — nothing may sit under the Android Home / Back / Recents bar or the status bar):**

  * Set `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.

  * Pad the header with `env(safe-area-inset-top)` and the fixed bottom nav (and any bottom sheet, modal action row, toast or floating mic button) with `env(safe-area-inset-bottom)`; the scrollable main feed gets bottom padding = nav height + `env(safe-area-inset-bottom)` + `16px` so the last card's buttons are never hidden behind the nav.

  * Android WebViews often report `0` for `env(safe-area-inset-*)` (edge-to-edge on Android 15+, 3-button nav, gesture nav). Do NOT rely on CSS `env()` alone in the native app: in Capacitor set `android.adjustMarginsForEdgeToEdge: 'auto'` (or use a safe-area plugin) and expose the real insets as CSS variables (`--safe-top`, `--safe-bottom`) from `nativeBridge.ts`, using `max(env(...), var(--safe-*))` in styles.

  * *Verify:* on a 3-button-nav phone and a gesture-nav phone (or emulators), the bottom nav, `I Took This` / `Snooze 15m`, modal buttons and the PIN keypad are fully visible and tappable above the system navigation bar, in portrait, with Large Text ON.

* **Top Header Bar:** Left: `logo.svg` + `AayuMitra`. Right: `Aa` (Large Text toggle) + Lock icon (Caregiver Lock).

* **Greeting Banner:** Calm card showing *"Namaste [Name]"* + current date & time (plus an *"Offline Mode — Saved Schedule Shown"* badge when offline).

* **Main Feed (Single-Column Scrollable Cards):** Grouped by time of day. Each card shows medicine name/dosage, pill visual badge, status pill (`Due Now` / `Taken`), meal cue, full-width `Listen (Read Aloud)` button, and two oversized action buttons (`min-h-[56px]`): **`I Took This`** (Primary Teal) and **`Snooze 15m`** (Outlined). Once taken, collapse to a calm green-tinted card with a forgiving **`Undo`** link.

* **Fixed 5-Slot Bottom Navigation Bar:** `Home` | `My Schedule` | **`Speak to AayuMitra`** (elevated center circular Teal mic FAB) | `Caregiver` | `More`.

#### B. PC / Desktop & Tablet Web Layout (`>= 768px` & Non-Native)

* **Top Header Bar:** Left: `logo.svg` + `AayuMitra`. Right: `Large Text Aa`, Light/Dark theme toggle, and Lock icon.

* **3 Clean Top Navigation Tabs:** `Today's Pills` | `Ask AI Helper` | `Caregiver Lock`.

* **Main Content (`max-w-5xl mx-auto`, `lg:grid-cols-12`):**

  * **Left Column (`lg:col-span-8`):** Warm greeting followed by the **exact same oversized medication cards** as mobile.

  * **Right Column (`lg:col-span-4`):** A single sticky **`Quick Help`** card containing the large circular **`Speak to AayuMitra`** voice button and a high-contrast **`Call Caregiver`** button.

* **Caregiver Lock View (Unlocked via Biometric/PIN):** Unlocks `Add Medicine` (`Scan/Upload Prescription` + `Type Manually`), search/filter bar, 7-day adherence summary, refill countdown tracker, missed-dose alert banner, and `Demo Controls`.

### 3.5 Exact Placement of the Prescription Scanner

* **Primary Placement — Inside the Locked `Caregiver` Tab (Mobile & Web):** Prominent **`Add Medicine`** card with **`Scan Prescription`** (native camera on Mobile / file upload on Web) and **`Type Manually`**.

* **Secondary Placement — Inside `Ask AI Helper`:** Clear **`Scan / Attach Prescription`** button beside the voice mic / text input bar.

* **Explicitly Forbidden:** NEVER place a scan button on `Home` / `Today's Pills`, and NEVER add a 6th tab to the mobile bottom navigation bar.

## 4. Repository Structure

```text
.
├── CLAUDE.md
├── design-refs/                # UI visual references for Claude Code
│   ├── mobile-ui.png           # Elderly mobile light/dark preview
│   └── web-ui.png              # Senior-first web light/dark preview
├── frontend/                   # Vite + React + Tailwind + Capacitor
│   ├── public/
│   │   ├── logo.svg            # AayuMitra elderly couple emblem
│   │   └── sounds/
│   │       └── dose_chime.wav  # Web fallback alert chime
│   ├── src/
│   │   ├── hooks/
│   │   │   ├── useDeviceProfile.ts      # PC vs. Mobile + OS font scale detection
│   │   │   ├── useVoiceAssistant.ts     # Tap-to-speak STT + TTS + elderly intent router
│   │   │   └── useDoseNotifications.ts  # Local notification scheduling, custom sound & Snooze 15m
│   │   ├── components/         # SeniorDoseCard, QuickHelpCard, VoiceListeningBanner, CaregiverLockModal, AIProposalCard, PrescriptionReviewModal, SafetyDisclaimerBanner
│   │   ├── pages/              # ElderlyHome, MySchedule, AIConcierge, CaregiverPortal, ProfileSettings
│   │   ├── services/           # api.ts, nativeBridge.ts (Capacitor wrappers + web fallbacks), offlineCache.ts
│   │   ├── context/            # ThemeContext (Light/Dark + LargeText), AuthContext
│   │   └── types/              # Shared TS interfaces matching Pydantic schemas
│   ├── android/                # Generated by `npx cap add android`
│   │   └── app/src/main/res/raw/
│   │       └── dose_chime.wav  # Bundled Android custom notification sound
│   └── capacitor.config.ts
└── backend/                    # FastAPI + SQLAlchemy + Deterministic Safety Engine
    ├── app/
    │   ├── main.py             # FastAPI app, CORS, healthcheck, startup DB init
    │   ├── config.py           # Env vars (DATABASE_URL, GEMINI_API_KEY, etc.)
    │   ├── database.py         # SQLAlchemy engine & session
    │   ├── models.py           # User, Medication, DoseLog, AIActionLog
    │   ├── schemas.py          # Pydantic request/response & AI structured output models
    │   ├── data/
    │   │   └── drug_safety.json # Curated deterministic rules for BP/diabetes/geriatric precautions & conflicts
    │   ├── routers/            # auth.py, medications.py, doses.py, ai.py, demo.py
    │   └── services/
    │       ├── safety_engine.py # 100% deterministic rule matcher (never relies on LLM)
    │       └── ai_agent.py      # Bounded LLM parser + prescription vision + safety_engine wrapper
    └── requirements.txt
```

## 5. Functional Requirements

### 5.1 Mandatory Native Capabilities (via Capacitor with Graceful Web Fallbacks)

Every native call MUST live in `frontend/src/services/nativeBridge.ts` and degrade gracefully in a desktop browser:

1. **User Profile Management:** Elderly patient details (name, age, caregiver phone, doctor phone, conditions like BP/Diabetes, preferred voice language `en-IN` / `hi-IN`).

2. **Theme & Accessibility Controls:** Light/Dark high-contrast theme + **Large Text (`Aa`) Toggle**, synced with OS font-scale detection and persisted locally.

3. **Biometric Login & Caregiver Lock:**

   * Guard all sensitive actions (Caregiver tab, adding/editing/deleting medications, approving AI schedules or scanned prescriptions) via `capacitor-native-biometric`.

   * **Mandatory Elderly-Friendly Fallback:** Large-keypad 4-digit Caregiver PIN modal (for dry skin, tremors, or web browsers).

4. **Offline Cache:**

   * Cache today's medication schedule, pill visual descriptions, and precautions locally (`@capacitor/preferences` or IndexedDB).

   * Seniors MUST be able to view today's schedule, ask offline voice questions, receive scheduled local sound alerts, and tap **"I Took This"** offline (queuing sync on reconnect) with a calm *"Offline Mode — Saved Schedule Shown"* banner.

### 5.2 Mobile Push / Local Notifications, Custom Sound Alert & Snooze 15m (`useDoseNotifications.ts`)

Use **`@capacitor/local-notifications`** as the primary mobile alert engine so alarms fire reliably **even in Airplane Mode** with custom sound and lock-screen actions:

1. **Android High-Priority Channel & Custom Sound:**

   * Bundle a clear, warm, loud chime file at `frontend/android/app/src/main/res/raw/dose_chime.wav`.

   * On app startup, register notification channel `id: 'aayumitra-doses'` with:

     * `importance: 5` (Heads-up banner + sound, never silent)

     * `visibility: 1` (Visible on lock screen so seniors see which pill is due without unlocking)

     * `sound: 'dose_chime.wav'` and `vibration: true`

   * Declare `POST_NOTIFICATIONS` (Android 13+) and `SCHEDULE_EXACT_ALARM` in `AndroidManifest.xml` and request notification permission clearly on first launch.

2. **Senior-Friendly Notification Copy:**

   * **Title:** `Time for Metformin 500mg`

   * **Body:** `1 small white oval pill • Take with Breakfast`

3. **Interactive Lock-Screen & Shade Actions (`ActionType: 'DOSE_REMINDER'`):**

   * **`MARK_TAKEN` ("I Took This"):** Logs dose as taken (or queues offline), decrements `remaining_pills`, and cancels any pending missed-dose escalation for that dose.

   * **`SNOOZE_15M` ("Snooze 15m"):** Dismisses the current notification, updates card badge to `Snoozed until [Time + 15m]`, logs status `'snoozed'` (without changing pill count), and schedules a new exact local notification for `Date.now() + 15 * 60 * 1000` with the exact same pill details and custom chime.

4. **In-App & Voice Snooze Sync:**

   * Tapping **`Snooze 15m`** on any medication card—or saying *"Remind me in 15 minutes"* via voice—MUST call the exact same `snoozeDose(doseId, 15)` function in `useDoseNotifications.ts` so the mobile sound alert is guaranteed to ring 15 minutes later.

5. **Missed-Dose Escalation & Snooze Cap:**

   * Automatically schedule a secondary escalation alert 45–60 minutes after a dose's due time. Cancel it when marked *Taken*; cap snoozes at 2–3 times (45–60 minutes total) so infinite snoozing cannot hide a missed dose. If unacknowledged past the cap, fire a high-priority missed-dose alert on mobile and activate the **Missed-Dose Alert Banner** in the Caregiver view.

6. **Web Fallback:**

   * On desktop browsers (`!Capacitor.isNativePlatform()`), use the Web `Notification` API + HTML5 `<audio src="/sounds/dose_chime.wav">` + a persistent, non-auto-dismissing in-app alert banner with `I Took This` and `Snooze 15m` buttons.

### 5.3 Deep Senior-First Voice Assistance (`useVoiceAssistant.ts`)

Voice is NOT a generic chatbot—it is a **two-way, hands-free daily companion** (STT + TTS) tailored to real elderly medication anxieties, memory lapses, and physical limitations.

#### A. Technical Implementation & UX Rules

* **Plugins & Fallbacks:**

  * **Mobile (Capacitor Android):** `@capacitor-community/speech-recognition` (STT) + `@capacitor-community/text-to-speech` (TTS).

  * **Web Fallback:** Browser `window.SpeechRecognition` / `webkitSpeechRecognition` + `window.speechSynthesis`.

* **Locales:** Default to `en-IN` (Indian English) with an optional `hi-IN` (Hindi/Hinglish) toggle in Profile/Settings so natural Indian phrasing works smoothly.

* **Tap-to-Speak (NEVER Hold-to-Talk):** Tap the big teal **Speak to AayuMitra** mic once to start, display a high-contrast pulsing **"Listening..."** banner with a **live `20px+` transcript** of what was heard, and tap **Stop** (or auto-stop after 2.5 seconds of silence).

* **Clear, Unhurried Read-Aloud (TTS):** Set default TTS `rate: 0.85` (15% slower than standard) and `pitch: 1.0`. Every medication card and AI proposal MUST include a `Listen (Read Aloud)` button.

#### B. Core Elderly Voice Intents (7 High-Value Real-World Scenarios)

Route transcripts locally first (for instant offline response) and to the backend AI only when needed:

1. **Double-Dosing Check (Offline-Capable — Critical Safety Feature):**

   * *Examples:* *"Did I already take my morning pill?"*, *"Have I taken Metformin today?"*

   * *Behavior:* Checks local `dose_logs` cache and responds clearly aloud + on screen: *"Yes, you took Amlodipine 5mg at 7:30 AM today. Do not take another one until tomorrow."*

2. **Next Dose & Visual Pill Identification (Offline-Capable):**

   * *Examples:* *"When is my next medicine?"*, *"What do I take now?"*, *"Which one is my BP pill?"*

   * *Behavior:* Reads aloud the next due medicine, exact time, meal cue, and **pill color/shape** (e.g., *"Next is Metformin 500mg at 8:00 AM—the small white oval pill. Take 1 with breakfast."*).

3. **Hands-Free Dose Logging & Forgiving Undo:**

   * *Examples:* *"I took my morning BP pill"*, *"I just had Metformin"*, *"Oops, I didn't take it yet, undo."*

   * *Behavior:* Highlights the matched medication card and asks for **explicit confirmation** (*"Mark Metformin 500mg as Taken?"* with huge `Yes, Confirm` / `Cancel` buttons or voice *"Yes"*) so a misheard phrase never silently logs a missed pill as taken.

4. **Voice Snooze / Meal Delay:**

   * *Examples:* *"Remind me in 15 minutes"*, *"I'm eating right now, snooze my pill."*

   * *Behavior:* Calls `snoozeDose(activeDoseId, 15)`, confirms aloud (*"Okay, I will ring again in 15 minutes for Metformin 500mg."*), and schedules the exact mobile sound alert.

5. **Safe Precaution & Side-Effect Guidance (Deterministic — Never Diagnoses):**

   * *Examples:* *"Can I take Metformin on an empty stomach?"*, *"I feel dizzy after my BP medicine."*

   * *Behavior:* Queries deterministic `drug_safety.json` precautions. Reads aloud plain guidance (e.g., *"Metformin should be taken with food to avoid stomach upset."* or *"Blood pressure pills can sometimes cause dizziness when standing up quickly. Please sit down, drink water, and call your doctor or caregiver."* + displays a one-tap `Call Caregiver` button).

6. **Agentic AI Schedule Planning (PPT Core Scenario):**

   * *Examples:* *"I have BP and diabetes meds—make a simple schedule and precautions."*

   * *Behavior:* Sends transcript to `POST /ai/plan-schedule`, renders the full **Proposed Schedule + "Why" + "Ask Doctor/Pharmacist"** card, reads the summary aloud, and waits for Caregiver Lock approval.

7. **Refill Check & One-Command Caregiver Call:**

   * *Examples:* *"Do I have enough diabetes pills left?"* → Reads remaining pills & days left.

   * *Examples:* *"Call my son"*, *"Call caregiver"*, *"I need help"* → Opens an oversized one-tap confirmation / `tel:` dialer for the saved emergency caregiver phone.

#### C. Voice Safety Boundary

* Voice commands can **read** schedules, **check** double-dosing, **snooze** reminders, **request** dose logging (with confirmation), and **draft** AI proposals.

* Voice commands **CANNOT** delete a medication, change a prescribed dosage, or auto-approve an AI plan—those ALWAYS require the **Biometric/PIN Caregiver Lock**.

### 5.4 Bounded Agentic AI Concierge (`Ask AI Helper`)

1. Accepts text, voice input, or an attached prescription photo/PDF.

2. LLM extracts medications and drafts a meal-anchored schedule; **`safety_engine.py` (Deterministic)** independently injects verified precautions, interaction flags, and **Unverified Drug** warnings if not in `drug_safety.json`.

3. Renders the persistent disclaimer banner, **"Why"** explanation, **Source Attribution** badge, and **"Ask Doctor / Pharmacist"** warning cards (never hidden behind accordions).

4. Requires explicit **"Approve & Set Reminders"** click + **Caregiver Lock** before committing to PostgreSQL and scheduling native notifications.

### 5.5 Prescription Document Upload & Camera Scanning (Phase 4)

1. **Multimodal Input:** Native camera via `@capacitor/camera` on Mobile; file upload (`image/jpeg`, `image/png`, `application/pdf`) on Web.

2. **Safe Extraction (`POST /ai/parse-prescription`):** In-memory multimodal LLM extraction piped directly through deterministic `safety_engine.py`.

3. **Mandatory Verification Gate:** All extracted fields render as **editable inputs**. Any field with `confidence < 0.85` or `needs_review: true` MUST be highlighted in high-contrast amber: *"Hard to read — please verify against your paper prescription."* Requires Caregiver Lock + explicit approval.

### 5.6 Hackathon Demo Utilities

Discreet **"Demo Controls"** drawer inside the unlocked Caregiver Portal:

* **Seed Sample Data:** Populates an elderly profile ("Dadaji / Ramesh Sharma") with BP (Amlodipine 5mg) + Diabetes (Metformin 500mg) meds and 5 days of adherence logs.

* **Test Alert (5 sec):** Schedules a real local notification with custom chime (`dose_chime.wav`) and `I Took This` / `Snooze 15m` buttons 5 seconds from now so the team can lock the phone and demo the live sound alert + snooze in front of judges.

* **Simulate Missed Dose:** Marks a due dose as missed, fires a missed-dose notification on mobile, and activates the Missed-Dose Alert Banner in the Caregiver view.

## 6. Non-Functional Requirements (NFRs)

1. **Elderly Accessibility & Responsive Resilience (WCAG AAA Aligned):**

   * Minimum `56px` height for primary senior buttons (`48px` absolute floor for secondary controls), `16px+` spacing between tap targets.

   * Warm Clinical Trust Light/Dark themes + Large Text toggle (`+25%` scale) + Atkinson Hyperlegible font.

   * **Zero Text Truncation Across All Viewports:** Every screen MUST remain fully readable without horizontal overflow or clipped text from `320px` narrow mobile screens up to `1920px` desktop displays, even at `200%` OS/browser text zoom.

   * Automatic PC vs. Mobile layout adaptation via `useDeviceProfile()`.

   * Zero auto-dismissing alerts; all critical banners require explicit user acknowledgement.

2. **AI Safety, Reliability & Transparency:**

   * **Zero Unchecked Black-Box Outputs:** Every AI response MUST pass Pydantic schema validation AND deterministic `safety_engine.py` enrichment before reaching the frontend.

   * **Safe Failure:** If the LLM API fails, times out ($> 15\text{s}$), or returns invalid JSON, return a calm, human-readable fallback—never crash or display raw stack traces.

   * **Audit Trail:** Every AI proposal, triggered safety rule, and human approval decision is persisted in `ai_action_logs`.

3. **Security & Privacy:**

   * HTTPS in production, strict CORS, hashed PINs/passwords (`passlib[bcrypt]`), JWT auth.

   * Caregiver Biometric/PIN lock protects medication lists from accidental edits.

   * Prescription images/PDFs are processed **in-memory only** and never written to persistent disk storage.

4. **Performance & Scalability:**

   * Fast Vite bundle with code splitting; CRUD API latency $< 300\text{ms}$.

   * Stateless FastAPI backend ready for horizontal scaling (Render / GCP Cloud Run) with indexed PostgreSQL foreign keys (`user_id`, `medication_id`, `scheduled_for`).

5. **Offline Resilience:**

   * Full read access to today's schedule, offline voice checks (double-dosing + next pill), scheduled local sound notifications + snooze, and local dose-logging queue with automatic background sync on reconnection.

## 7. Core Database Schema (PostgreSQL)

Implement these tables in `backend/app/models.py`:

* **`users`**: `id (UUID PK)`, `name`, `age (int)`, `role ('elderly' | 'caregiver')`, `caregiver_pin_hash`, `emergency_phone`, `doctor_phone`, `theme ('light' | 'dark')`, `large_text (bool)`, `voice_locale ('en-IN' | 'hi-IN')`, `created_at`

* **`medications`**: `id (UUID PK)`, `user_id (FK)`, `name`, `dosage`, `condition_tag` (e.g., `BP`, `Diabetes`), `time_slot ('morning' | 'afternoon' | 'evening' | 'bedtime')`, `scheduled_time (HH:MM)`, `meal_instruction`, `pill_color`, `pill_shape`, `remaining_pills (int)`, `refill_threshold_days (int, default 5)`, `precautions (text)`, `is_active (bool)`

* **`dose_logs`**: `id (UUID PK)`, `medication_id (FK)`, `scheduled_for (timestamp)`, `status ('taken' | 'missed' | 'snoozed')`, `actioned_at (timestamp)`, `synced_from_offline (bool)`

* **`ai_action_logs`**: `id (UUID PK)`, `user_id (FK)`, `source ('voice_goal' | 'text_goal' | 'prescription_scan')`, `prompt_summary`, `llm_raw_json (JSONB)`, `deterministic_rules_triggered (JSONB)`, `final_approved_json (JSONB, nullable)`, `status ('pending' | 'approved' | 'rejected')`, `created_at`

## 8. AI Structured Output Contract

Both `POST /ai/plan-schedule` and `POST /ai/parse-prescription` MUST return JSON conforming to this Pydantic schema:

```json
{
  "plan_id": "uuid",
  "disclaimer": "This assistant helps organize your schedule. It is not a doctor. Always follow your prescription.",
  "summary": "Plain-language 1-2 sentence overview suitable for read-aloud TTS.",
  "proposed_medications": [
    {
      "name": "Metformin",
      "dosage": "500mg",
      "condition_tag": "Diabetes",
      "time_slot": "morning",
      "scheduled_time": "08:00",
      "meal_instruction": "Take with breakfast",
      "pill_color": "white",
      "pill_shape": "oval",
      "reasoning": "Anchored to breakfast to reduce stomach upset and help you remember.",
      "source_attribution": "User Voice Input + Local Rule [DM-MET-01]",
      "in_safety_database": true,
      "confidence": 0.96,
      "needs_review": false
    }
  ],
  "warnings": [
    {
      "rule_id": "BP-NSAID-01",
      "source": "deterministic_safety_engine",
      "severity": "high",
      "title": "Ask Doctor / Pharmacist: Painkiller Interaction",
      "detail": "Avoid over-the-counter painkillers like Ibuprofen with blood pressure medicines unless your doctor or pharmacist approves."
    }
  ],
  "requires_approval": true
}
```

## 9. Phased Implementation Plan (Instructions for Claude Code)

Execute sequentially. Verify each phase before advancing:

1. **Phase 1 — Backend Core & Deterministic Safety Engine (`backend/`):**

   * Scaffold FastAPI, SQLAlchemy models, `drug_safety.json`, and `safety_engine.py` (with unit tests proving warnings fire deterministically and unknown drugs trigger the Unverified Medication flag).

   * Build CRUD endpoints for `medications` and `doses` (including `taken`, `undo`, `snooze`), `POST /ai/plan-schedule`, `POST /ai/approve-plan/{plan_id}`, and `POST /demo/seed` + `POST /demo/simulate-missed-dose`.

   * *Verify:* `uvicorn app.main:app --reload` boots cleanly, `/docs` loads, and `pytest` passes safety engine tests.

2. **Phase 2 — AayuMitra Senior-First UI, Adaptive PC/Mobile Detection, Voice & AI Approval (`frontend/`):**

   * Scaffold Vite + React + TypeScript + Tailwind CSS with `Atkinson Hyperlegible`, `logo.svg`, and the Warm Clinical Trust Light/Dark palette (inspecting `design-refs/mobile-ui.png` and `design-refs/web-ui.png`).

   * Implement `useDeviceProfile()` (PC vs. Mobile + OS font-scale detection), `useVoiceAssistant()` (all 7 elderly voice intents + Tap-to-Speak + `0.85` rate TTS), and `useDoseNotifications()` (with web chime + banner fallback).

   * Build `ElderlyHome`, locked `CaregiverPortal` (with search/filter + Demo Controls including `Test Alert (5 sec)`), `AIConcierge`, and `nativeBridge.ts`.

   * *Verify:* `npm run build` passes with zero TypeScript errors; test both `360px` mobile and `1280px` desktop viewports with `Large Text` ON in Light & Dark mode to confirm zero text truncation or overlap.

3. **Phase 3 — Capacitor Android Native Shell, Sound Alerts & Snooze:**

   * Initialize Capacitor for Android (`AayuMitra`), configure `logo.svg` as the app icon, bundle `dose_chime.wav` in `android/app/src/main/res/raw/`, and add `POST_NOTIFICATIONS` + `SCHEDULE_EXACT_ALARM` in `AndroidManifest.xml`.

   * Wire up `@capacitor/local-notifications` (`aayumitra-doses` max-priority channel + `DOSE_REMINDER` actions for `I Took This` and `Snooze 15m`), `capacitor-native-biometric` (with PIN fallback), `@capacitor/preferences` (offline cache + sync queue), and native speech recognition/TTS.

   * *Verify:* `npm run build && npx cap sync android` succeeds cleanly; trigger `Test Alert (5 sec)`, lock screen, verify chime rings, and tap `Snooze 15m`.

4. **Phase 4 — Safe Prescription Scan & Document Upload:**

   * Add `POST /ai/parse-prescription` (in-memory multimodal extraction piped through `safety_engine.py`).

   * Place the scanner **only** inside the locked `CaregiverPortal` (`Add Medicine` card) and beside the input in `Ask AI Helper`—never on `Home` / `Today's Pills`.

   * Wire up `@capacitor/camera` + web file upload + editable `PrescriptionReviewModal` with amber low-confidence highlights (`< 0.85`).

   * *Verify:* Uploading a sample prescription displays editable fields, deterministic warnings, and saves nothing until Caregiver-approved.

## 10. Hard Coding Rules for Claude Code

* **Never** let an LLM response reach the user without passing through `safety_engine.py` and Pydantic validation.

* **Never** auto-save AI schedules or scanned prescriptions without explicit human confirmation + Caregiver Lock.

* **Never** let a voice command delete a medication, alter a dosage, or silently log a dose without confirmation.

* **Never** store uploaded prescription images/PDFs on disk; process strictly in-memory.

* **Never** put a dense SaaS sidebar, data tables, or a Prescription Scanner button on the default `Home` / `Today's Pills` screen.

* **Never** truncate (`truncate`, `text-ellipsis`, `line-clamp-*`) or use fixed-height containers (`h-[...]`) on medication names, dosages, warnings, or action buttons—always wrap cleanly and expand height dynamically.

* **Never** use hold-to-talk voice buttons, neon glows, glassmorphism, decorative gradients, swipe-only interactions, small tap targets (`< 48px`), color-only indicators, or auto-dismissing critical alerts.

* **Never** hardcode API keys; read from `.env` and provide `.env.example`.

* **Always** guard Capacitor native calls with `Capacitor.isNativePlatform()` in `nativeBridge.ts` so the web app works seamlessly on both PC and mobile browsers.
