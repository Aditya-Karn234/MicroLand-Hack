/**
 * Tap-to-speak companion (CLAUDE.md §5.3). STT -> local intent router -> spoken + on-screen answer.
 * Provided once at the app root so the bottom-nav mic, Quick Help card and AI page share it.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { useNav } from "../context/NavContext";
import { useSchedule, type ActionResult } from "../context/ScheduleContext";
import { api, ApiError } from "../services/api";
import { speak, startListening, stopSpeaking, sttAvailable, unlockAudio } from "../services/nativeBridge";
import { HELP_TEXT, offlineSymptomAnswer, routeIntent } from "../lib/intents";
import type { TodayDose } from "../types/api";
import { useDoseNotifications } from "./useDoseNotifications";

export type VoicePhase = "closed" | "listening" | "thinking" | "response";

export interface VoiceResponse {
  text: string;
  tone: "info" | "success" | "warning";
  showCall?: boolean;
  callWho?: "caregiver" | "doctor";
  /** Answer came from the AI helper: show the "not a doctor" note. */
  fromAi?: boolean;
  confirm?: { label: string; dose: TodayDose; run: () => Promise<ActionResult> };
}

interface VoiceState {
  phase: VoicePhase;
  transcript: string;
  response: VoiceResponse | null;
  available: boolean;
  start: () => void;
  stop: () => void;
  close: () => void;
  ask: (text: string) => Promise<void>;
  confirm: () => Promise<void>;
  cancelConfirm: () => void;
  readAloud: () => void;
}

const VoiceCtx = createContext<VoiceState | null>(null);

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { doses, rules, take, undo } = useSchedule();
  const { snoozeDose } = useDoseNotifications();
  const { goto } = useNav();
  const [phase, setPhase] = useState<VoicePhase>("closed");
  const [transcript, setTranscript] = useState("");
  const [response, setResponse] = useState<VoiceResponse | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const locale = user?.voice_locale ?? "en-IN";

  const respond = useCallback(
    (r: VoiceResponse) => {
      setResponse(r);
      setPhase("response");
      void speak(r.text, locale);
    },
    [locale],
  );

  const ask = useCallback(
    async (text: string) => {
      setTranscript(text);
      setPhase("thinking");
      const intent = routeIntent(text, doses, rules);
      switch (intent.kind) {
        case "answer":
          return respond({ text: intent.text, tone: "info", showCall: intent.showCall });
        case "confirm_take":
          return respond({
            text: intent.text,
            tone: "warning",
            confirm: { label: "Yes, I took it", dose: intent.dose, run: () => take(intent.dose) },
          });
        case "confirm_undo":
          return respond({
            text: intent.text,
            tone: "warning",
            confirm: { label: "Yes, undo it", dose: intent.dose, run: () => undo(intent.dose) },
          });
        case "snooze": {
          const res = await snoozeDose(intent.dose);
          return respond({ text: res.message, tone: res.ok ? "success" : "warning", showCall: !res.ok });
        }
        case "call":
          return respond({ text: intent.text, tone: "info", showCall: true, callWho: intent.who });
        case "plan":
          setPhase("closed");
          stopSpeaking();
          goto("ai", { aiDraft: intent.query, autoSubmit: true });
          return;
        case "symptom": {
          try {
            if (!user) throw new Error("no user");
            const guidance = await api.symptom(user.id, intent.query);
            const g = guidance[0];
            return respond({ text: g.text, tone: "warning", showCall: g.show_call_caregiver });
          } catch {
            const g = offlineSymptomAnswer(intent.query, rules);
            return respond({ text: g.text, tone: "warning", showCall: g.showCall });
          }
        }
        case "ask": {
          if (!user) return;
          try {
            const r = await api.ask(user.id, intent.query);
            return respond({ text: r.answer, tone: r.show_call_caregiver ? "warning" : "info", showCall: r.show_call_caregiver, fromAi: r.source === "ai" });
          } catch {
            return respond({ text: `Sorry, I did not understand. ${HELP_TEXT}`, tone: "info" });
          }
        }
        case "refill": {
          if (!user) return;
          try {
            let meds = await api.refills(user.id);
            if (intent.names.length) meds = meds.filter((m) => intent.names.includes(m.name));
            else if (intent.conditionTag) meds = meds.filter((m) => (m.condition_tag ?? "").toLowerCase() === intent.conditionTag!.toLowerCase());
            // One line per medicine name (a medicine taken twice a day appears once).
            const seen = new Set<string>();
            const lines = meds
              .filter((m) => (seen.has(m.name) ? false : (seen.add(m.name), true)))
              .map(
                (m) =>
                  `${m.name} ${m.dosage}: ${m.remaining_pills} pills left, about ${m.days_left} ${m.days_left === 1 ? "day" : "days"}.` +
                  (m.needs_refill ? " Please ask your caregiver to refill it soon." : ""),
              );
            return respond({
              text: lines.length ? lines.join(" ") : "I could not find that medicine.",
              tone: meds.some((m) => m.needs_refill) ? "warning" : "info",
              showCall: meds.some((m) => m.needs_refill),
            });
          } catch (e) {
            return respond({
              text: e instanceof ApiError && e.isNetwork ? "I need the internet to check pill counts. Please try again later." : "Sorry, I could not check that right now.",
              tone: "warning",
            });
          }
        }
      }
    },
    [doses, rules, respond, take, undo, snoozeDose, goto, user],
  );

  const start = useCallback(() => {
    unlockAudio();
    stopSpeaking();
    stopRef.current?.();
    setTranscript("");
    setResponse(null);
    setPhase("listening");
    if (!sttAvailable()) {
      respond({ text: "Voice is not available in this browser. Please type your question below.", tone: "warning" });
      return;
    }
    stopRef.current = startListening({
      locale,
      onPartial: setTranscript,
      onFinal: (t) => void ask(t),
      onError: (msg) => respond({ text: msg, tone: "warning" }),
    });
  }, [locale, ask, respond]);

  const stop = useCallback(() => stopRef.current?.(), []);

  const close = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    stopSpeaking();
    setPhase("closed");
    setResponse(null);
    setTranscript("");
  }, []);

  const confirm = useCallback(async () => {
    const c = response?.confirm;
    if (!c) return;
    setPhase("thinking");
    const res = await c.run();
    respond({ text: res.message, tone: res.ok ? "success" : "warning", showCall: !res.ok });
  }, [response, respond]);

  const cancelConfirm = useCallback(() => respond({ text: "Okay, I did not change anything.", tone: "info" }), [respond]);

  const readAloud = useCallback(() => {
    if (response) void speak(response.text, locale);
  }, [response, locale]);

  useEffect(() => () => stopRef.current?.(), []);

  const value = useMemo<VoiceState>(
    () => ({ phase, transcript, response, available: sttAvailable(), start, stop, close, ask, confirm, cancelConfirm, readAloud }),
    [phase, transcript, response, start, stop, close, ask, confirm, cancelConfirm, readAloud],
  );
  return <VoiceCtx.Provider value={value}>{children}</VoiceCtx.Provider>;
}

export function useVoiceAssistant(): VoiceState {
  const ctx = useContext(VoiceCtx);
  if (!ctx) throw new Error("useVoiceAssistant must be inside VoiceProvider");
  return ctx;
}
