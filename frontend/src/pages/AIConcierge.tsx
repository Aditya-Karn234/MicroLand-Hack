import { useCallback, useEffect, useState } from "react";
import { MessageCircle, Mic, Sparkles, Square } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useNav } from "../context/NavContext";
import { api, ApiError } from "../services/api";
import { startListening, sttAvailable } from "../services/nativeBridge";
import type { AIPlanResponse } from "../types/api";
import { AIProposalCard } from "../components/AIProposalCard";
import { PrescriptionScanButton } from "../components/PrescriptionReviewModal";
import { SafetyDisclaimerBanner } from "../components/SafetyDisclaimerBanner";
import { Button, Card, cx, InlineMessage, inputCls } from "../components/ui";

const EXAMPLES = [
  "I have BP and diabetes meds — Telma 40 in the morning and Glycomet 500 twice a day. Make a simple schedule and precautions.",
  "Amlodipine 5mg before breakfast, Atorvastatin 10mg at night.",
];

/** Bounded AI helper: drafts only. Safety warnings come from the deterministic engine on the server. */
export function AIConcierge() {
  const { user } = useAuth();
  const { aiDraft, consumeAiDraft } = useNav();
  const [text, setText] = useState("");
  const [source, setSource] = useState<"voice_goal" | "text_goal">("text_goal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<AIPlanResponse | null>(null);
  const [listening, setListening] = useState<null | (() => void)>(null);

  const submit = useCallback(
    async (value: string, src: "voice_goal" | "text_goal") => {
      if (!user || !value.trim()) return;
      setBusy(true);
      setError(null);
      setPlan(null);
      try {
        setPlan(await api.planSchedule(user.id, value.trim(), src));
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "The helper could not answer right now. Please try again.");
      } finally {
        setBusy(false);
      }
    },
    [user],
  );

  // Arrived from the voice assistant ("make a simple schedule…").
  useEffect(() => {
    if (!aiDraft) return;
    setText(aiDraft.text);
    setSource("voice_goal");
    if (aiDraft.autoSubmit) void submit(aiDraft.text, "voice_goal");
    consumeAiDraft();
  }, [aiDraft, consumeAiDraft, submit]);

  const toggleMic = () => {
    if (listening) {
      listening();
      setListening(null);
      return;
    }
    const stop = startListening({
      locale: user?.voice_locale ?? "en-IN",
      onPartial: (t) => setText(t),
      onFinal: (t) => {
        setText(t);
        setSource("voice_goal");
        setListening(null);
      },
      onError: (m) => {
        setError(m);
        setListening(null);
      },
    });
    setListening(() => stop);
  };

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-heading m-0 flex items-center gap-2">
        <MessageCircle aria-hidden className="size-8 shrink-0 text-primary" /> Ask AI Helper
      </h1>
      {!plan && <SafetyDisclaimerBanner />}

      {!plan && (
        <Card className="flex flex-col gap-4">
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(text, source);
            }}
          >
            <label htmlFor="ai-input" className="font-bold">
              Tell me your medicines, and when you take them
            </label>
            <textarea
              id="ai-input"
              rows={4}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setSource("text_goal");
              }}
              className={cx(inputCls(), "resize-y")}
              placeholder={EXAMPLES[0]}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {sttAvailable() && (
                <Button
                  variant="outline"
                  onClick={toggleMic}
                  className={cx(listening && "animate-calm-pulse")}
                  icon={listening ? <Square aria-hidden className="size-6" /> : <Mic aria-hidden className="size-6" />}
                >
                  {listening ? "Stop listening" : "Speak instead"}
                </Button>
              )}
              <Button type="submit" busy={busy} disabled={!text.trim()} icon={<Sparkles aria-hidden className="size-6" />}>
                Make a Schedule
              </Button>
            </div>
          </form>
          <div className="border-t-2 border-line pt-4">
            <p className="m-0 mb-2 font-bold">Have the doctor's prescription?</p>
            <PrescriptionScanButton variant="outline" label={undefined} />
          </div>
          <div>
            <p className="m-0 mb-2 font-bold">Try an example:</p>
            <div className="flex flex-col gap-2">
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" onClick={() => setText(ex)} className="min-h-12 rounded-xl border-2 border-line bg-surface-2 p-3 text-left hover:border-primary">
                  {ex}
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {busy && <InlineMessage>Reading your message and checking our safety rules…</InlineMessage>}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {plan && (
        <AIProposalCard
          key={plan.plan_id}
          plan={plan}
          onDone={() => {
            setPlan(null);
            setText("");
          }}
        />
      )}
    </div>
  );
}
