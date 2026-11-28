import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, type DoseActionBody } from "../services/api";
import { offlineCache } from "../services/offlineCache";
import { MAX_SNOOZES, SNOOZE_MINUTES, toLocalIso, withDerivedStatus } from "../lib/time";
import type { SafetyRules, TodayDose, TodaySchedule } from "../types/api";
import { useAuth } from "./AuthContext";

export interface ActionResult {
  ok: boolean;
  message: string;
  queuedOffline?: boolean;
}

interface ScheduleState {
  doses: TodayDose[];
  loading: boolean;
  offline: boolean;
  pendingSync: number;
  now: Date;
  rules: SafetyRules | null;
  refresh: () => Promise<void>;
  take: (dose: TodayDose) => Promise<ActionResult>;
  undo: (dose: TodayDose) => Promise<ActionResult>;
  snooze: (dose: TodayDose) => Promise<ActionResult>;
}

const ScheduleCtx = createContext<ScheduleState | null>(null);

const POLL_MS = 60_000;
const TICK_MS = 10_000;

const todayIso = () => toLocalIso(new Date()).slice(0, 10);
const doseKey = (d: Pick<TodayDose, "medication_id" | "scheduled_for">) => `${d.medication_id}|${d.scheduled_for}`;

/** A cached schedule from an earlier day: same medicines, fresh statuses for today. */
function rebaseToToday(s: TodaySchedule): TodaySchedule {
  const today = todayIso();
  if (s.date === today) return s;
  return {
    ...s,
    date: today,
    doses: s.doses.map((d) => ({
      ...d,
      scheduled_for: `${today}T${d.scheduled_for.slice(11)}`,
      status: "upcoming",
      taken_at: null,
      snoozed_until: null,
      snooze_count: 0,
    })),
  };
}

export function ScheduleProvider({ children }: { children: ReactNode }) {
  const { user, profileGone } = useAuth();
  const [schedule, setSchedule] = useState<TodaySchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [pendingSync, setPendingSync] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [rules, setRules] = useState<SafetyRules | null>(null);
  const userId = user?.id;
  const scheduleRef = useRef<TodaySchedule | null>(null);
  scheduleRef.current = schedule;

  const save = useCallback((s: TodaySchedule) => {
    setSchedule(s);
    void offlineCache.setToday(s);
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const flushed = await offlineCache.flush();
      setPendingSync(flushed.remaining);
      const fresh = await api.today(userId);
      save(fresh);
      setOffline(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === "user_not_found") {
        // Deleted on the server (e.g. an old demo profile): don't pretend to be offline forever.
        void profileGone();
        return;
      }
      if (e instanceof ApiError && e.isNetwork) {
        setOffline(true);
        if (!scheduleRef.current) {
          const cached = await offlineCache.getToday();
          if (cached && cached.user_id === userId) setSchedule(rebaseToToday(cached));
        }
      }
    } finally {
      setLoading(false);
      setNow(new Date());
    }
  }, [userId, save, profileGone]);

  // Initial load: show cache instantly, then fetch.
  useEffect(() => {
    if (!userId) {
      setSchedule(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    (async () => {
      const cached = await offlineCache.getToday();
      if (cached && cached.user_id === userId) setSchedule(rebaseToToday(cached));
      setPendingSync((await offlineCache.queue()).length);
      await refresh();
    })();
    // Safety rules for offline voice answers.
    api
      .rules()
      .then((r) => {
        setRules(r);
        void offlineCache.setRules(r);
      })
      .catch(async () => setRules(await offlineCache.getRules()));
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    const poll = setInterval(() => void refresh(), POLL_MS);
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    const onOnline = () => void refresh();
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, refresh]);

  const replaceDose = useCallback(
    (updated: TodayDose) => {
      const s = scheduleRef.current;
      if (!s) return;
      save({ ...s, doses: s.doses.map((d) => (doseKey(d) === doseKey(updated) ? updated : d)) });
    },
    [save],
  );

  const runAction = useCallback(
    async (
      kind: "taken" | "undo" | "snooze",
      dose: TodayDose,
      optimistic: (d: TodayDose) => TodayDose,
      offlineMessage: string,
    ): Promise<ActionResult> => {
      const body: DoseActionBody = {
        medication_id: dose.medication_id,
        scheduled_for: dose.scheduled_for,
        actioned_at: toLocalIso(new Date()),
      };
      try {
        const res = kind === "taken" ? await api.taken(body) : kind === "undo" ? await api.undo(body) : await api.snooze(body);
        replaceDose(res.dose);
        setOffline(false);
        return { ok: true, message: res.message };
      } catch (e) {
        if (e instanceof ApiError && e.isNetwork) {
          await offlineCache.enqueue({ kind, body, queuedAt: body.actioned_at! });
          setPendingSync((n) => n + 1);
          setOffline(true);
          replaceDose(optimistic(dose));
          return { ok: true, message: offlineMessage, queuedOffline: true };
        }
        void refresh();
        return { ok: false, message: e instanceof ApiError ? e.message : "Something went wrong. Please try again." };
      }
    },
    [replaceDose, refresh],
  );

  const take = useCallback(
    (dose: TodayDose) => {
      if (dose.status === "taken") {
        return Promise.resolve({ ok: false, message: `You already took ${dose.name} ${dose.dosage}. Do not take another one now.` });
      }
      return runAction(
        "taken",
        dose,
        (d) => ({ ...d, status: "taken", taken_at: toLocalIso(new Date()) }),
        `${dose.name} is marked as taken on this phone. It will sync when the internet is back.`,
      );
    },
    [runAction],
  );

  const undo = useCallback(
    (dose: TodayDose) =>
      runAction(
        "undo",
        dose,
        (d) => ({ ...d, status: "upcoming", taken_at: null }),
        `Okay. ${dose.name} is marked as not taken yet.`,
      ),
    [runAction],
  );

  const snooze = useCallback(
    (dose: TodayDose) => {
      if (dose.snooze_count >= MAX_SNOOZES) {
        return Promise.resolve({
          ok: false,
          message: `You have snoozed ${dose.name} ${MAX_SNOOZES} times. Please take it now, or call your caregiver.`,
        });
      }
      return runAction(
        "snooze",
        dose,
        (d) => ({
          ...d,
          status: "snoozed",
          snooze_count: d.snooze_count + 1,
          snoozed_until: toLocalIso(new Date(Date.now() + SNOOZE_MINUTES * 60_000)),
        }),
        `Okay, I will remind you again in ${SNOOZE_MINUTES} minutes for ${dose.name}.`,
      );
    },
    [runAction],
  );

  const doses = useMemo(() => (schedule?.doses ?? []).map((d) => withDerivedStatus(d, now)), [schedule, now]);

  const value = useMemo<ScheduleState>(
    () => ({ doses, loading, offline, pendingSync, now, rules, refresh, take, undo, snooze }),
    [doses, loading, offline, pendingSync, now, rules, refresh, take, undo, snooze],
  );
  return <ScheduleCtx.Provider value={value}>{children}</ScheduleCtx.Provider>;
}

export function useSchedule(): ScheduleState {
  const ctx = useContext(ScheduleCtx);
  if (!ctx) throw new Error("useSchedule must be inside ScheduleProvider");
  return ctx;
}
