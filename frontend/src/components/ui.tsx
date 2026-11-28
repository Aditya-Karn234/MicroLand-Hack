/**
 * Senior-first primitives. Rules (CLAUDE.md §3.3 / §6):
 *  - min 56px (3.5rem) primary targets, 48px floor for secondary
 *  - no fixed heights, no truncation: text wraps, boxes grow
 *  - status = colour + icon + text, never colour alone
 */
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlarmClock, CircleAlert, CircleCheck, Clock, Loader2, TriangleAlert, X } from "lucide-react";
import type { DoseStatus } from "../types/api";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "outline" | "ghost" | "danger" | "success";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover border-2 border-primary hover:border-primary-hover",
  outline: "bg-surface text-ink border-2 border-line hover:border-primary",
  ghost: "bg-transparent text-primary border-2 border-transparent underline-offset-4 hover:underline",
  danger: "bg-missed text-white dark:text-[#2d0a0a] border-2 border-missed",
  success: "bg-taken text-white dark:text-[#052e16] border-2 border-taken",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "lg" | "md";
  icon?: ReactNode;
  busy?: boolean;
  full?: boolean;
}

export function Button({ variant = "primary", size = "lg", icon, busy, full, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-center font-bold leading-snug whitespace-normal break-words",
        "transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        size === "lg" ? "min-h-14 text-[1.0625em]" : "min-h-12 text-[1em]",
        full && "w-full",
        VARIANTS[variant],
        className,
      )}
    >
      {busy ? <Loader2 aria-hidden className="size-6 shrink-0 animate-spin" /> : icon}
      <span>{children}</span>
    </button>
  );
}

export function Card({ className, children, as: As = "section", ...rest }: { className?: string; children: ReactNode; as?: "section" | "div" | "article"; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <As {...rest} className={cx("rounded-2xl border-2 border-line bg-surface p-4 sm:p-5", className)}>
      {children}
    </As>
  );
}

const STATUS: Record<DoseStatus, { label: string; cls: string; Icon: typeof Clock }> = {
  due_now: { label: "Due Now", cls: "bg-due-soft text-due border-due", Icon: Clock },
  taken: { label: "Taken", cls: "bg-taken-soft text-taken border-taken", Icon: CircleCheck },
  missed: { label: "Missed", cls: "bg-missed-soft text-missed border-missed", Icon: TriangleAlert },
  snoozed: { label: "Snoozed", cls: "bg-surface-2 text-ink border-line", Icon: AlarmClock },
  upcoming: { label: "Later", cls: "bg-surface-2 text-ink-2 border-line", Icon: Clock },
};

export function StatusBadge({ status, label }: { status: DoseStatus; label?: string }) {
  const s = STATUS[status];
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-[0.9375em] font-bold leading-tight", s.cls)}>
      <s.Icon aria-hidden className="size-5 shrink-0" />
      <span>{label ?? s.label}</span>
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-10 text-ink-2">
      <Loader2 aria-hidden className="size-7 animate-spin" />
      <span>{label}…</span>
    </div>
  );
}

export function InlineMessage({ tone = "info", children }: { tone?: "info" | "error" | "success"; children: ReactNode }) {
  const map = {
    info: "border-line bg-surface-2 text-ink",
    error: "border-missed bg-missed-soft text-missed",
    success: "border-taken bg-taken-soft text-taken",
  };
  const Icon = tone === "success" ? CircleCheck : CircleAlert;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex items-start gap-2 rounded-xl border-2 p-3 font-bold", map[tone])}>
      <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
      <p className="m-0">{children}</p>
    </div>
  );
}

/**
 * Accessible modal. Bottom-anchored sheet on phones (padded above the Android nav bar),
 * centred dialog on larger screens. Never closes by itself.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  closeLabel = "Close",
}: {
  open: boolean;
  title: string;
  onClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);

  // Latest onClose without re-running the open/close effect. Re-running it on every render moved focus
  // back to the dialog, which closed the Android keyboard instantly (opening the keyboard resizes the
  // viewport -> re-render -> refocus). Focus the dialog ONCE, when it opens.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current?.();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-6" role="presentation">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="pb-safe flex max-h-[calc(100dvh-var(--safe-top)-0.5rem)] w-full flex-col rounded-t-3xl border-2 border-line bg-surface shadow-xl outline-none sm:max-h-[90dvh] sm:max-w-lg sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3 border-b-2 border-line px-5 pt-5 pb-3">
          <h2 id={titleId} className="text-heading m-0">
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              data-close
              onClick={onClose}
              className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1 rounded-xl border-2 border-line px-3 font-bold"
            >
              <X aria-hidden className="size-6" />
              <span className="sr-only sm:not-sr-only">{closeLabel}</span>
            </button>
          )}
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t-2 border-line px-5 pt-4 pb-5">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  warn,
  children,
}: {
  label: string;
  hint?: string;
  warn?: string;
  children: (id: string, describedBy?: string) => ReactNode;
}) {
  const id = useId();
  const hintId = hint || warn ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      {children(id, hintId)}
      {warn ? (
        <p id={hintId} className="m-0 flex items-start gap-1.5 font-bold text-warn-ink">
          <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" /> {warn}
        </p>
      ) : hint ? (
        <p id={hintId} className="m-0 text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const inputCls = (warn?: boolean) =>
  cx(
    "min-h-14 w-full rounded-xl border-2 bg-surface px-4 py-3 text-ink placeholder:text-ink-2/70",
    warn ? "border-warn-line bg-warn-bg" : "border-line focus:border-primary",
  );
