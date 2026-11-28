import { useState } from "react";
import { AlarmClock, Check, Moon, Pill, Sun, Sunrise, Sunset, Undo2, Volume2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useDoseNotifications } from "../hooks/useDoseNotifications";
import { useSchedule } from "../context/ScheduleContext";
import { speak } from "../services/nativeBridge";
import { pillPhrase } from "../lib/intents";
import { formatTime, SLOT_LABEL, SLOT_ORDER } from "../lib/time";
import type { TimeSlot, TodayDose } from "../types/api";
import { Button, cx, StatusBadge } from "./ui";
import { CallCaregiverButton } from "./CallCaregiverButton";

const BORDER: Record<TodayDose["status"], string> = {
  due_now: "border-due border-[3px] shadow-md",
  snoozed: "border-line border-2",
  upcoming: "border-line border-2",
  taken: "border-taken border-2 bg-taken-soft",
  missed: "border-missed border-[3px]",
};

export function SeniorDoseCard({ dose, stack }: { dose: TodayDose; stack: boolean }) {
  const { user } = useAuth();
  const { undo } = useSchedule();
  const { takeDose, snoozeDose } = useDoseNotifications();
  const [busy, setBusy] = useState<"take" | "snooze" | "undo" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const locale = user?.voice_locale ?? "en-IN";

  const run = async (kind: "take" | "snooze" | "undo") => {
    setBusy(kind);
    const res = kind === "take" ? await takeDose(dose) : kind === "snooze" ? await snoozeDose(dose) : await undo(dose);
    setBusy(null);
    setMessage({ ok: res.ok, text: res.message });
    void speak(res.message, locale);
  };

  const heading = (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 className="m-0 flex flex-wrap items-center gap-2 text-[1.3em] font-bold">
        <span>
          {dose.name} {dose.dosage}
        </span>
        <Pill aria-hidden className="size-6 shrink-0 text-ink-2" />
      </h3>
      <StatusBadge
        status={dose.status}
        label={dose.status === "snoozed" && dose.snoozed_until ? `Snoozed until ${formatTime(dose.snoozed_until)}` : undefined}
      />
    </div>
  );

  const feedback = message && (
    <p role="status" className={cx("m-0 rounded-xl p-3 font-bold", message.ok ? "bg-taken-soft text-taken" : "bg-missed-soft text-missed")}>
      {message.text}
    </p>
  );

  // Taken: calm, collapsed card with a forgiving Undo.
  if (dose.status === "taken") {
    return (
      <article className={cx("flex flex-col gap-2 rounded-2xl p-4", BORDER.taken)} aria-label={`${dose.name}, taken`}>
        {heading}
        <p className="m-0 text-ink-2">
          {pillPhrase(dose)} • Taken at {formatTime(dose.taken_at ?? dose.scheduled_for)}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-ink-2">Marked by mistake?</span>
          <Button variant="ghost" size="md" busy={busy === "undo"} onClick={() => run("undo")} icon={<Undo2 aria-hidden className="size-5" />}>
            Undo
          </Button>
        </div>
        {feedback}
      </article>
    );
  }

  const isDue = dose.status === "due_now" || dose.status === "snoozed";
  return (
    <article className={cx("flex flex-col gap-3 rounded-2xl bg-surface p-4 sm:p-5", BORDER[dose.status])} aria-label={`${dose.name}, ${dose.status.replace("_", " ")}`}>
      {heading}
      <div className="text-ink-2">
        <p className="m-0">
          {formatTime(dose.scheduled_for)}
          {dose.meal_instruction ? ` • ${dose.meal_instruction}` : ""}
        </p>
        <p className="m-0">
          {pillPhrase(dose)}
          {dose.condition_tag ? ` • For ${dose.condition_tag}` : ""}
        </p>
      </div>

      {dose.status === "missed" && (
        <p className="m-0 rounded-xl bg-missed-soft p-3 font-bold text-missed">
          This dose was not taken on time. Please ask your caregiver or doctor before taking it late.
        </p>
      )}

      <Button variant="outline" full onClick={() => void speak(dose.read_aloud_text, locale)} icon={<Volume2 aria-hidden className="size-6" />}>
        Listen (Read Aloud)
      </Button>

      {dose.status !== "upcoming" ? (
        <div className={cx("grid gap-3", stack ? "grid-cols-1" : "grid-cols-2")}>
          <Button busy={busy === "take"} onClick={() => run("take")} icon={<Check aria-hidden className="size-6" />} className={cx(!dose.can_snooze && !stack && "col-span-2")}>
            I Took This
          </Button>
          {isDue && dose.can_snooze && (
            <Button variant="outline" busy={busy === "snooze"} onClick={() => run("snooze")} icon={<AlarmClock aria-hidden className="size-6" />}>
              Snooze 15m
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="text-ink-2">Took it early?</span>
          <Button variant="ghost" size="md" busy={busy === "take"} onClick={() => run("take")}>
            Mark as taken
          </Button>
        </div>
      )}
      {isDue && !dose.can_snooze && dose.snooze_count > 0 && (
        <p className="m-0 font-bold text-due">Snoozed {dose.snooze_count} times. Please take it now, or call your caregiver.</p>
      )}
      {dose.status === "missed" && <CallCaregiverButton variant="outline" />}
      {feedback}
    </article>
  );
}

const SLOT_ICON: Record<TimeSlot, typeof Sun> = { morning: Sunrise, afternoon: Sun, evening: Sunset, bedtime: Moon };

export function DoseSections({ doses, stack, emptyText }: { doses: TodayDose[]; stack: boolean; emptyText?: string }) {
  if (!doses.length) {
    return <p className="rounded-2xl border-2 border-dashed border-line p-6 text-center text-ink-2">{emptyText ?? "No medicines scheduled today."}</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      {SLOT_ORDER.map((slot) => {
        const list = doses.filter((d) => d.time_slot === slot);
        if (!list.length) return null;
        const Icon = SLOT_ICON[slot];
        return (
          <section key={slot} aria-labelledby={`slot-${slot}`} className="flex flex-col gap-3">
            <h2 id={`slot-${slot}`} className="m-0 flex items-center gap-2 text-[1.2em] font-bold">
              <Icon aria-hidden className={cx("size-7 shrink-0", slot === "bedtime" ? "text-primary" : "text-due")} />
              {SLOT_LABEL[slot]} Medications
            </h2>
            {list.map((d) => (
              <SeniorDoseCard key={`${d.medication_id}|${d.scheduled_for}`} dose={d} stack={stack} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
