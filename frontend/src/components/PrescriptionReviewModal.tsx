import { useRef, useState } from "react";
import { Camera, FileUp } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import { canUseCamera, captureWithCamera, fromFile, PrescriptionInputError, type PrescriptionFile } from "../services/prescriptionInput";
import type { AIPlanResponse } from "../types/api";
import { AIProposalCard } from "./AIProposalCard";
import { Button, InlineMessage, Modal } from "./ui";

/**
 * Verification gate for a scanned / uploaded prescription (CLAUDE.md §5.5):
 * the original next to editable fields, amber "hard to read" highlights, Caregiver Lock to approve.
 */
export function PrescriptionReviewModal({ plan, file, onClose }: { plan: AIPlanResponse | null; file: PrescriptionFile | null; onClose: () => void }) {
  return (
    <Modal open={!!plan} title="Check the Prescription" onClose={onClose} closeLabel="Close">
      {plan && (
        <div className="flex flex-col gap-4">
          {file?.previewUrl ? (
            <figure className="m-0 flex flex-col gap-2">
              <img src={file.previewUrl} alt="Your prescription photo" className="max-h-[50dvh] w-full rounded-xl border-2 border-line bg-white object-contain" />
              <figcaption className="text-ink-2">Compare each medicine below with this photo.</figcaption>
            </figure>
          ) : (
            file && <p className="m-0 text-ink-2">File: {file.name}. Keep the paper prescription next to you while checking.</p>
          )}
          <AIProposalCard key={plan.plan_id} plan={plan} scan onDone={onClose} />
        </div>
      )}
    </Modal>
  );
}

/** "Scan Prescription" (camera on Android) / "Upload Prescription" (file on web). Never on the Home screen. */
export function PrescriptionScanButton({ variant = "primary", label }: { variant?: "primary" | "outline"; label?: string }) {
  const { user } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<PrescriptionFile | null>(null);
  const [plan, setPlan] = useState<AIPlanResponse | null>(null);
  const native = canUseCamera();

  const send = async (f: PrescriptionFile) => {
    if (!user) return;
    setFile(f);
    setBusy(true);
    setError(null);
    try {
      setPlan(await api.parsePrescription(user.id, f.contentType, f.base64, f.name));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "We could not read this prescription. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setError(null);
    if (native) {
      const f = await captureWithCamera();
      if (f) await send(f);
    } else {
      input.current?.click();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Button variant={variant} busy={busy} onClick={() => void start()} icon={native ? <Camera aria-hidden className="size-6" /> : <FileUp aria-hidden className="size-6" />}>
        {busy ? "Reading the prescription…" : (label ?? (native ? "Scan Prescription" : "Upload Prescription"))}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={async (e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (!picked) return;
          try {
            await send(await fromFile(picked));
          } catch (err) {
            setError(err instanceof PrescriptionInputError ? err.message : "We could not open this file.");
          }
        }}
      />
      {!native && <p className="m-0 text-ink-2">Photo (JPG, PNG) or PDF, up to 10 MB.</p>}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <PrescriptionReviewModal
        plan={plan}
        file={file}
        onClose={() => {
          setPlan(null);
          setFile(null);
        }}
      />
    </div>
  );
}
