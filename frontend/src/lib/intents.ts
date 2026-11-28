/**
 * Local-first voice intent router (CLAUDE.md §5.3.B). Pure function: no network, no side effects.
 * Works offline from the cached schedule + cached safety rules. Hindi/Hinglish keywords included.
 *
 * Safety boundary: voice can read, check, snooze, *request* logging (always confirmed), and draft plans.
 * It can never delete a medicine, change a dose, or approve a plan.
 */
import { formatTime, parseLocal } from "./time";
import type { SafetyRules, TimeSlot, TodayDose } from "../types/api";

export type Intent =
  | { kind: "answer"; text: string; showCall?: boolean }
  | { kind: "confirm_take"; dose: TodayDose; text: string }
  | { kind: "confirm_undo"; dose: TodayDose; text: string }
  | { kind: "snooze"; dose: TodayDose; text: string }
  | { kind: "symptom"; query: string }
  | { kind: "refill"; query: string; conditionTag: string | null; names: string[] }
  | { kind: "plan"; query: string }
  | { kind: "call"; who: "caregiver" | "doctor"; text: string };

const RX = {
  call: /\b(call|phone|ring|dial)\b|\bi need help\b|\bhelp me\b|\bemergency\b|\bmadad\b/,
  doctorCall: /\bdoctor\b/,
  undo: /\bundo\b|\bdid ?n[o']?t take\b|\bdid not take\b|\bnot taken yet\b|\bhaven'?t taken\b|\bby mistake\b|\bwrong(ly)? (marked|pressed)\b|\bnahi li\b/,
  doubleCheck: /\b(did|have|has)\s+i\b|\balready (taken|took|had)\b|\bkya (maine|mene)\b|\bli (thi|hai) kya\b/,
  snooze: /\bremind me( again)? (in|after|later)\b|\bsnooze\b|\blater\b|\bin (15|fifteen) min|\b(i'?m|i am) eating\b|\bthodi der\b|\bbaad mein\b/,
  took: /\bi\s+(just\s+)?(took|have taken|had|ate|swallowed|finished)\b|\b(kha|le) li\b|\bli hai\b|\bmark(ed)? (it )?(as )?taken\b/,
  refill: /\b(enough|left|remaining|refill|running out|run out|finish(ed|ing)?|khatam|kitni bachi)\b/,
  next: /\bnext\b|\bwhat (do|should) i take\b|\bwhich (one|pill|tablet|medicine|goli)\b|\bwhat('?s| is) (my|the) (medicine|pill|tablet)\b|\bwhen\b.*\b(medicine|pill|tablet|dose|dawa|goli)\b|\bab kaunsi\b/,
  plan: /\b(schedule|plan|organi[sz]e|set ?up|timetable|routine)\b/,
  symptom: /\b(feel|feeling|dizzy|dizziness|chakkar|giddy|pain|ache|side effect|vomit|nausea|sweat|sweaty|shaky|bleed|bleeding|bruise|breath|chest|swelling|unwell|sick)\b/,
  precaution: /\bcan i\b|\bshould i\b|\bempty stomach\b|\bwith (milk|tea|food|alcohol)\b|\bsafe\b|\bkhali pet\b/,
};

const CONDITION_WORDS: [RegExp, string][] = [
  [/\b(bp|blood pressure|pressure|hypertension)\b/, "BP"],
  [/\b(sugar|diabetes|diabetic|madhumeh)\b/, "Diabetes"],
  [/\b(cholesterol)\b/, "Cholesterol"],
  [/\b(heart|dil)\b/, "Heart"],
  [/\b(thyroid)\b/, "Thyroid"],
];

const SLOT_WORDS: [RegExp, TimeSlot][] = [
  [/\b(morning|breakfast|subah|savere)\b/, "morning"],
  [/\b(afternoon|lunch|dopahar)\b/, "afternoon"],
  [/\b(evening|dinner|shaam)\b/, "evening"],
  [/\b(night|bedtime|bed time|sleep|raat)\b/, "bedtime"],
];

export function pillPhrase(d: Pick<TodayDose, "pills_per_dose" | "pill_color" | "pill_shape">): string {
  const look = [d.pill_color, d.pill_shape].filter(Boolean).join(" ");
  return `${d.pills_per_dose} ${look ? look + " " : ""}${d.pills_per_dose === 1 ? "pill" : "pills"}`;
}

function aliasesFor(name: string, rules: SafetyRules | null): string[] {
  const n = name.toLowerCase();
  const out = [n];
  if (!rules) return out;
  for (const [key, drug] of Object.entries(rules.drugs)) {
    const all = [key, drug.display_name.toLowerCase(), ...(drug.aliases ?? [])];
    if (all.includes(n)) out.push(...all);
  }
  return out;
}

function hasWord(text: string, word: string): boolean {
  return new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
}

interface Match {
  doses: TodayDose[];
  filtered: boolean;
  conditionTag: string | null;
  names: string[];
}

function matchDoses(text: string, doses: TodayDose[], rules: SafetyRules | null): Match {
  let pool = doses;
  let filtered = false;
  const names = [...new Set(doses.map((d) => d.name))].filter((n) => aliasesFor(n, rules).some((a) => hasWord(text, a)));
  if (names.length) {
    pool = pool.filter((d) => names.includes(d.name));
    filtered = true;
  }
  const condition = CONDITION_WORDS.find(([rx]) => rx.test(text))?.[1] ?? null;
  if (condition && !names.length) {
    pool = pool.filter((d) => (d.condition_tag ?? "").toLowerCase() === condition.toLowerCase());
    filtered = true;
  }
  const slot = SLOT_WORDS.find(([rx]) => rx.test(text))?.[1];
  if (slot) {
    const bySlot = pool.filter((d) => d.time_slot === slot);
    if (bySlot.length) pool = bySlot;
    filtered = true;
  }
  return { doses: pool, filtered, conditionTag: condition, names };
}

const label = (d: TodayDose) => `${d.name} ${d.dosage}`;
const at = (d: TodayDose) => formatTime(d.scheduled_for);
const isDue = (d: TodayDose) => d.status === "due_now" || d.status === "snoozed";

function describe(d: TodayDose): string {
  const meal = d.meal_instruction ? ` ${d.meal_instruction}.` : "";
  return `${label(d)} at ${at(d)}, the ${pillPhrase(d).replace(/^\d+ /, "")}.${meal}`;
}

function nextDose(doses: TodayDose[]): TodayDose | undefined {
  const sorted = [...doses].sort((a, b) => parseLocal(a.scheduled_for).getTime() - parseLocal(b.scheduled_for).getTime());
  return sorted.find(isDue) ?? sorted.find((d) => d.status === "upcoming");
}

function doubleDoseAnswer(d: TodayDose, all: TodayDose[]): string {
  if (d.status === "taken") {
    const later = all.find((x) => x.name === d.name && x.status !== "taken" && parseLocal(x.scheduled_for) > parseLocal(d.scheduled_for));
    const until = later ? `until your next dose at ${at(later)}` : "until tomorrow";
    return `Yes, you took ${label(d)} at ${formatTime(d.taken_at ?? d.scheduled_for)} today. Do not take another one ${until}.`;
  }
  if (d.status === "missed") {
    return `No. ${label(d)} was due at ${at(d)} and has not been taken. Please ask your caregiver or doctor before taking it late.`;
  }
  if (isDue(d)) return `No, you have not taken ${label(d)} yet. It is due now: ${pillPhrase(d)}.`;
  return `Not yet. ${label(d)} is due later today at ${at(d)}.`;
}

function precautionAnswer(text: string, doses: TodayDose[], rules: SafetyRules | null): string | null {
  if (!rules) return null;
  const candidates = new Set(doses.map((d) => d.name.toLowerCase()));
  for (const [key, drug] of Object.entries(rules.drugs)) {
    const all = [key, drug.display_name.toLowerCase(), ...(drug.aliases ?? [])];
    const mentioned = all.some((a) => hasWord(text, a));
    if (!mentioned && !(candidates.size === 1 && all.some((a) => candidates.has(a)))) continue;
    const parts = [`${drug.display_name}: ${drug.meal_instruction ?? "follow your prescription"}.`];
    const first = drug.rules.find((r) => r.severity !== "info") ?? drug.rules[0];
    if (first) parts.push(first.detail);
    parts.push("For anything else, please ask your doctor or pharmacist.");
    return parts.join(" ");
  }
  return null;
}

/** Offline fallback for symptom questions (online path uses POST /safety/symptom). */
export function offlineSymptomAnswer(text: string, rules: SafetyRules | null): { text: string; showCall: boolean } {
  const t = text.toLowerCase();
  const hits = (rules?.symptom_guidance ?? []).filter((g) => g.keywords.some((k) => t.includes(k)));
  const emergency = hits.find((h) => h.emergency);
  const hit = emergency ?? hits[0];
  if (hit) return { text: hit.text, showCall: hit.show_call_caregiver ?? true };
  return { text: "I can't safely answer that. If you feel unwell, please call your doctor or caregiver.", showCall: true };
}

export const HELP_TEXT =
  "You can ask me: Did I take my morning pill? What is my next medicine? I took my BP pill. Remind me in 15 minutes. Do I have enough sugar pills? Or say: Call my caregiver.";

export function routeIntent(raw: string, doses: TodayDose[], rules: SafetyRules | null): Intent {
  const text = raw.toLowerCase().replace(/[’']/g, "'").trim();
  const m = matchDoses(text, doses, rules);

  // 7b. Caregiver / doctor call (always reachable).
  if (RX.call.test(text) && !RX.plan.test(text)) {
    const who = RX.doctorCall.test(text) ? "doctor" : "caregiver";
    return { kind: "call", who, text: who === "doctor" ? "Do you want to call your doctor?" : "Do you want to call your caregiver?" };
  }

  // Emergencies before anything else medical.
  if (/\b(chest pain|can'?t breathe|cannot breathe|fainted|unconscious)\b/.test(text)) return { kind: "symptom", query: raw };

  // 3b. Forgiving undo.
  if (RX.undo.test(text) && !RX.doubleCheck.test(text.replace(/did ?n[o']?t/, ""))) {
    const taken = m.doses.filter((d) => d.status === "taken");
    const target = taken.length === 1 ? taken[0] : taken.length > 1 && m.filtered ? taken[taken.length - 1] : undefined;
    if (target) return { kind: "confirm_undo", dose: target, text: `Mark ${label(target)} as NOT taken?` };
    const anyTaken = doses.filter((d) => d.status === "taken");
    if (anyTaken.length === 1) return { kind: "confirm_undo", dose: anyTaken[0], text: `Mark ${label(anyTaken[0])} as NOT taken?` };
    return { kind: "answer", text: anyTaken.length ? "Which medicine should I undo? Please say its name." : "Nothing is marked as taken today, so there is nothing to undo." };
  }

  // 1. Double-dosing check.
  if (RX.doubleCheck.test(text)) {
    if (m.filtered && m.doses.length) return { kind: "answer", text: m.doses.map((d) => doubleDoseAnswer(d, doses)).join(" ") };
    if (!doses.length) return { kind: "answer", text: "You have no medicines scheduled today." };
    const taken = doses.filter((d) => d.status === "taken");
    const notTaken = doses.filter((d) => d.status !== "taken" && d.status !== "upcoming");
    const parts: string[] = [];
    if (taken.length) parts.push(`Today you took: ${taken.map((d) => `${label(d)} at ${formatTime(d.taken_at ?? d.scheduled_for)}`).join(", ")}.`);
    if (notTaken.length) parts.push(`Not taken yet: ${notTaken.map(label).join(", ")}.`);
    if (!parts.length) parts.push("You have not taken anything yet today. Nothing is due right now.");
    return { kind: "answer", text: parts.join(" ") };
  }

  // 4. Snooze / meal delay.
  if (RX.snooze.test(text)) {
    const due = (m.filtered ? m.doses : doses).filter(isDue);
    if (due.length) return { kind: "snooze", dose: due[0], text: "" };
    const next = nextDose(doses);
    return { kind: "answer", text: next ? `Nothing is due right now. Your next medicine is ${describe(next)}` : "Nothing is due right now." };
  }

  // 3. Hands-free logging (always confirmed).
  if (RX.took.test(text)) {
    const pool = m.filtered ? m.doses : doses.filter(isDue);
    const already = pool.find((d) => d.status === "taken");
    const open = pool.filter((d) => d.status !== "taken");
    if (open.length === 1 || (open.length > 1 && m.filtered)) {
      const target = open.find(isDue) ?? open[0];
      return { kind: "confirm_take", dose: target, text: `Mark ${label(target)} as taken?` };
    }
    if (already && !open.length) return { kind: "answer", text: doubleDoseAnswer(already, doses) };
    if (open.length > 1) return { kind: "answer", text: `Which one did you take? ${open.map(label).join(", or ")}?` };
    return { kind: "answer", text: "Which medicine did you take? Please say its name, like: I took my Metformin." };
  }

  // 7a. Refill check (needs the server's pill counts).
  if (RX.refill.test(text)) return { kind: "refill", query: raw, conditionTag: m.conditionTag, names: m.names };

  // 2. Next dose / which pill is which.
  if (RX.next.test(text) || (m.conditionTag && /\b(which|what)\b/.test(text))) {
    if (m.conditionTag || m.names.length) {
      if (!m.doses.length) return { kind: "answer", text: "I could not find that medicine in today's schedule." };
      return { kind: "answer", text: m.doses.map((d) => `Your ${d.condition_tag ?? ""} medicine is ${describe(d)}`.replace("  ", " ")).join(" ") };
    }
    const next = nextDose(doses);
    if (!next) return { kind: "answer", text: "You have taken all of today's medicines. Well done!" };
    return { kind: "answer", text: `${isDue(next) ? "Now" : "Next"} is ${describe(next)}` };
  }

  // 6. Agentic schedule planning.
  if (RX.plan.test(text)) return { kind: "plan", query: raw };

  // 5. Precautions (deterministic) and symptoms (never diagnoses).
  if (RX.symptom.test(text)) return { kind: "symptom", query: raw };
  if (RX.precaution.test(text)) {
    const answer = precautionAnswer(text, m.filtered ? m.doses : doses, rules);
    if (answer) return { kind: "answer", text: answer, showCall: false };
    return { kind: "answer", text: "I don't have safe information about that. Please ask your doctor or pharmacist.", showCall: true };
  }

  return { kind: "answer", text: `Sorry, I did not understand. ${HELP_TEXT}` };
}
