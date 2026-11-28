import { useEffect, useState } from "react";
import { CalendarDays, Moon, Sun, Sunrise, Sunset, Volume2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { speak } from "../services/nativeBridge";
import { formatHHMM, SLOT_LABEL, SLOT_ORDER } from "../lib/time";
import type { Medication, TimeSlot } from "../types/api";
import { Button, Card, InlineMessage, Spinner } from "../components/ui";

const SLOT_ICON: Record<TimeSlot, typeof Sun> = { morning: Sunrise, afternoon: Sun, evening: Sunset, bedtime: Moon };

function describe(m: Medication) {
  const look = [m.pill_color, m.pill_shape].filter(Boolean).join(" ");
  return `${m.name} ${m.dosage} at ${formatHHMM(m.scheduled_time)}. ${m.pills_per_dose} ${look} ${m.pills_per_dose === 1 ? "pill" : "pills"}. ${m.meal_instruction ?? ""}. ${m.precautions ?? ""}`;
}

/** Read-only daily routine with plain-language precautions (editing lives behind the Caregiver Lock). */
export function MySchedule() {
  const { user } = useAuth();
  const [meds, setMeds] = useState<Medication[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api
      .listMedications(user.id)
      .then(setMeds)
      .catch((e: Error) => setError(e.message));
  }, [user]);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-heading m-0 flex items-center gap-2">
        <CalendarDays aria-hidden className="size-8 shrink-0 text-primary" /> My Daily Schedule
      </h1>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {!meds && !error && <Spinner />}
      {meds && !meds.length && <p className="text-ink-2">No medicines yet. Ask your caregiver to add them.</p>}
      {meds &&
        SLOT_ORDER.map((slot) => {
          const list = meds.filter((m) => m.time_slot === slot);
          if (!list.length) return null;
          const Icon = SLOT_ICON[slot];
          return (
            <section key={slot} className="flex flex-col gap-3" aria-labelledby={`sched-${slot}`}>
              <h2 id={`sched-${slot}`} className="m-0 flex items-center gap-2 text-[1.2em] font-bold">
                <Icon aria-hidden className="size-7 shrink-0 text-due" /> {SLOT_LABEL[slot]}
              </h2>
              {list.map((m) => (
                <Card key={m.id} as="article" className="flex flex-col gap-2">
                  <h3 className="m-0 text-[1.2em] font-bold">
                    {formatHHMM(m.scheduled_time)} — {m.name} {m.dosage}
                  </h3>
                  <p className="m-0 text-ink-2">
                    {m.pills_per_dose} {[m.pill_color, m.pill_shape].filter(Boolean).join(" ")} {m.pills_per_dose === 1 ? "pill" : "pills"}
                    {m.meal_instruction ? ` • ${m.meal_instruction}` : ""}
                  </p>
                  {m.precautions && <p className="m-0">{m.precautions}</p>}
                  <Button variant="outline" full onClick={() => void speak(describe(m), user?.voice_locale)} icon={<Volume2 aria-hidden className="size-6" />}>
                    Listen (Read Aloud)
                  </Button>
                </Card>
              ))}
            </section>
          );
        })}
    </div>
  );
}
