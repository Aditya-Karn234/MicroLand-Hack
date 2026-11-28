/**
 * Dose alerts (CLAUDE.md §5.2).
 * - Android: real exact alarms via services/nativeNotifications (custom chime, lock-screen
 *   "I Took This" / "Snooze 15m", missed-dose escalation), synced from the schedule.
 * - Web: Notification API + <audio> chime.
 * - Both: a persistent in-app banner that never auto-dismisses.
 *
 * Every snooze path (card button, banner, voice) goes through `snoozeDose` so the re-alert is
 * guaranteed to fire 15 minutes later.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSchedule, type ActionResult } from "../context/ScheduleContext";
import { isNative, playChime, requestNotificationPermission, showSystemNotification, speak, storage, unlockAudio, vibrate } from "../services/nativeBridge";
import { pillPhrase } from "../lib/intents";
import { toLocalIso } from "../lib/time";
import type { TodayDose } from "../types/api";

export interface DoseAlert {
  id: string;
  kind: "due" | "missed" | "test";
  dose: TodayDose;
}

interface NotificationState {
  current: DoseAlert | null;
  snoozeDose: (dose: TodayDose) => Promise<ActionResult>;
  takeDose: (dose: TodayDose) => Promise<ActionResult>;
  acknowledge: (id: string) => void;
  testAlert: (delayMs?: number) => Promise<void>;
  /** Test alerts never touch real doses: snooze re-rings the test, "I Took This" records nothing. */
  snoozeTest: (alert: DoseAlert) => Promise<void>;
  ackTest: (alert: DoseAlert) => void;
  enableAlerts: () => Promise<boolean>;
  /** Result of a lock-screen action the senior could not see (e.g. snooze refused). */
  notice: string | null;
  clearNotice: () => void;
}

const TEST_SNOOZE_MS = 15 * 60 * 1000;

const NotifCtx = createContext<NotificationState | null>(null);

const doseId = (d: TodayDose) => `${d.medication_id}|${d.scheduled_for}`;
const alertedKey = () => `am.alerted.${toLocalIso(new Date()).slice(0, 10)}`;

export function notificationCopy(d: TodayDose): { title: string; body: string } {
  const meal = d.meal_instruction ? ` • ${d.meal_instruction}` : "";
  return { title: `Time for ${d.name} ${d.dosage}`, body: `${pillPhrase(d)}${meal}` };
}

function fire(alert: DoseAlert) {
  const { title, body } =
    alert.kind === "missed"
      ? { title: `Missed: ${alert.dose.name} ${alert.dose.dosage}`, body: "This dose was not taken. Please check with your caregiver." }
      : notificationCopy(alert.dose);
  void playChime(alert.kind === "missed" ? 3 : 2);
  vibrate();
  showSystemNotification(title, body, alert.id);
}

export function DoseNotificationProvider({ children }: { children: ReactNode }) {
  const { doses, take, snooze } = useSchedule();
  const [alerts, setAlerts] = useState<DoseAlert[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const tell = useCallback((msg: string) => {
    setNotice(msg);
    void speak(msg);
  }, []);
  const alerted = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (alerted.current) return;
    void storage.get(alertedKey()).then((raw) => {
      alerted.current = new Set(raw ? (JSON.parse(raw) as string[]) : []);
    });
  }, []);

  // Android: keep the OS alarm set in step with the schedule (idempotent, debounced).
  useEffect(() => {
    if (!isNative()) return;
    const t = setTimeout(() => {
      void import("../services/nativeNotifications").then((n) => n.syncDoseAlarms(doses, new Date())).catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
  }, [doses]);

  // Android: ask for notification permission clearly on first launch.
  useEffect(() => {
    if (!isNative()) return;
    void import("../services/nativeNotifications").then(async (n) => {
      await n.initNativeNotifications();
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display === "prompt" || perm.display === "prompt-with-rationale") await LocalNotifications.requestPermissions();
    }).catch(() => undefined);
  }, []);

  // Watch statuses: raise alerts for newly due / newly missed doses.
  useEffect(() => {
    const seen = alerted.current;
    if (!seen) return;
    const fresh: DoseAlert[] = [];
    for (const d of doses) {
      if (d.status === "due_now") {
        const key = `due|${doseId(d)}|${d.snooze_count}`;
        if (!seen.has(key)) fresh.push({ id: key, kind: "due", dose: d });
      } else if (d.status === "missed") {
        const key = `missed|${doseId(d)}`;
        if (!seen.has(key)) fresh.push({ id: key, kind: "missed", dose: d });
      }
    }
    if (fresh.length) {
      fresh.forEach((a) => seen.add(a.id));
      void storage.set(alertedKey(), JSON.stringify([...seen]));
      fire(fresh[0]);
    }
    setAlerts((prev) => {
      const live = new Map(doses.map((d) => [doseId(d), d]));
      // Due alerts resolve themselves once the dose is taken or snoozed (from any screen).
      const kept = prev
        .filter((a) => a.kind !== "due" || live.get(doseId(a.dose))?.status === "due_now")
        .map((a) => ({ ...a, dose: live.get(doseId(a.dose)) ?? a.dose }));
      const ids = new Set(kept.map((a) => a.id));
      return [...kept, ...fresh.filter((a) => !ids.has(a.id))];
    });
  }, [doses]);

  const snoozeDose = useCallback(
    async (dose: TodayDose) => {
      const res = await snooze(dose);
      if (res.ok) {
        setAlerts((prev) => prev.filter((a) => doseId(a.dose) !== doseId(dose) || a.kind === "missed"));
        if (isNative()) void import("../services/nativeNotifications").then((n) => n.clearDeliveredFor(dose.medication_id)).catch(() => undefined);
      }
      return res;
    },
    [snooze],
  );

  const takeDose = useCallback(
    async (dose: TodayDose) => {
      const res = await take(dose);
      if (res.ok) {
        setAlerts((prev) => prev.filter((a) => doseId(a.dose) !== doseId(dose)));
        if (isNative()) void import("../services/nativeNotifications").then((n) => n.clearDeliveredFor(dose.medication_id)).catch(() => undefined);
      }
      return res;
    },
    [take],
  );

  const acknowledge = useCallback((id: string) => setAlerts((prev) => prev.filter((a) => a.id !== id)), []);

  const enableAlerts = useCallback(async () => {
    unlockAudio();
    return requestNotificationPermission();
  }, []);

  const dosesRef = useRef(doses);
  dosesRef.current = doses;
  const scheduleTest = useCallback(async (dose: TodayDose, delayMs: number) => {
    if (isNative()) {
      const n = await import("../services/nativeNotifications");
      await n.scheduleTestAlarm(dose, delayMs);
    }
    setTimeout(() => {
      const alert: DoseAlert = { id: `test|${Date.now()}`, kind: "test", dose };
      if (!isNative()) fire(alert); // Android: the real alarm already rang
      setAlerts((prev) => [alert, ...prev]);
    }, delayMs);
  }, []);

  const testAlert = useCallback(
    async (delayMs = 5000) => {
      await enableAlerts();
      const list = dosesRef.current;
      const dose = list.find((d) => d.status !== "taken") ?? list[0];
      if (dose) await scheduleTest(dose, delayMs);
    },
    [enableAlerts, scheduleTest],
  );

  const snoozeTest = useCallback(
    async (alert: DoseAlert) => {
      setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
      await scheduleTest(alert.dose, TEST_SNOOZE_MS);
      tell("Test alert snoozed. It will ring again in 15 minutes.");
    },
    [scheduleTest, tell],
  );

  const ackTest = useCallback(
    (alert: DoseAlert) => {
      setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
      tell("This was a test alert. Nothing was recorded.");
    },
    [tell],
  );

  // Android lock-screen / shade buttons ("I Took This", "Snooze 15m").
  const takeRef = useRef(takeDose);
  const snoozeRef = useRef(snoozeDose);
  const snoozeTestRef = useRef(snoozeTest);
  const ackTestRef = useRef(ackTest);
  const tellRef = useRef(tell);
  takeRef.current = takeDose;
  snoozeRef.current = snoozeDose;
  snoozeTestRef.current = snoozeTest;
  ackTestRef.current = ackTest;
  tellRef.current = tell;
  useEffect(() => {
    if (!isNative()) return;
    let handle: { remove: () => Promise<void> } | undefined;
    void import("../services/nativeNotifications").then(async (n) => {
      handle = await n.onAlarmAction((actionId, extra) => {
        const found = dosesRef.current.find((d) => d.medication_id === extra.medication_id && d.scheduled_for === extra.scheduled_for);
        const dose: TodayDose = found ?? {
          ...extra,
          status: "due_now",
          taken_at: null,
          snoozed_until: null,
          snooze_count: 0,
          can_snooze: true,
          read_aloud_text: "",
        };
        if (extra.kind === "test") {
          const alert: DoseAlert = { id: `test|${Date.now()}`, kind: "test", dose };
          if (actionId === n.SNOOZE_15M) void snoozeTestRef.current(alert);
          else if (actionId === n.MARK_TAKEN) ackTestRef.current(alert);
          return;
        }
        const run = actionId === n.MARK_TAKEN ? takeRef.current : actionId === n.SNOOZE_15M ? snoozeRef.current : null;
        if (run) void run(dose).then((res) => tellRef.current(res.message));
      });
    });
    return () => void handle?.remove();
  }, []);

  const value = useMemo<NotificationState>(
    () => ({
      current: alerts[0] ?? null,
      snoozeDose,
      takeDose,
      acknowledge,
      testAlert,
      snoozeTest,
      ackTest,
      enableAlerts,
      notice,
      clearNotice: () => setNotice(null),
    }),
    [alerts, snoozeDose, takeDose, acknowledge, testAlert, snoozeTest, ackTest, enableAlerts, notice],
  );
  return <NotifCtx.Provider value={value}>{children}</NotifCtx.Provider>;
}

export function useDoseNotifications(): NotificationState {
  const ctx = useContext(NotifCtx);
  if (!ctx) throw new Error("useDoseNotifications must be inside DoseNotificationProvider");
  return ctx;
}
