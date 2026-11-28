import { useEffect, useState } from "react";
import { Delete, Fingerprint, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { biometricAvailable, biometricHardwareReady, biometricPin, forgetBiometricPin, rememberPinForBiometric } from "../services/nativeBridge";
import { Button, cx, Modal } from "./ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"] as const;

/**
 * Caregiver Lock: large-keypad 4-digit PIN (tremor / dry-skin friendly).
 * Android: fingerprint unlock once the PIN has been used on this phone (PIN kept in the Keystore).
 */
export function CaregiverLockModal() {
  const { lockModalOpen, resolveLockModal, unlockWithPin, user } = useAuth();
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState(false);
  const [bioHint, setBioHint] = useState(false);

  const submit = async (value: string, viaBiometric = false) => {
    setBusy(true);
    setError(null);
    try {
      const token = await unlockWithPin(value);
      if (user && !viaBiometric) void rememberPinForBiometric(user.id, value);
      resolveLockModal(token);
    } catch (e) {
      if (viaBiometric && e instanceof ApiError && e.code === "wrong_pin") {
        // PIN was changed since the fingerprint was set up: forget it, use the keypad.
        void forgetBiometricPin();
        setBio(false);
        setError("Please enter the PIN once more. Fingerprint will work again after that.");
      } else {
        setError(e instanceof ApiError ? e.message : "Could not unlock. Please try again.");
      }
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  const tryBiometric = async () => {
    if (!user) return;
    const res = await biometricPin(user.id);
    if ("pin" in res) return void (await submit(res.pin, true));
    if (res.failed === "cancelled") return;
    setBio(false);
    setError(
      res.failed === "other_profile"
        ? "Fingerprint was set up for a different profile. Please enter the PIN once. Fingerprint will work after that."
        : "Fingerprint could not be used right now. Please enter the PIN.",
    );
  };

  useEffect(() => {
    if (!lockModalOpen) return;
    setPin("");
    setError(null);
    void biometricHardwareReady().then(setBioHint);
    if (!user) return;
    void biometricAvailable(user.id).then((ok) => {
      setBio(ok);
      if (ok) void tryBiometric(); // offer fingerprint straight away
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockModalOpen]);

  const press = (k: (typeof KEYS)[number]) => {
    if (busy) return;
    if (k === "clear") return setPin("");
    if (k === "back") return setPin((p) => p.slice(0, -1));
    if (pin.length >= 4) return;
    const next = pin + k;
    setPin(next);
    if (next.length === 4) void submit(next);
  };

  return (
    <Modal open={lockModalOpen} title="Caregiver Lock" onClose={() => resolveLockModal(null)} closeLabel="Cancel">
      <div className="flex flex-col items-center gap-4">
        <p className="m-0 flex items-center gap-2 self-start text-ink-2">
          <ShieldCheck aria-hidden className="size-6 shrink-0 text-primary" />
          For caregivers. Enter the 4-digit PIN to make changes.
        </p>

        <div className="flex gap-3" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cx("size-5 rounded-full border-2 border-ink", i < pin.length && "bg-ink")} />
          ))}
        </div>
        <p className="sr-only" aria-live="polite">
          {pin.length} of 4 digits entered
        </p>

        {error && (
          <p role="alert" className="m-0 w-full rounded-xl bg-missed-soft p-3 text-center font-bold text-missed">
            {error}
          </p>
        )}

        <div className="grid w-full max-w-xs grid-cols-3 gap-3">
          {KEYS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => press(k)}
              disabled={busy}
              aria-label={k === "back" ? "Delete last digit" : k === "clear" ? "Clear" : k}
              className={cx(
                "flex min-h-16 items-center justify-center rounded-2xl border-2 border-line bg-surface font-bold hover:border-primary disabled:opacity-60",
                /\d/.test(k) ? "text-[1.75em]" : "text-[1em]",
              )}
            >
              {k === "back" ? <Delete aria-hidden className="size-8" /> : k === "clear" ? "Clear" : k}
            </button>
          ))}
        </div>

        {!bio && bioHint && (
          <p className="m-0 text-center text-ink-2">Fingerprint unlock turns on after you unlock once with the PIN.</p>
        )}
        {bio && (
          <Button variant="outline" full onClick={() => void tryBiometric()} icon={<Fingerprint aria-hidden className="size-6" />}>
            Use Fingerprint
          </Button>
        )}
      </div>
    </Modal>
  );
}
