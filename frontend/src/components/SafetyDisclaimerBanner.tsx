import { Info, Stethoscope } from "lucide-react";
import type { SafetyWarning } from "../types/api";
import { cx } from "./ui";

export const DISCLAIMER = "This assistant helps organize your schedule. It is not a doctor. Always follow your prescription.";

/** Persistent on every AI screen (CLAUDE.md Pillar B.2). */
export function SafetyDisclaimerBanner({ text = DISCLAIMER }: { text?: string }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-2xl border-2 border-line bg-surface-2 p-4">
      <Info aria-hidden className="mt-0.5 size-6 shrink-0 text-primary" />
      <p className="m-0 font-bold">{text}</p>
    </div>
  );
}

const SEVERITY_LABEL = { high: "Important", medium: "Please note", info: "Good to know" } as const;

/** "Ask Doctor / Pharmacist" warning. Always fully visible: never collapsed behind an accordion. */
export function WarningCard({ w }: { w: SafetyWarning }) {
  return (
    <article className={cx("rounded-r-2xl border-l-4 border-warn-line bg-warn-bg p-4 text-warn-ink", w.severity === "high" && "border-l-8")}>
      <p className="m-0 mb-1 inline-flex items-center gap-1.5 rounded-full border-2 border-warn-line px-2.5 py-0.5 text-[0.875em] font-bold">
        <Stethoscope aria-hidden className="size-4" /> {SEVERITY_LABEL[w.severity]}
      </p>
      <h4 className="m-0 text-[1.1em] font-bold">{w.title}</h4>
      <p className="m-0 mt-1">{w.detail}</p>
      <p className="m-0 mt-2 text-[0.9em] font-bold">
        Source: Local Safety Rule [{w.rule_id}]
        {w.related_medications.length ? ` • ${w.related_medications.join(", ")}` : ""}
      </p>
    </article>
  );
}
