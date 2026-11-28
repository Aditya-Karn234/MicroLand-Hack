import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BellRing,
  CircleCheck,
  FlaskConical,
  Lock,
  LockOpen,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useNav } from "../context/NavContext";
import { useSchedule } from "../context/ScheduleContext";
import { useDoseNotifications } from "../hooks/useDoseNotifications";
import { api, ApiError } from "../services/api";
import { formatHHMM, formatTime, SLOT_LABEL } from "../lib/time";
import type { AdherenceSummary, Gender, Medication, TimeSlot, TodayDose } from "../types/api";
import { MedicationFormModal } from "../components/MedicationFormModal";
import { PrescriptionScanButton } from "../components/PrescriptionReviewModal";
import { GenderPicker } from "../components/GenderPicker";
import { Button, Card, cx, Field, InlineMessage, inputCls, Modal, Spinner } from "../components/ui";

function SectionTitle({ id, Icon, children }: { id: string; Icon: typeof Lock; children: string }) {
  return (
    <h2 id={id} className="m-0 flex items-center gap-2 text-[1.2em] font-bold">
      <Icon aria-hidden className="size-7 shrink-0 text-primary" /> {children}
    </h2>
  );
}

function LockedView() {
  const { requireCaregiver } = useAuth();
  return (
    <Card className="flex flex-col items-center gap-4 py-8 text-center">
      <Lock aria-hidden className="size-14 text-primary" />
      <h1 className="text-heading m-0">Caregiver Lock</h1>
      <p className="m-0 max-w-md text-ink-2">Adding, changing or removing medicines is protected so nothing changes by accident. Caregivers can unlock with the PIN.</p>
      <Button onClick={() => void requireCaregiver()} icon={<LockOpen aria-hidden className="size-6" />}>
        Unlock Caregiver Mode
      </Button>
    </Card>
  );
}

function MissedBanner({ missed }: { missed: TodayDose[] }) {
  if (!missed.length) return null;
  return (
    <section role="alert" className="flex flex-col gap-2 rounded-2xl border-[3px] border-missed bg-missed-soft p-4">
      <h2 className="m-0 flex items-center gap-2 text-[1.2em] font-bold text-missed">
        <TriangleAlert aria-hidden className="size-7 shrink-0" /> Missed today ({missed.length})
      </h2>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {missed.map((d) => (
          <li key={d.medication_id + d.scheduled_for} className="font-bold">
            {d.name} {d.dosage} — due {formatTime(d.scheduled_for)}
          </li>
        ))}
      </ul>
      <p className="m-0">Please check on them. Do not double the next dose without asking the doctor.</p>
    </section>
  );
}

function ProfileModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, setUser, requireCaregiver } = useAuth();
  const [form, setForm] = useState({ name: "", preferred_name: "", age: "", caregiver_name: "", emergency_phone: "", doctor_phone: "", conditions: "", new_pin: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gender, setGender] = useState<Gender | null>(null);

  useEffect(() => {
    if (open && user) setGender(user.gender ?? null);
    if (open && user)
      setForm({
        name: user.name,
        preferred_name: user.preferred_name ?? "",
        age: user.age ? String(user.age) : "",
        caregiver_name: user.caregiver_name ?? "",
        emergency_phone: user.emergency_phone ?? "",
        doctor_phone: user.doctor_phone ?? "",
        conditions: user.conditions.join(", "),
        new_pin: "",
      });
  }, [open, user]);

  const save = async () => {
    if (!user) return;
    if (!form.name.trim()) return setError("Please enter the patient's name.");
    if (form.age && !(Number(form.age) > 0 && Number(form.age) < 130)) return setError("Please enter a valid age.");
    if (form.new_pin && !/^\d{4}$/.test(form.new_pin)) return setError("The new PIN must be exactly 4 digits.");
    const token = await requireCaregiver();
    if (!token) return;
    setBusy(true);
    try {
      const updated = await api.updateProfile(
        user.id,
        {
          name: form.name.trim(),
          preferred_name: form.preferred_name.trim() || null,
          age: form.age ? Number(form.age) : null,
          gender,
          caregiver_name: form.caregiver_name || null,
          emergency_phone: form.emergency_phone || null,
          doctor_phone: form.doctor_phone || null,
          conditions: form.conditions.split(",").map((c) => c.trim()).filter(Boolean),
          ...(form.new_pin ? { new_caregiver_pin: form.new_pin } : {}),
        },
        token,
      );
      setUser(updated);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const input = (key: keyof typeof form, label: string, opts: { hint?: string; type?: string; mode?: "tel" | "numeric" } = {}) => (
    <Field label={label} hint={opts.hint}>
      {(id, d) => (
        <input
          id={id}
          aria-describedby={d}
          type={opts.type ?? "text"}
          inputMode={opts.mode}
          className={inputCls()}
          value={form[key]}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        />
      )}
    </Field>
  );

  return (
    <Modal
      open={open}
      title="Profile, Contacts & Health"
      onClose={onClose}
      closeLabel="Cancel"
      footer={
        <Button full busy={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {input("name", "Patient's full name")}
        {input("preferred_name", "What should we call them?", { hint: "Shown as \"Namaste …\" — e.g. Dadaji, Amma" })}
        {input("age", "Age", { type: "number", mode: "numeric" })}
        <GenderPicker value={gender} onChange={setGender} />
        {input("caregiver_name", "Caregiver name", { hint: "e.g. Rahul (son)" })}
        {input("emergency_phone", "Caregiver phone", { type: "tel", mode: "tel" })}
        {input("doctor_phone", "Doctor phone", { type: "tel", mode: "tel" })}
        {input("conditions", "Health conditions", { hint: "Separate with commas, e.g. BP, Diabetes. Used for safety checks." })}
        {input("new_pin", "New 4-digit Caregiver PIN (optional)", { type: "password", mode: "numeric" })}
        {error && <InlineMessage tone="error">{error}</InlineMessage>}
      </div>
    </Modal>
  );
}

function DemoControls({ reload }: { reload: () => void }) {
  const { user, setUser, lock } = useAuth();
  const { refresh } = useSchedule();
  const { testAlert } = useDoseNotifications();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setMsg(null);
    try {
      setMsg(await fn());
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "That did not work.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <details className="rounded-2xl border-2 border-dashed border-line bg-surface p-4">
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 font-bold">
        <FlaskConical aria-hidden className="size-6 text-primary" /> Demo Controls
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Button
          variant="outline"
          busy={busy === "seed"}
          onClick={() =>
            run("seed", async () => {
              const res = await api.seed(user?.id);
              lock();
              setUser(res.user);
              return `${res.message}`;
            })
          }
        >
          Seed Sample Data
        </Button>
        <Button
          variant="outline"
          busy={busy === "test"}
          icon={<BellRing aria-hidden className="size-6" />}
          onClick={() =>
            run("test", async () => {
              await testAlert(5000);
              return "A test alert will ring in 5 seconds. You can lock the screen or switch tabs.";
            })
          }
        >
          Test Alert (5 sec)
        </Button>
        <Button
          variant="outline"
          busy={busy === "missed"}
          onClick={() =>
            run("missed", async () => {
              if (!user) return "No profile.";
              const d = await api.simulateMissed(user.id);
              await refresh();
              reload();
              return `${d.name} ${d.dosage} is now marked as missed.`;
            })
          }
        >
          Simulate Missed Dose
        </Button>
      </div>
      {msg && <p role="status" className="m-0 mt-3 font-bold">{msg}</p>}
    </details>
  );
}

function Unlocked() {
  const { user, lock, caregiverToken, requireCaregiver } = useAuth();
  const { goto } = useNav();
  const { refresh, doses } = useSchedule();
  const [meds, setMeds] = useState<Medication[] | null>(null);
  const [adherence, setAdherence] = useState<AdherenceSummary | null>(null);
  const [missed, setMissed] = useState<TodayDose[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [condition, setCondition] = useState<string>("");
  const [slot, setSlot] = useState<TimeSlot | "">("");
  const [editing, setEditing] = useState<Medication | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<Medication | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [m, a, mi] = await Promise.all([api.listMedications(user.id), api.adherence(user.id, 7), api.missed(user.id)]);
      setMeds(m);
      setAdherence(a);
      setMissed(mi);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load.");
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load, doses.length]);

  const conditions = useMemo(() => [...new Set((meds ?? []).map((m) => m.condition_tag).filter(Boolean) as string[])], [meds]);
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (meds ?? []).filter(
      (m) =>
        (!s || `${m.name} ${m.dosage} ${m.condition_tag ?? ""}`.toLowerCase().includes(s)) &&
        (!condition || m.condition_tag === condition) &&
        (!slot || m.time_slot === slot),
    );
  }, [meds, search, condition, slot]);
  const refills = useMemo(() => {
    const byName = new Map<string, Medication>();
    for (const m of meds ?? []) if (!byName.has(m.name) || byName.get(m.name)!.days_left > m.days_left) byName.set(m.name, m);
    return [...byName.values()].sort((a, b) => a.days_left - b.days_left);
  }, [meds]);

  const confirmDelete = async () => {
    if (!deleting) return;
    const token = caregiverToken ?? (await requireCaregiver());
    if (!token) return;
    try {
      await api.deleteMedication(deleting.id, token);
      setDeleting(null);
      await Promise.all([load(), refresh()]);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove.");
    }
  };

  if (!user) return null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-heading m-0 flex items-center gap-2">
          <ShieldCheck aria-hidden className="size-8 shrink-0 text-primary" /> Caregiver Mode
        </h1>
        <Button variant="outline" size="md" onClick={lock} icon={<Lock aria-hidden className="size-5" />}>
          Lock now
        </Button>
      </div>

      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <MissedBanner missed={missed} />

      <Card aria-labelledby="add-med" className="flex flex-col gap-3">
        <SectionTitle id="add-med" Icon={Plus}>
          Add Medicine
        </SectionTitle>
        <PrescriptionScanButton />
        <div className="grid gap-3 sm:grid-cols-2">
          <Button
            variant="outline"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            icon={<Pencil aria-hidden className="size-6" />}
          >
            Type Manually
          </Button>
          <Button variant="outline" onClick={() => goto("ai")} icon={<MessageCircle aria-hidden className="size-6" />}>
            Describe it to AI Helper
          </Button>
        </div>
      </Card>

      <Card aria-labelledby="med-list" className="flex flex-col gap-4">
        <SectionTitle id="med-list" Icon={Package}>
          {`Medicines (${meds?.length ?? 0})`}
        </SectionTitle>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Search">
            {(id) => (
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-ink-2" />
                <input id={id} type="search" className={cx(inputCls(), "pl-11")} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or condition" />
              </div>
            )}
          </Field>
          <Field label="Condition">
            {(id) => (
              <select id={id} className={inputCls()} value={condition} onChange={(e) => setCondition(e.target.value)}>
                <option value="">All</option>
                {conditions.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Time of day">
            {(id) => (
              <select id={id} className={inputCls()} value={slot} onChange={(e) => setSlot(e.target.value as TimeSlot | "")}>
                <option value="">All</option>
                {(Object.keys(SLOT_LABEL) as TimeSlot[]).map((s) => (
                  <option key={s} value={s}>
                    {SLOT_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {!meds && <Spinner />}
        {meds && !filtered.length && <p className="m-0 text-ink-2">No medicines match.</p>}
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {filtered.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 rounded-2xl border-2 border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="m-0 text-[1.15em] font-bold">
                  {m.name} {m.dosage}
                </p>
                {!m.in_safety_database && (
                  <span className="inline-flex items-center gap-1 rounded-full border-2 border-warn-line bg-warn-bg px-2.5 py-0.5 font-bold text-warn-ink">
                    <TriangleAlert aria-hidden className="size-4" /> Unverified
                  </span>
                )}
              </div>
              <p className="m-0 text-ink-2">
                {formatHHMM(m.scheduled_time)} • {m.meal_instruction ?? "No meal note"} • {m.remaining_pills} pills left
                {m.condition_tag ? ` • ${m.condition_tag}` : ""}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => {
                    setEditing(m);
                    setFormOpen(true);
                  }}
                  icon={<Pencil aria-hidden className="size-5" />}
                >
                  Edit
                </Button>
                <Button variant="outline" size="md" onClick={() => setDeleting(m)} icon={<Trash2 aria-hidden className="size-5" />}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card aria-labelledby="refills" className="flex flex-col gap-3">
          <SectionTitle id="refills" Icon={Package}>
            Refill Countdown
          </SectionTitle>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {refills.map((m) => (
              <li key={m.id} className={cx("flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 p-3", m.needs_refill ? "border-due bg-due-soft" : "border-line")}>
                <span className="font-bold">{m.name}</span>
                <span className={cx("inline-flex items-center gap-1.5 font-bold", m.needs_refill ? "text-due" : "text-ink-2")}>
                  {m.needs_refill && <TriangleAlert aria-hidden className="size-5" />}
                  {m.days_left} {m.days_left === 1 ? "day" : "days"} left{m.needs_refill ? " — refill soon" : ""}
                </span>
              </li>
            ))}
            {!refills.length && <li className="text-ink-2">No medicines yet.</li>}
          </ul>
        </Card>

        <Card aria-labelledby="adherence" className="flex flex-col gap-3">
          <SectionTitle id="adherence" Icon={Activity}>
            Last 7 Days
          </SectionTitle>
          {adherence ? (
            <>
              <p className="m-0 text-[1.1em] font-bold">{adherence.taken_percent}% of doses taken</p>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {[...adherence.days].reverse().map((d) => {
                  const date = new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
                  const all = d.scheduled > 0 && d.taken === d.scheduled;
                  return (
                    <li key={d.date} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1.5 last:border-0">
                      <span>{date}</span>
                      <span className={cx("inline-flex items-center gap-1.5 font-bold", d.missed ? "text-missed" : all ? "text-taken" : "text-ink-2")}>
                        {d.missed ? <TriangleAlert aria-hidden className="size-5" /> : all ? <CircleCheck aria-hidden className="size-5" /> : null}
                        {d.scheduled ? `${d.taken} of ${d.scheduled} taken${d.missed ? `, ${d.missed} missed` : ""}` : "Nothing due"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <Spinner />
          )}
        </Card>
      </div>

      <Card aria-labelledby="contacts" className="flex flex-col gap-3">
        <SectionTitle id="contacts" Icon={UserRound}>
          Profile, Contacts & Health
        </SectionTitle>
        <dl className="m-0 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          <dt className="font-bold">Patient</dt>
          <dd className="m-0">
            {user.name}
            {user.preferred_name ? ` ("${user.preferred_name}")` : ""}
            {user.age ? `, ${user.age}` : ""}
            {user.gender && user.gender !== "prefer_not_to_say" ? `, ${user.gender[0].toUpperCase()}${user.gender.slice(1)}` : ""}
          </dd>
          <dt className="font-bold">Caregiver</dt>
          <dd className="m-0">{[user.caregiver_name, user.emergency_phone].filter(Boolean).join(" • ") || "Not set"}</dd>
          <dt className="font-bold">Doctor</dt>
          <dd className="m-0">{user.doctor_phone || "Not set"}</dd>
          <dt className="font-bold">Conditions</dt>
          <dd className="m-0">{user.conditions.join(", ") || "None listed"}</dd>
        </dl>
        <Button variant="outline" onClick={() => setProfileOpen(true)} icon={<Pencil aria-hidden className="size-5" />}>
          Edit Profile, Contacts & Health
        </Button>
      </Card>

      <DemoControls reload={() => void load()} />

      <MedicationFormModal
        open={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          void load();
          void refresh();
        }}
      />
      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
      <Modal
        open={!!deleting}
        title={`Remove ${deleting?.name ?? ""}?`}
        onClose={() => setDeleting(null)}
        closeLabel="Cancel"
        footer={
          <div className="grid gap-3 sm:grid-cols-2">
            <Button variant="danger" onClick={() => void confirmDelete()} icon={<Trash2 aria-hidden className="size-6" />}>
              Yes, Remove
            </Button>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
          </div>
        }
      >
        <p className="m-0">
          {deleting?.name} {deleting?.dosage} at {deleting ? formatHHMM(deleting.scheduled_time) : ""} will stop showing and stop reminding. Past history is kept.
        </p>
      </Modal>
    </div>
  );
}

export function CaregiverPortal() {
  const { isUnlocked } = useAuth();
  return isUnlocked ? <Unlocked /> : <LockedView />;
}
