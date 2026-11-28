import { useState } from "react";
import { Check, Mic, Send, Square, Volume2, X } from "lucide-react";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { HELP_TEXT } from "../lib/intents";
import { Button, cx, inputCls, Modal } from "./ui";
import { CallCaregiverButton } from "./CallCaregiverButton";

const TONE = {
  info: "border-line bg-surface-2",
  success: "border-taken bg-taken-soft",
  warning: "border-warn-line bg-warn-bg text-warn-ink",
};

/** Tap-to-speak sheet: never hold-to-talk. Live transcript, explicit Stop, spoken + written answer. */
export function VoiceListeningBanner() {
  const v = useVoiceAssistant();
  const [typed, setTyped] = useState("");
  if (v.phase === "closed") return null;

  const title = v.phase === "listening" ? "Listening…" : v.phase === "thinking" ? "One moment…" : "AayuMitra";

  return (
    <Modal open title={title} onClose={v.close}>
      <div className="flex flex-col gap-4">
        {v.phase === "listening" && (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="animate-calm-pulse flex size-24 items-center justify-center rounded-full bg-primary text-on-primary">
              <Mic aria-hidden className="size-12" />
            </div>
            <p aria-live="polite" className="m-0 min-h-[1.5em] text-[1.375em] font-bold break-words">
              {v.transcript || "Speak now. I am listening."}
            </p>
            <Button full onClick={v.stop} icon={<Square aria-hidden className="size-6" />}>
              Stop
            </Button>
            <p className="m-0 text-ink-2">I stop by myself when you pause.</p>
          </div>
        )}

        {v.phase === "thinking" && (
          <p aria-live="polite" className="m-0 text-[1.25em] font-bold break-words">
            “{v.transcript}”
          </p>
        )}

        {v.phase === "response" && v.response && (
          <>
            {v.transcript && (
              <p className="m-0 text-ink-2">
                You said: <span className="font-bold text-ink">“{v.transcript}”</span>
              </p>
            )}
            <div aria-live="assertive" className={cx("rounded-2xl border-2 p-4 text-[1.2em] font-bold", TONE[v.response.tone])}>
              {v.response.text}
            </div>
            {v.response.fromAi && (
              <p className="m-0 text-ink-2">AI helper answer from your medicine list. It is not a doctor. Always follow your prescription.</p>
            )}

            {v.response.confirm ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Button onClick={() => void v.confirm()} icon={<Check aria-hidden className="size-6" />}>
                  {v.response.confirm.label}
                </Button>
                <Button variant="outline" onClick={v.cancelConfirm} icon={<X aria-hidden className="size-6" />}>
                  Cancel
                </Button>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="outline" onClick={v.readAloud} icon={<Volume2 aria-hidden className="size-6" />}>
                  Listen again
                </Button>
                <Button onClick={v.start} icon={<Mic aria-hidden className="size-6" />}>
                  Ask again
                </Button>
              </div>
            )}
            {v.response.showCall && <CallCaregiverButton who={v.response.callWho ?? "caregiver"} variant={v.response.callWho ? "primary" : "outline"} />}
          </>
        )}

        {v.phase !== "listening" && (
          <form
            className="flex flex-col gap-2 border-t-2 border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim()) {
                void v.ask(typed.trim());
                setTyped("");
              }
            }}
          >
            <label htmlFor="voice-typed" className="font-bold">
              Or type your question
            </label>
            <div className="flex flex-wrap gap-2">
              <input id="voice-typed" value={typed} onChange={(e) => setTyped(e.target.value)} className={cx(inputCls(), "min-w-0 flex-1 basis-52")} placeholder="Did I take my morning pill?" />
              <Button type="submit" icon={<Send aria-hidden className="size-6" />}>
                Ask
              </Button>
            </div>
            <p className="m-0 text-ink-2">{HELP_TEXT}</p>
          </form>
        )}
      </div>
    </Modal>
  );
}
