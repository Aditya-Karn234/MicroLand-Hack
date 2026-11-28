import { useState } from "react";
import { CircleCheck, ShieldCheck, Trash2, TriangleAlert, Undo2, Volume2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSchedule } from "../context/ScheduleContext";
import { api, ApiError } from "../services/api";
import { speak } from "../services/nativeBridge";
import { formatHHMM } from "../lib/time";
import type { AIPlanResponse, ApprovePlanResponse, ProposedMedication } from "../types/api";
import { Button, Card, cx, Field, InlineMessage, inputCls } from "./ui";
import { SafetyDisclaimerBanner, WarningCard } from "./SafetyDisclaimerBanner";

const REVIEW_THRESHOLD = 0.85;

interface EditableItem extends ProposedMedication {
  key: string;
  removed: boolean;
  remaining_pills: number;
}

function ProposedItem({ item, scan, onChange }: { item: EditableItem; scan: boolean; onChange: (patch: Partial<EditableItem>) => void }) {
  const review = item.needs_review || item.confidence < REVIEW_THRESHOLD;
  if (item.removed) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-dashed border-line p-4">
        <p className="m-0 text-ink-2 line-through">
          {item.name} {item.dosage}
        </p>
        <Button variant="ghost" size="md" onClick={() => onChange({ removed: false })} icon={<Undo2 aria-hidden className="size-5" />}>
          Put back
        </Button>
      </div>
    );
  }
  const warnText = scan ? "Hard to read — please verify against your paper prescription." : "Please check this against your paper prescription.";
  return (
    <article className={cx("flex flex-col gap-4 rounded-2xl border-2 p-4", review ? "border-warn-line bg-warn-bg/40" : "border-line")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="m-0 text-[1.2em] font-bold">
          {item.name} {item.dosage} — {formatHHMM(item.scheduled_time)}
        </h4>
        {review ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-warn-line bg-warn-bg px-3 py-1 font-bold text-warn-ink">
            <TriangleAlert aria-hidden className="size-5" /> {scan ? "Hard to read" : "Please check"}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-taken bg-taken-soft px-3 py-1 font-bold text-taken">
            <CircleCheck aria-hidden className="size-5" /> Looks right
          </span>
        )}
      </div>

      <div className="rounded-xl bg-surface-2 p-3">
        <p className="m-0">
          <span className="font-bold">Why: </span>
          {item.reasoning}
        </p>
        <p className="m-0 mt-1 text-[0.9em] font-bold text-ink-2">Source: {item.source_attribution}</p>
        {!item.in_safety_database && (
          <p className="m-0 mt-1 font-bold text-warn-ink">Unverified Medication — not in our local safety database.</p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Medicine name" warn={review && !item.in_safety_database ? warnText : undefined}>
          {(id, d) => <input id={id} aria-describedby={d} className={inputCls(review && !item.in_safety_database)} value={item.name} onChange={(e) => onChange({ name: e.target.value })} />}
        </Field>
        <Field label="Dose (from the prescription)" warn={review && !item.dosage ? "Dose missing — copy it from the prescription." : review ? warnText : undefined}>
          {(id, d) => <input id={id} aria-describedby={d} className={inputCls(review)} value={item.dosage} placeholder="e.g. 500mg" onChange={(e) => onChange({ dosage: e.target.value })} />}
        </Field>
        <Field label="Time">
          {(id) => <input id={id} type="time" className={inputCls()} value={item.scheduled_time} onChange={(e) => onChange({ scheduled_time: e.target.value })} />}
        </Field>
        <Field label="With food?">
          {(id) => <input id={id} className={inputCls()} value={item.meal_instruction ?? ""} onChange={(e) => onChange({ meal_instruction: e.target.value })} />}
        </Field>
        <Field label="Pill colour (optional)">
          {(id) => <input id={id} className={inputCls()} value={item.pill_color ?? ""} placeholder="e.g. white" onChange={(e) => onChange({ pill_color: e.target.value })} />}
        </Field>
        <Field label="Pill shape (optional)">
          {(id) => <input id={id} className={inputCls()} value={item.pill_shape ?? ""} placeholder="e.g. oval" onChange={(e) => onChange({ pill_shape: e.target.value })} />}
        </Field>
        <Field label="Pills at home">
          {(id) => (
            <input id={id} type="number" min={0} inputMode="numeric" className={inputCls()} value={item.remaining_pills} onChange={(e) => onChange({ remaining_pills: Math.max(0, Number(e.target.value) || 0) })} />
          )}
        </Field>
      </div>
      <Button variant="outline" onClick={() => onChange({ removed: true })} icon={<Trash2 aria-hidden className="size-5" />}>
        Remove from plan
      </Button>
    </article>
  );
}

export function AIProposalCard({ plan, onDone, scan = false }: { plan: AIPlanResponse; onDone: () => void; scan?: boolean }) {
  const { requireCaregiver, isUnlocked, caregiverToken, user } = useAuth();
  const { refresh } = useSchedule();
  const [items, setItems] = useState<EditableItem[]>(() =>
    plan.proposed_medications.map((m, i) => ({ ...m, key: `${i}`, removed: false, remaining_pills: 30 })),
  );
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [approved, setApproved] = useState<ApprovePlanResponse | null>(null);

  const active = items.filter((i) => !i.removed);
  const missingDose = active.some((i) => !i.dosage.trim() || !i.name.trim());

  const readAloud = () => {
    const parts = [plan.summary, ...active.map((i) => `${i.name} ${i.dosage} at ${formatHHMM(i.scheduled_time)}. ${i.meal_instruction ?? ""}.`)];
    if (plan.warnings.length) parts.push(`There are ${plan.warnings.length} safety notes. ${plan.warnings.map((w) => w.title).join(". ")}.`);
    parts.push(plan.disclaimer);
    void speak(parts.join(" "), user?.voice_locale);
  };

  const approve = async () => {
    setError(null);
    const token = await requireCaregiver();
    if (!token) return;
    setBusy(true);
    try {
      const res = await api.approvePlan(
        plan.plan_id,
        active.map((i) => ({
          name: i.name.trim(),
          dosage: i.dosage.trim(),
          condition_tag: i.condition_tag,
          scheduled_time: i.scheduled_time,
          meal_instruction: i.meal_instruction || null,
          pill_color: i.pill_color || null,
          pill_shape: i.pill_shape || null,
          remaining_pills: i.remaining_pills,
        })),
        token,
      );
      setApproved(res);
      void refresh();
      void speak("Approved. Reminders are set.", user?.voice_locale);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not approve. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (isUnlocked && caregiverToken) await api.rejectPlan(plan.plan_id, caregiverToken).catch(() => undefined);
    onDone();
  };

  if (approved) {
    return (
      <Card className="flex flex-col gap-4">
        <InlineMessage tone="success">Approved. {approved.medications.length} {approved.medications.length === 1 ? "reminder is" : "reminders are"} set. You will see it on Today's Pills.</InlineMessage>
        {approved.warnings.filter((w) => w.severity !== "info").length > 0 && (
          <>
            <h3 className="m-0 text-[1.1em] font-bold">Please remember to ask the doctor about:</h3>
            {approved.warnings
              .filter((w) => w.severity !== "info")
              .map((w) => (
                <WarningCard key={w.rule_id + w.related_medications.join()} w={w} />
              ))}
          </>
        )}
        <Button onClick={onDone}>Done</Button>
      </Card>
    );
  }

  return (
    <section className={cx("flex flex-col gap-5", !scan && "rounded-2xl border-2 border-line bg-surface p-4 sm:p-5")} aria-labelledby="plan-title">
      <SafetyDisclaimerBanner text={plan.disclaimer} />
      <div className="flex flex-col gap-3">
        <h2 id="plan-title" className="text-heading m-0">
          Proposed Schedule
        </h2>
        <p className="m-0 text-[1.1em]">{plan.summary}</p>
        {plan.notice && <InlineMessage>{plan.notice}</InlineMessage>}
        <Button variant="outline" full onClick={readAloud} icon={<Volume2 aria-hidden className="size-6" />}>
          Listen (Read Aloud)
        </Button>
      </div>

      {plan.warnings.length > 0 && (
        <section aria-labelledby="warn-title" className="flex flex-col gap-3">
          <h3 id="warn-title" className="m-0 text-[1.15em] font-bold">
            Ask Doctor / Pharmacist ({plan.warnings.length})
          </h3>
          {plan.warnings.map((w) => (
            <WarningCard key={w.rule_id + w.related_medications.join()} w={w} />
          ))}
        </section>
      )}

      {!items.length && (
        <InlineMessage>Nothing to add from this {scan ? "prescription" : "message"}. You can add medicines with Type Manually in the Caregiver tab.</InlineMessage>
      )}

      <section aria-label="Medicines in this plan" className="flex flex-col gap-4">
        <h3 className="m-0 text-[1.15em] font-bold">Check each medicine</h3>
        {items.map((item) => (
          <ProposedItem key={item.key} item={item} scan={scan} onChange={(patch) => setItems((prev) => prev.map((x) => (x.key === item.key ? { ...x, ...patch } : x)))} />
        ))}
      </section>

      <label className="flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl border-2 border-line p-4 font-bold">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 size-7 shrink-0 accent-[var(--primary)]" />
        <span>I have read the safety notes and checked every medicine against the prescription.</span>
      </label>

      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {missingDose && <InlineMessage tone="error">Every medicine needs a name and a dose before it can be approved.</InlineMessage>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Button busy={busy} disabled={!ack || !active.length || missingDose} onClick={approve} icon={<ShieldCheck aria-hidden className="size-6" />}>
          Approve & Set Reminders
        </Button>
        <Button variant="outline" onClick={discard}>
          Discard this plan
        </Button>
      </div>
      <p className="m-0 text-ink-2">Approving needs the Caregiver Lock. Nothing is saved until you approve.</p>
    </section>
  );
}
