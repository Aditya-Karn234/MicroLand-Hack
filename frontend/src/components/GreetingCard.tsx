import { CloudOff, RefreshCw, Sun } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSchedule } from "../context/ScheduleContext";
import { formatLongDate, formatTime } from "../lib/time";
import { Card } from "./ui";

export function OfflineBanner() {
  const { offline, pendingSync } = useSchedule();
  if (!offline && !pendingSync) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl border-2 border-line bg-surface-2 p-4 font-bold">
      {offline ? <CloudOff aria-hidden className="mt-0.5 size-6 shrink-0" /> : <RefreshCw aria-hidden className="mt-0.5 size-6 shrink-0" />}
      <p className="m-0">
        {offline ? "Offline Mode — Saved Schedule Shown." : ""}
        {pendingSync > 0 && ` ${pendingSync} ${pendingSync === 1 ? "change" : "changes"} will sync when the internet is back.`}
      </p>
    </div>
  );
}

export function GreetingCard({ inline = false }: { inline?: boolean }) {
  const { user } = useAuth();
  const { now } = useSchedule();
  const name = user?.preferred_name || user?.name || "";
  const h = now.getHours();
  const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";

  if (inline) {
    return (
      <div className="flex items-start gap-3">
        <Sun aria-hidden className="mt-1 size-9 shrink-0 text-due" />
        <div>
          <h1 className="text-heading m-0">Namaste {name}</h1>
          <p className="m-0 text-ink-2">
            {formatLongDate(now)} • {formatTime(now)} • {part}
          </p>
        </div>
      </div>
    );
  }
  return (
    <Card as="div" className="shadow-sm">
      <h1 className="m-0 text-[1.25em] font-bold">Namaste {name}</h1>
      <p className="m-0 text-ink-2">
        {formatLongDate(now)} • {formatTime(now)}
      </p>
    </Card>
  );
}
