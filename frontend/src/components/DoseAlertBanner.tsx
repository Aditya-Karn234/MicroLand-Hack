import { useState } from "react";
import { AlarmClock, BellRing, Check, TriangleAlert, Volume2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useDoseNotifications } from "../hooks/useDoseNotifications";
import { speak } from "../services/nativeBridge";
import { pillPhrase } from "../lib/intents";
import { formatTime } from "../lib/time";
import { Button, cx } from "./ui";
import { CallCaregiverButton } from "./CallCaregiverButton";

/**
 * Persistent in-app dose alert (web fallback for lock-screen notifications).
 * Never auto-dismisses: it leaves only when the dose is taken, snoozed, or the missed alert is acknowledged.
 */
export function DoseAlertBanner({ stack }: { stack: boolean }) {
  const { current, takeDose, snoozeDose, acknowledge, snoozeTest, ackTest, notice, clearNotice } = useDoseNotifications();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const noticeBox = notice && (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-line bg-surface-2 p-4">
      <p className="m-0 font-bold">{notice}</p>
      <Button variant="outline" size="md" onClick={clearNotice}>
        OK
      </Button>
    </div>
  );
  if (!current) return noticeBox || null;
  const d = current.dose;
  const missed = current.kind === "missed";
  const text = missed
    ? `${d.name} ${d.dosage} was due at ${formatTime(d.scheduled_for)} and was not taken.`
    : `Time for ${d.name} ${d.dosage}. ${pillPhrase(d)}${d.meal_instruction ? ". " + d.meal_instruction : ""}.`;

  const act = async (fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    setMsg(res.ok ? null : res.message);
    void speak(res.message, user?.voice_locale);
  };

  return (
    <>
      {noticeBox}
      <section
      role="alert"
      aria-labelledby="dose-alert-title"
      className={cx("flex flex-col gap-3 rounded-2xl border-[3px] p-4 shadow-md", missed ? "border-missed bg-missed-soft" : "border-due bg-due-soft")}
    >
      <h2 id="dose-alert-title" className={cx("m-0 flex items-center gap-2 text-[1.2em] font-bold", missed ? "text-missed" : "text-due")}>
        {missed ? <TriangleAlert aria-hidden className="size-7 shrink-0" /> : <BellRing aria-hidden className="size-7 shrink-0" />}
        {missed ? "Missed Dose" : current.kind === "test" ? "Test Alert (nothing is recorded)" : "Medicine Reminder"}
      </h2>
      <p className="m-0 text-[1.15em] font-bold text-ink">{text}</p>
      <Button variant="outline" full onClick={() => void speak(text, user?.voice_locale)} icon={<Volume2 aria-hidden className="size-6" />}>
        Listen (Read Aloud)
      </Button>
      {missed ? (
        <div className={cx("grid gap-3", stack ? "grid-cols-1" : "sm:grid-cols-2")}>
          <CallCaregiverButton variant="primary" />
          <Button variant="outline" onClick={() => acknowledge(current.id)}>
            Okay, I understand
          </Button>
        </div>
      ) : current.kind === "test" ? (
        <div className={cx("grid gap-3", stack ? "grid-cols-1" : "grid-cols-2")}>
          <Button onClick={() => ackTest(current)} icon={<Check aria-hidden className="size-6" />}>
            I Took This
          </Button>
          <Button variant="outline" onClick={() => void snoozeTest(current)} icon={<AlarmClock aria-hidden className="size-6" />}>
            Snooze 15m
          </Button>
        </div>
      ) : (
        <div className={cx("grid gap-3", stack ? "grid-cols-1" : "grid-cols-2")}>
          <Button busy={busy} onClick={() => act(() => takeDose(d))} icon={<Check aria-hidden className="size-6" />}>
            I Took This
          </Button>
          <Button
            variant="outline"
            disabled={busy || !d.can_snooze}
            onClick={() => act(() => snoozeDose(d)).then(() => acknowledge(current.id))}
            icon={<AlarmClock aria-hidden className="size-6" />}
          >
            Snooze 15m
          </Button>
        </div>
      )}
      {current.kind === "test" && (
        <Button variant="ghost" size="md" onClick={() => acknowledge(current.id)}>
          Close test alert
        </Button>
      )}
      {msg && <p className="m-0 font-bold text-missed">{msg}</p>}
    </section>
    </>
  );
}
