# AayuMitra Frontend (React + Vite + Tailwind)

One codebase for the web app and (Phase 3) the Capacitor Android app.

```bash
cd frontend
npm install
cp .env.example .env      # VITE_API_URL=http://localhost:8000 (backend)
npm run dev               # http://localhost:5174
npm run build             # type-check + production build into dist/
```

Start the backend first (`docker compose up` from the repo root, or `uvicorn` in `backend/`).
On first open, tap **Try the Demo (Dadaji)** — caregiver PIN `1234`.

Handy demo links: `?user=<id>&theme=dark&large=1`

## Where things live

| Path | What |
| --- | --- |
| `src/pages/` | `ElderlyHome`, `MySchedule`, `AIConcierge`, `CaregiverPortal`, `ProfileSettings`, `Onboarding` |
| `src/components/` | `SeniorDoseCard`, `QuickHelpCard`, `VoiceListeningBanner`, `CaregiverLockModal`, `AIProposalCard`, `SafetyDisclaimerBanner`, `DoseAlertBanner`, `BottomNav`, … |
| `src/hooks/useDeviceProfile.ts` | PC vs. mobile layout, OS font-scale detection, button stacking |
| `src/hooks/useVoiceAssistant.tsx` | Tap-to-speak STT + TTS (rate 0.85) |
| `src/lib/intents.ts` | Local/offline router for the 7 senior voice intents |
| `src/hooks/useDoseNotifications.tsx` | Chime + notification + persistent banner, shared `snoozeDose`, missed-dose escalation, test alert |
| `src/services/nativeBridge.ts` | All device APIs with web fallbacks (Capacitor branches in Phase 3) |
| `src/services/offlineCache.ts` | Offline schedule + "I Took This" queue, synced on reconnect |

## Accessibility rules baked in

56px targets, Atkinson Hyperlegible, rem/clamp type that honours OS font size, Large Text (+25%),
light/dark "Warm Clinical Trust" palette, no truncation, status = colour + icon + text,
no auto-dismissing alerts, safe-area padding so nothing sits under the Android system bar.

## Android app (Capacitor 8)

Needs **JDK 21** (e.g. Android Studio's bundled JBR or Eclipse Temurin 21) and the Android SDK.

```bash
cp .env.android.example .env.android   # VITE_API_URL=http://<your PC LAN IP>:8000 (same Wi-Fi) or the Render HTTPS URL
npm run android:sync                   # build web bundle + copy into android/
npm run android:apk                    # -> android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open                   # or open in Android Studio and press Run
```

What the native app adds (all in `src/services/nativeBridge.ts` + `nativeNotifications.ts`):

- **Dose alarms** — channel `aayumitra-doses` (importance 5, lock-screen visible, `res/raw/dose_chime.wav`),
  exact alarms for today + 2 days so they ring offline, lock-screen **I Took This** / **Snooze 15m**,
  missed-dose escalation 60 min after the dose time. Permissions: `POST_NOTIFICATIONS`,
  `SCHEDULE_EXACT_ALARM` (≤ Android 12) / `USE_EXACT_ALARM` (13+).
- **Fingerprint** Caregiver Lock (`@capgo/capacitor-native-biometric`), PIN kept in the Android Keystore
  after the first PIN unlock; PIN keypad always available as fallback.
- **Native voice** — `@capacitor-community/speech-recognition` + `text-to-speech` (rate 0.85).
- **Offline storage** — `@capacitor/preferences`.
- **Safe areas / edge-to-edge** — `@capacitor-community/safe-area` (Capacitor 8 setup: `SystemBars.insetsHandling = "disable"`),
  so nothing sits under the status bar or the Home / Back / Recents bar.
- Hardware **Back** closes dialogs → goes Home → leaves the app.

Phone test: install the APK, tap **Try the Demo**, then Caregiver → PIN 1234 → Demo Controls → **Test Alert (5 sec)**,
lock the screen, wait for the chime, and tap **Snooze 15m** on the lock screen.
