import type { Gender } from "../types/api";
import { cx } from "./ui";

const OPTIONS: { value: Gender; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
];

/** Optional gender: big toggle buttons (no tiny radio dots for shaky hands). Tap again to clear. */
export function GenderPicker({ value, onChange }: { value: Gender | null; onChange: (g: Gender | null) => void }) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1.5 font-bold">Gender (optional)</legend>
      <div className="flex flex-wrap gap-2">
        {OPTIONS.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? null : o.value)}
              className={cx(
                "min-h-12 rounded-xl border-2 px-4 font-bold",
                on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
