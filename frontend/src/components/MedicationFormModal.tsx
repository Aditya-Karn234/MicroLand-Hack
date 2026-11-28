import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type { Medication, MedicationInput, SafetyWarning } from "../types/api";
import { Button, Field, InlineMessage, inputCls, Modal } from "./ui";
import { WarningCard } from "./SafetyDisclaimerBanner";

const EMPTY: MedicationInput = {
  name: "",
  dosage: "",
  scheduled_time: "08:00",
  meal_instruction: "",
  pill_color: "",
  pill_shape: "",
  pills_per_dose: 1,
  remaining_pills: 30,
  condition_tag: "",
};

/** Manual add / edit. Saving needs the Caregiver Lock; the server's safety engine returns warnings to show. */
export function MedicationFormModal({ open, editing, onClose, onSaved }: { open: boolean; editing: Medication | null; onClose: () => void; onSaved: () => void }) {
  const { user, requireCaregiver } = useAuth();
  const [form, setForm] = useState<MedicationInput>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<SafetyWarning[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setWarnings(null);
    setForm(
      editing
        ? {
            name: editing.name,
            dosage: editing.dosage,
            scheduled_time: editing.scheduled_time,
            meal_instruction: editing.meal_instruction ?? "",
            pill_color: editing.pill_color ?? "",
            pill_shape: editing.pill_shape ?? "",
            pills_per_dose: editing.pills_per_dose,
            remaining_pills: editing.remaining_pills,
            condition_tag: editing.condition_tag ?? "",
          }
        : EMPTY,
    );
  }, [open, editing]);

  const set = <K extends keyof MedicationInput>(k: K, v: MedicationInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!user) return;
    if (!form.name.trim() || !form.dosage.trim()) return setError("Please enter the medicine name and dose.");
    const token = await requireCaregiver();
    if (!token) return;
    setBusy(true);
    setError(null);
    const body: MedicationInput = {
      ...form,
      name: form.name.trim(),
      dosage: form.dosage.trim(),
      meal_instruction: form.meal_instruction?.trim() || null,
      pill_color: form.pill_color?.trim() || null,
      pill_shape: form.pill_shape?.trim() || null,
      condition_tag: form.condition_tag?.trim() || null,
    };
    try {
      const res = editing ? await api.updateMedication(editing.id, body, token) : await api.createMedication(user.id, body, token);
      onSaved();
      const important = res.warnings.filter((w) => w.severity !== "info");
      if (important.length) setWarnings(important);
      else onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (warnings) {
    return (
      <Modal open={open} title="Saved — please read" onClose={onClose} footer={<Button full onClick={onClose}>I have read this</Button>}>
        <div className="flex flex-col gap-3">
          <InlineMessage tone="success">The medicine is saved.</InlineMessage>
          {warnings.map((w) => (
            <WarningCard key={w.rule_id + w.related_medications.join()} w={w} />
          ))}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      title={editing ? `Edit ${editing.name}` : "Add Medicine"}
      onClose={onClose}
      closeLabel="Cancel"
      footer={
        <div className="grid gap-3 sm:grid-cols-2">
          <Button busy={busy} onClick={save} icon={<Save aria-hidden className="size-6" />}>
            Save Medicine
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Medicine name" hint="As written on the strip, e.g. Metformin or Glycomet">
          {(id, d) => <input id={id} aria-describedby={d} className={inputCls()} value={form.name} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="Dose" hint="Copy from the prescription, e.g. 500mg">
          {(id, d) => <input id={id} aria-describedby={d} className={inputCls()} value={form.dosage} onChange={(e) => set("dosage", e.target.value)} />}
        </Field>
        <Field label="Time">
          {(id) => <input id={id} type="time" className={inputCls()} value={form.scheduled_time} onChange={(e) => set("scheduled_time", e.target.value)} />}
        </Field>
        <Field label="With food?" hint="Leave empty to use our safety database">
          {(id, d) => <input id={id} aria-describedby={d} className={inputCls()} value={form.meal_instruction ?? ""} placeholder="e.g. Take with breakfast" onChange={(e) => set("meal_instruction", e.target.value)} />}
        </Field>
        <Field label="Pill colour">
          {(id) => <input id={id} className={inputCls()} value={form.pill_color ?? ""} placeholder="e.g. small white" onChange={(e) => set("pill_color", e.target.value)} />}
        </Field>
        <Field label="Pill shape">
          {(id) => <input id={id} className={inputCls()} value={form.pill_shape ?? ""} placeholder="e.g. oval" onChange={(e) => set("pill_shape", e.target.value)} />}
        </Field>
        <Field label="Pills each time">
          {(id) => (
            <input id={id} type="number" min={1} max={10} inputMode="numeric" className={inputCls()} value={form.pills_per_dose} onChange={(e) => set("pills_per_dose", Math.max(1, Number(e.target.value) || 1))} />
          )}
        </Field>
        <Field label="Pills at home">
          {(id) => (
            <input id={id} type="number" min={0} inputMode="numeric" className={inputCls()} value={form.remaining_pills} onChange={(e) => set("remaining_pills", Math.max(0, Number(e.target.value) || 0))} />
          )}
        </Field>
        <Field label="For (condition)" hint="Optional, e.g. BP, Diabetes">
          {(id, d) => <input id={id} aria-describedby={d} className={inputCls()} value={form.condition_tag ?? ""} onChange={(e) => set("condition_tag", e.target.value)} />}
        </Field>
        {error && (
          <div className="sm:col-span-2">
            <InlineMessage tone="error">{error}</InlineMessage>
          </div>
        )}
      </form>
    </Modal>
  );
}
