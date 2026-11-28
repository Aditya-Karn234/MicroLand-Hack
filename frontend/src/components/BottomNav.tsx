/**
 * Fixed 5-slot mobile nav (CLAUDE.md §3.4.A). Sits ABOVE the Android Home/Back/Recents bar:
 * bottom padding = safe-area inset. Its real height is published as --nav-h so page content
 * and floating UI are padded clear of it, even with Large Text / OS font scaling.
 */
import { useLayoutEffect, useRef } from "react";
import { CalendarDays, Ellipsis, House, Mic, UserRound } from "lucide-react";
import { useNav, type Tab } from "../context/NavContext";
import { useVoiceAssistant } from "../hooks/useVoiceAssistant";
import { cx } from "./ui";

function Slot({ tab, label, Icon }: { tab: Tab; label: string; Icon: typeof House }) {
  const { tab: active, goto } = useNav();
  const on = active === tab;
  return (
    <button
      type="button"
      onClick={() => goto(tab)}
      aria-current={on ? "page" : undefined}
      className={cx(
        "nav-label flex min-h-14 min-w-0 flex-1 basis-0 flex-col items-center justify-start gap-1 rounded-xl px-0.5 pt-1.5 pb-1 text-center leading-tight font-bold",
        on ? "text-primary" : "text-ink-2",
      )}
    >
      <Icon aria-hidden className={cx("size-7 shrink-0", on && "stroke-[2.5]")} />
      <span className="[overflow-wrap:normal]">{label}</span>
      {on && <span aria-hidden className="mt-0.5 h-1 w-8 rounded-full bg-primary" />}
    </button>
  );
}

export function BottomNav() {
  const ref = useRef<HTMLElement>(null);
  const voice = useVoiceAssistant();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const publish = () => document.documentElement.style.setProperty("--nav-h", `${el.getBoundingClientRect().height}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--nav-h");
    };
  }, []);

  return (
    <nav ref={ref} aria-label="Main" className="pb-safe px-safe fixed inset-x-0 bottom-0 z-40 border-t-2 border-line bg-surface">
      <div className="mx-auto flex max-w-xl items-start gap-1 px-1 pt-1 pb-1.5">
        <Slot tab="home" label="Home" Icon={House} />
        <Slot tab="schedule" label="My Schedule" Icon={CalendarDays} />
        <div className="nav-label flex min-w-0 flex-[1.35] basis-0 flex-col items-center gap-1 text-center">
          <button
            type="button"
            onClick={voice.start}
            className="-mt-7 flex size-16 shrink-0 items-center justify-center rounded-full border-4 border-surface bg-primary text-on-primary shadow-lg"
            aria-label="Speak to AayuMitra"
          >
            <Mic aria-hidden className="size-8" />
          </button>
          <span aria-hidden className="leading-tight font-bold text-primary [overflow-wrap:normal]">
            Speak to AayuMitra
          </span>
        </div>
        <Slot tab="caregiver" label="Caregiver" Icon={UserRound} />
        <Slot tab="more" label="More" Icon={Ellipsis} />
      </div>
    </nav>
  );
}
