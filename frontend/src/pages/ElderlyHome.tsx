import { CircleCheck } from "lucide-react";
import { useSchedule } from "../context/ScheduleContext";
import type { DeviceProfile } from "../hooks/useDeviceProfile";
import { DoseSections } from "../components/SeniorDoseCard";
import { GreetingCard } from "../components/GreetingCard";
import { QuickHelpCard } from "../components/QuickHelpCard";
import { Spinner } from "../components/ui";

/** Default senior screen: one primary job — today's pills. No scanner, no tables, no sidebar. */
export function ElderlyHome({ profile }: { profile: DeviceProfile }) {
  const { doses, loading } = useSchedule();
  const allDone = doses.length > 0 && doses.every((d) => d.status === "taken");

  const feed = loading && !doses.length ? (
    <Spinner label="Loading today's medicines" />
  ) : (
    <>
      {allDone && (
        <p role="status" className="m-0 flex items-center gap-2 rounded-2xl border-2 border-taken bg-taken-soft p-4 font-bold text-taken">
          <CircleCheck aria-hidden className="size-7 shrink-0" /> All of today's medicines are taken. Well done!
        </p>
      )}
      <DoseSections doses={doses} stack={profile.stackButtons} emptyText="No medicines yet. Ask your caregiver to add them in the Caregiver tab." />
    </>
  );

  if (profile.isMobileLayout) {
    return (
      <div className="flex flex-col gap-5">
        <GreetingCard />
        {feed}
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="flex flex-col gap-5 lg:col-span-8">
        <GreetingCard inline />
        {feed}
      </div>
      <aside className="lg:col-span-4" aria-label="Quick help">
        <QuickHelpCard />
      </aside>
    </div>
  );
}
