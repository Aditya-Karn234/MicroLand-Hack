import { Lock, LockOpen, Moon, Sun } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useNav } from "../context/NavContext";
import { useTheme } from "../context/ThemeContext";
import { cx } from "./ui";

const iconBtn =
  "inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl border-2 border-line bg-surface px-3 font-bold text-ink hover:border-primary";

export function Logo({ className }: { className?: string }) {
  return <img src="/logo.svg" alt="" aria-hidden className={cx("shrink-0", className)} />;
}

export function AppHeader({ mobile }: { mobile: boolean }) {
  const { largeText, toggleLargeText, theme, toggleTheme } = useTheme();
  const { isUnlocked, lock } = useAuth();
  const { goto } = useNav();

  return (
    <header className={cx("pt-safe px-safe z-30 border-b-2 border-line bg-surface", !mobile && "sticky top-0")}>
      <div className={cx("mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3", !mobile && "max-w-5xl")}>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            goto("home");
          }}
          className="flex min-h-12 items-center gap-3 rounded-xl no-underline"
          aria-label="AayuMitra home"
        >
          <Logo className="size-12" />
          <span className="text-heading text-primary">AayuMitra</span>
        </a>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={toggleLargeText} aria-pressed={largeText} className={cx(iconBtn, largeText && "border-primary bg-primary-soft")}>
            {!mobile && <span>Large Text</span>}
            <span aria-hidden className="text-[1.25em] leading-none text-primary">
              Aa
            </span>
            {mobile && <span className="sr-only">Large Text</span>}
          </button>

          {!mobile && (
            <button type="button" onClick={toggleTheme} className={iconBtn} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
              {theme === "dark" ? <Sun aria-hidden className="size-6" /> : <Moon aria-hidden className="size-6" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => (isUnlocked ? lock() : goto("caregiver"))}
            className={cx(iconBtn, isUnlocked && "border-primary bg-primary-soft")}
            aria-label={isUnlocked ? "Caregiver mode is open. Tap to lock." : "Caregiver Lock"}
          >
            {isUnlocked ? <LockOpen aria-hidden className="size-6 text-primary" /> : <Lock aria-hidden className="size-6" />}
          </button>
        </div>
      </div>
    </header>
  );
}
