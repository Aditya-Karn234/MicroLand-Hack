import { Lock, MessageCircle, Pill } from "lucide-react";
import { useNav, type Tab } from "../context/NavContext";
import { cx } from "./ui";

const TABS: { tab: Tab; label: string; Icon: typeof Pill }[] = [
  { tab: "home", label: "Today's Pills", Icon: Pill },
  { tab: "ai", label: "Ask AI Helper", Icon: MessageCircle },
  { tab: "caregiver", label: "Caregiver Lock", Icon: Lock },
];

/** Desktop / tablet: three calm top tabs (CLAUDE.md §3.4.B). */
export function TopTabs() {
  const { tab, goto } = useNav();
  return (
    <nav aria-label="Main" className="border-b-2 border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap gap-2 px-4">
        {TABS.map(({ tab: t, label, Icon }) => {
          const on = tab === t || (t === "home" && tab === "schedule");
          return (
            <button
              key={t}
              type="button"
              onClick={() => goto(t)}
              aria-current={on ? "page" : undefined}
              className={cx(
                "-mb-0.5 inline-flex min-h-14 items-center gap-2 border-b-4 px-3 py-2 font-bold",
                on ? "border-primary text-primary" : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              <Icon aria-hidden className="size-6 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
