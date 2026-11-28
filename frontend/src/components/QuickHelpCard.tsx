import { Mic } from "lucide-react";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { Card } from "./ui";
import { CallCaregiverButton } from "./CallCaregiverButton";

/** Desktop right column: big voice button + Call Caregiver (CLAUDE.md §3.4.B). */
export function QuickHelpCard() {
  const v = useVoiceAssistant();
  return (
    <Card aria-labelledby="quick-help" className="flex flex-col items-center gap-5 text-center lg:sticky lg:top-28">
      <h2 id="quick-help" className="m-0 self-start text-[1.2em] font-bold">
        Quick Help
      </h2>
      <button
        type="button"
        onClick={v.start}
        className="flex aspect-square w-40 max-w-full flex-col items-center justify-center gap-2 rounded-full bg-primary p-4 text-center font-bold text-on-primary shadow-md hover:bg-primary-hover"
      >
        <Mic aria-hidden className="size-10 shrink-0" />
        <span className="leading-tight">Speak to AayuMitra</span>
      </button>
      <p className="m-0 text-ink-2">Tap once and ask, like “What is my next medicine?”</p>
      <CallCaregiverButton />
    </Card>
  );
}
