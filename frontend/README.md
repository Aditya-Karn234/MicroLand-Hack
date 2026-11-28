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
