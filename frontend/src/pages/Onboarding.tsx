import { useState } from "react";
import { PlayCircle, UserPlus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import { Logo } from "../components/AppHeader";
import { GenderPicker } from "../components/GenderPicker";
import type { Gender } from "../types/api";
import { Button, Card, Field, InlineMessage, inputCls } from "../components/ui";

const CONDITIONS = ["BP", "Diabetes", "Heart", "Kidney", "Thyroid"];

export function Onboarding() {
  const { setUser, notice } = useAuth();
  const [mode, setMode] = useState<"welcome" | "create">("welcome");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", preferred_name: "", age: "", caregiver_name: "", emergency_phone: "", doctor_phone: "", pin: "", pin2: "" });
  const [conditions, setConditions] = useState<string[]>([]);
  const [gender, setGender] = useState<Gender | null>(null);

  const demo = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.seed();
      setUser(res.user);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not start the demo.");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!f.name.trim()) return setError("Please enter the name.");
    if (!/^\d{4}$/.test(f.pin)) return setError("The Caregiver PIN must be exactly 4 digits.");
    if (f.pin !== f.pin2) return setError("The two PINs do not match.");
    setBusy(true);
    setError(null);
    try {
      const u = await api.createUser({
        name: f.name.trim(),
        preferred_name: f.preferred_name.trim() || null,
        age: f.age ? Number(f.age) : null,
        gender,
        caregiver_name: f.caregiver_name.trim() || null,
        emergency_phone: f.emergency_phone.trim() || null,
        doctor_phone: f.doctor_phone.trim() || null,
        conditions,
        caregiver_pin: f.pin,
      });
      setUser(u);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not create the profile.");
    } finally {
      setBusy(false);
    }
  };

  const input = (key: keyof typeof f, label: string, opts: { hint?: string; type?: string; mode?: "tel" | "numeric" } = {}) => (
    <Field label={label} hint={opts.hint}>
      {(id, d) => (
        <input id={id} aria-describedby={d} type={opts.type ?? "text"} inputMode={opts.mode} className={inputCls()} value={f[key]} onChange={(e) => setF((s) => ({ ...s, [key]: e.target.value }))} />
      )}
    </Field>
  );

  return (
    <main className="pt-safe pb-safe px-page mx-auto flex min-h-dvh max-w-xl flex-col gap-6 py-8">
      <div className="flex flex-col items-center gap-3 text-center">
        <Logo className="size-32" />
        <h1 className="m-0 text-[2em] font-bold text-primary">AayuMitra</h1>
        <p className="m-0 text-[1.1em] text-ink-2">A calm companion for taking medicines on time, safely.</p>
      </div>

      {notice && !error && <InlineMessage>{notice}</InlineMessage>}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}

      {mode === "welcome" ? (
        <Card className="flex flex-col gap-3">
          <Button busy={busy} onClick={demo} icon={<PlayCircle aria-hidden className="size-6" />}>
            Try the Demo (Dadaji)
          </Button>
          <Button variant="outline" onClick={() => setMode("create")} icon={<UserPlus aria-hidden className="size-6" />}>
            Set Up a New Profile
          </Button>
          <p className="m-0 text-ink-2">The demo caregiver PIN is 1234.</p>
        </Card>
      ) : (
        <Card className="flex flex-col gap-4">
          <h2 className="text-heading m-0">New Profile</h2>
          {input("name", "Full name")}
          {input("preferred_name", "What should we call them?", { hint: "e.g. Dadaji, Amma" })}
          {input("age", "Age", { type: "number", mode: "numeric" })}
          <GenderPicker value={gender} onChange={setGender} />
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 font-bold">Health conditions</legend>
            <div className="flex flex-wrap gap-2">
              {CONDITIONS.map((c) => {
                const on = conditions.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setConditions((list) => (on ? list.filter((x) => x !== c) : [...list, c]))}
                    className={on ? "min-h-12 rounded-xl border-2 border-primary bg-primary px-4 font-bold text-on-primary" : "min-h-12 rounded-xl border-2 border-line bg-surface px-4 font-bold"}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {input("caregiver_name", "Caregiver name", { hint: "e.g. Rahul (son)" })}
          {input("emergency_phone", "Caregiver phone", { type: "tel", mode: "tel" })}
          {input("doctor_phone", "Doctor phone (optional)", { type: "tel", mode: "tel" })}
          {input("pin", "Caregiver PIN (4 digits)", { type: "password", mode: "numeric", hint: "Needed to add or change medicines." })}
          {input("pin2", "Type the PIN again", { type: "password", mode: "numeric" })}
          <div className="grid gap-3 sm:grid-cols-2">
            <Button busy={busy} onClick={create}>
              Create Profile
            </Button>
            <Button variant="outline" onClick={() => setMode("welcome")}>
              Back
            </Button>
          </div>
        </Card>
      )}
    </main>
  );
}
