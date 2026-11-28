import type { DoseStatus, TimeSlot, TodayDose } from "../types/api";

// Must match backend settings (snooze_minutes / max_snoozes / missed_after_minutes).
export const SNOOZE_MINUTES = 15;
export const MAX_SNOOZES = 3;
export const MISSED_AFTER_MINUTES = 60;

/** Backend datetimes are naive local wall-clock strings; parse them as local time. */
export function parseLocal(value: string): Date {
  const [d, t = "00:00:00"] = value.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [hh, mm, ss = 0] = t.split(":").map(Number);
  return new Date(y, m - 1, day, hh, mm, Math.floor(ss));
}

/** Date -> naive local ISO string the backend understands. */
export function toLocalIso(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

export function formatTime(value: string | Date): string {
  const d = typeof value === "string" ? parseLocal(value) : value;
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
}

export function formatHHMM(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return formatTime(d);
}

export function formatLongDate(d: Date): string {
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
}

export function slotForTime(hhmm: string): TimeSlot {
  const h = Number(hhmm.split(":")[0]);
  if (h >= 4 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 21) return "evening";
  return "bedtime";
}

/**
 * Client copy of the backend state machine, so the screen stays correct between polls
 * and while offline. Server-confirmed 'taken' / logged 'missed' always win.
 */
export function deriveStatus(dose: TodayDose, now: Date): DoseStatus {
  if (dose.status === "taken") return "taken";
  const due = parseLocal(dose.scheduled_for);
  const missedAt = new Date(due.getTime() + MISSED_AFTER_MINUTES * 60_000);
  if (dose.snoozed_until && parseLocal(dose.snoozed_until) > now) return "snoozed";
  if (dose.status === "missed") return "missed";
  if (now >= missedAt) return "missed";
  if (now >= due) return "due_now";
  return "upcoming";
}

export function withDerivedStatus(dose: TodayDose, now: Date): TodayDose {
  const status = deriveStatus(dose, now);
  return { ...dose, status, can_snooze: status === "due_now" && dose.snooze_count < MAX_SNOOZES };
}

export const SLOT_ORDER: TimeSlot[] = ["morning", "afternoon", "evening", "bedtime"];
export const SLOT_LABEL: Record<TimeSlot, string> = {
  morning: "Morning",
  afternoon: "Afternoon",
  evening: "Evening",
  bedtime: "Bedtime",
};
