/**
 * Offline cache + action queue.
 * Seniors must see today's schedule and tap "I Took This" with no internet (CLAUDE.md §5.1.4).
 * Storage goes through nativeBridge.storage (localStorage on web, Capacitor Preferences on Android).
 */
import { api, ApiError, type DoseActionBody } from "./api";
import { storage } from "./nativeBridge";
import type { SafetyRules, TodaySchedule, User } from "../types/api";

const K = {
  user: "am.user",
  today: "am.today",
  rules: "am.rules",
  queue: "am.queue",
};

export type QueuedAction = { kind: "taken" | "undo" | "snooze"; body: DoseActionBody; queuedAt: string };

async function readJson<T>(key: string): Promise<T | null> {
  const raw = await storage.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const offlineCache = {
  getUser: () => readJson<User>(K.user),
  setUser: (u: User) => storage.set(K.user, JSON.stringify(u)),

  getToday: () => readJson<TodaySchedule>(K.today),
  setToday: (t: TodaySchedule) => storage.set(K.today, JSON.stringify(t)),

  getRules: () => readJson<SafetyRules>(K.rules),
  setRules: (r: SafetyRules) => storage.set(K.rules, JSON.stringify(r)),

  async queue(): Promise<QueuedAction[]> {
    return (await readJson<QueuedAction[]>(K.queue)) ?? [];
  },
  async enqueue(action: QueuedAction) {
    const q = await this.queue();
    q.push(action);
    await storage.set(K.queue, JSON.stringify(q));
  },

  /** Replays queued actions in order. Conflicts (e.g. already taken) are dropped; network errors stop the replay. */
  async flush(): Promise<{ synced: number; remaining: number }> {
    const q = await this.queue();
    let synced = 0;
    while (q.length) {
      const action = q[0];
      try {
        const body = { ...action.body, synced_from_offline: true };
        if (action.kind === "taken") await api.taken(body);
        else if (action.kind === "undo") await api.undo(body);
        else await api.snooze(body);
        synced++;
      } catch (e) {
        if (e instanceof ApiError && e.isNetwork) break;
        // 4xx: the server already knows better (e.g. dose already taken on another device). Drop it.
      }
      q.shift();
      await storage.set(K.queue, JSON.stringify(q));
    }
    return { synced, remaining: q.length };
  },

  async clearAll() {
    await Promise.all(Object.values(K).map((k) => storage.remove(k)));
  },
};
