/**
 * Android dose alarms via @capacitor/local-notifications (CLAUDE.md §5.2).
 * - Channel `aayumitra-doses`: importance 5 (heads-up + sound), visibility 1 (lock screen), custom chime.
 * - Exact alarms (allowWhileIdle) scheduled locally, so they ring in Airplane Mode / offline.
 * - Lock-screen actions: MARK_TAKEN ("I Took This") and SNOOZE_15M ("Snooze 15m").
 * - Missed-dose escalation 60 min after the dose time; cancelled automatically once taken.
 * The desired alarm set is derived from the schedule on every change and re-synced idempotently.
 */
import { LocalNotifications, type LocalNotificationSchema } from "@capacitor/local-notifications";
import { pillPhrase } from "../lib/intents";
import { MISSED_AFTER_MINUTES, parseLocal, toLocalIso } from "../lib/time";
import type { TodayDose } from "../types/api";
import { storage } from "./nativeBridge";

export const CHANNEL_ID = "aayumitra-doses";
export const ACTION_TYPE = "DOSE_REMINDER";
export const MISSED_ACTION_TYPE = "MISSED_DOSE";
export const MARK_TAKEN = "MARK_TAKEN";
export const SNOOZE_15M = "SNOOZE_15M";
const SOUND = "dose_chime.wav";
const SMALL_ICON = "ic_stat_aayumitra";
const DAYS_AHEAD = 3; // today + 2 more days, so alarms keep working without internet
const STORE_KEY = "am.scheduledAlarms";

export interface AlarmExtra {
  kind: "due" | "missed" | "test";
  medication_id: string;
  scheduled_for: string;
  name: string;
  dosage: string;
  pill_color: string | null;
  pill_shape: string | null;
  pills_per_dose: number;
  meal_instruction: string | null;
  time_slot: TodayDose["time_slot"];
  condition_tag: string | null;
}

let initialised: Promise<void> | null = null;

export function initNativeNotifications(): Promise<void> {
  initialised ??= (async () => {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: "Medicine reminders",
      description: "Rings when it is time to take a medicine",
      importance: 5,
      visibility: 1,
      sound: SOUND,
      vibration: true,
      lights: true,
      lightColor: "#0F766E",
    });
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TYPE,
          actions: [
            { id: MARK_TAKEN, title: "I Took This", foreground: true },
            { id: SNOOZE_15M, title: "Snooze 15m", foreground: true },
          ],
        },
        { id: MISSED_ACTION_TYPE, actions: [{ id: MARK_TAKEN, title: "I Took This", foreground: true }] },
      ],
    });
  })().catch((e) => {
    initialised = null;
    throw e;
  });
  return initialised;
}

export async function requestNativeNotificationPermission(): Promise<boolean> {
  await initNativeNotifications();
  let perm = await LocalNotifications.checkPermissions();
  if (perm.display !== "granted") perm = await LocalNotifications.requestPermissions();
  if (perm.display !== "granted") return false;
  // Android 12+: exact alarms need the "Alarms & reminders" setting; open it if it's off.
  try {
    const exact = await LocalNotifications.checkExactNotificationSetting();
    if (exact.exact_alarm !== "granted") await LocalNotifications.changeExactNotificationSetting();
  } catch {
    /* older Android: exact alarms always allowed */
  }
  return true;
}

/** Stable positive 31-bit id from a string key. */
function idFor(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 1) || 1;
}

function extraFor(d: TodayDose, kind: AlarmExtra["kind"], scheduledFor = d.scheduled_for): AlarmExtra {
  return {
    kind,
    medication_id: d.medication_id,
    scheduled_for: scheduledFor,
    name: d.name,
    dosage: d.dosage,
    pill_color: d.pill_color,
    pill_shape: d.pill_shape,
    pills_per_dose: d.pills_per_dose,
    meal_instruction: d.meal_instruction,
    time_slot: d.time_slot,
    condition_tag: d.condition_tag,
  };
}

function dueNotification(d: TodayDose, at: Date, key: string, scheduledFor: string, kind: "due" | "test" = "due"): LocalNotificationSchema {
  const meal = d.meal_instruction ? ` • ${d.meal_instruction}` : "";
  return {
    id: idFor(key),
    title: `Time for ${d.name} ${d.dosage}`,
    body: `${pillPhrase(d)}${meal}`,
    largeBody: `${pillPhrase(d)}${meal}. Tap "I Took This" after you take it.`,
    channelId: CHANNEL_ID,
    actionTypeId: ACTION_TYPE,
    sound: SOUND,
    smallIcon: SMALL_ICON,
    iconColor: "#0F766E",
    autoCancel: true,
    schedule: { at, allowWhileIdle: true },
    extra: extraFor(d, kind, scheduledFor),
  };
}

function missedNotification(d: TodayDose, at: Date, key: string, scheduledFor: string): LocalNotificationSchema {
  return {
    id: idFor(key),
    title: `Missed: ${d.name} ${d.dosage}`,
    body: "Not marked as taken yet. If you took it, tap I Took This. Otherwise please call your caregiver.",
    channelId: CHANNEL_ID,
    actionTypeId: MISSED_ACTION_TYPE,
    sound: SOUND,
    smallIcon: SMALL_ICON,
    iconColor: "#B91C1C",
    autoCancel: true,
    schedule: { at, allowWhileIdle: true },
    extra: extraFor(d, "missed", scheduledFor),
  };
}

/** Every alarm that *should* exist right now, derived purely from the schedule. */
export function desiredAlarms(doses: TodayDose[], now: Date): LocalNotificationSchema[] {
  const out: LocalNotificationSchema[] = [];
  const nowMs = now.getTime();
  for (const d of doses) {
    const due = parseLocal(d.scheduled_for);
    for (let day = 0; day < DAYS_AHEAD; day++) {
      const at = new Date(due.getTime() + day * 86_400_000);
      const sf = toLocalIso(at);
      const base = `${d.medication_id}|${sf}`;
      const missedAt = new Date(at.getTime() + MISSED_AFTER_MINUTES * 60_000);
      if (day === 0) {
        if (d.status === "taken") continue;
        if (at.getTime() > nowMs) out.push(dueNotification(d, at, `due|${base}`, sf));
        // Snoozed: ring again when the snooze ends (same chime, same buttons).
        if (d.snoozed_until && parseLocal(d.snoozed_until).getTime() > nowMs) {
          out.push(dueNotification(d, parseLocal(d.snoozed_until), `due|${base}|s${d.snooze_count}`, sf));
        }
        if (d.status !== "missed" && missedAt.getTime() > nowMs) out.push(missedNotification(d, missedAt, `missed|${base}`, sf));
      } else {
        out.push(dueNotification(d, at, `due|${base}`, sf));
        out.push(missedNotification(d, missedAt, `missed|${base}`, sf));
      }
    }
  }
  return out;
}

let lastSignature = "";

/** Idempotent: only touches the alarm manager when the desired set actually changes. */
export async function syncDoseAlarms(doses: TodayDose[], now: Date): Promise<void> {
  await initNativeNotifications();
  const desired = desiredAlarms(doses, now);
  const signature = desired.map((n) => `${n.id}@${n.schedule?.at?.getTime()}`).sort().join(",");
  if (signature === lastSignature) return;

  const keep = new Set(desired.map((n) => n.id));
  // Only cancel alarms that have NOT rung yet. cancel() also removes a notification that is already
  // on screen, which made a reminder vanish ~2 s after ringing (found on-device: re-ring at 19:07:05,
  // cancelled 19:07:07). Shown reminders leave only via "I Took This" / "Snooze" (clearDeliveredFor).
  // Every pending alarm not in the desired set is stale (incl. ones from a previous profile).
  const pending = (await LocalNotifications.getPending()).notifications.map((n) => n.id);
  const testIds = new Set(
    (await LocalNotifications.getPending()).notifications.filter((n) => (n.extra as AlarmExtra | undefined)?.kind === "test").map((n) => n.id),
  );
  const stale = pending.filter((id) => !keep.has(id) && !testIds.has(id));
  if (stale.length) await LocalNotifications.cancel({ notifications: stale.map((id) => ({ id })) });
  if (desired.length) await LocalNotifications.schedule({ notifications: desired });
  await storage.set(STORE_KEY, JSON.stringify(desired.map((n) => n.id)));
  lastSignature = signature;
}

/** Switching / signing out of a profile: no alarms may survive for the old person. */
export async function cancelAllAlarms(): Promise<void> {
  const pending = (await LocalNotifications.getPending()).notifications;
  if (pending.length) await LocalNotifications.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
  await storage.remove(STORE_KEY);
  lastSignature = "";
}

/** Demo: a real alarm in a few seconds (lock the phone to hear it). */
export async function scheduleTestAlarm(d: TodayDose, inMs: number): Promise<void> {
  await initNativeNotifications();
  const at = new Date(Date.now() + inMs);
  await LocalNotifications.schedule({ notifications: [dueNotification(d, at, `test|${Date.now()}`, d.scheduled_for, "test")] });
}

/**
 * Remove this dose's notification(s) from the shade after it is taken / snoozed.
 * getDeliveredNotifications() does not return `extra` on Android, so match on our deterministic ids
 * (due, each snooze re-ring, and missed) instead.
 */
export async function clearDeliveredFor(dose: Pick<TodayDose, "medication_id" | "scheduled_for">): Promise<void> {
  const base = `${dose.medication_id}|${dose.scheduled_for}`;
  const ids = new Set([idFor(`due|${base}`), idFor(`missed|${base}`), ...[0, 1, 2, 3, 4].map((n) => idFor(`due|${base}|s${n}`))]);
  const { notifications } = await LocalNotifications.getDeliveredNotifications();
  const mine = notifications.filter((n) => ids.has(n.id));
  if (mine.length) await LocalNotifications.removeDeliveredNotifications({ notifications: mine });
}

export function onAlarmAction(handler: (actionId: string, extra: AlarmExtra) => void) {
  return LocalNotifications.addListener("localNotificationActionPerformed", (e) => {
    const extra = e.notification.extra as AlarmExtra | undefined;
    if (extra?.medication_id) handler(e.actionId, extra);
  });
}
