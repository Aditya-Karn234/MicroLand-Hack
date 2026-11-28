/**
 * Current senior profile + Caregiver Lock.
 * `requireCaregiver()` opens the PIN modal from anywhere and resolves with a token (or null if cancelled).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "../services/api";
import { offlineCache } from "../services/offlineCache";
import { forgetBiometricPin, isNative, storage } from "../services/nativeBridge";
import type { User } from "../types/api";

interface AuthState {
  user: User | null;
  loading: boolean;
  setUser: (u: User) => void;
  signOut: () => Promise<void>;
  /** The saved profile no longer exists on the server: forget it on this device and explain why. */
  profileGone: () => Promise<void>;
  /** One calm message for the welcome screen (e.g. why the profile was removed). */
  notice: string | null;

  caregiverToken: string | null;
  isUnlocked: boolean;
  unlockWithPin: (pin: string) => Promise<string>;
  lock: () => void;
  requireCaregiver: () => Promise<string | null>;

  lockModalOpen: boolean;
  resolveLockModal: (token: string | null) => void;
}

const AuthCtx = createContext<AuthState | null>(null);
const USER_ID_KEY = "am.userId";
const GONE_NOTICE =
  "This profile was removed from the server, so this phone has forgotten it. Please start the demo again or create a new profile.";

/** Forget the profile on this device: saved id, offline cache, fingerprint PIN and alarms. */
async function clearDevice() {
  await storage.remove(USER_ID_KEY);
  await offlineCache.clearAll();
  await forgetBiometricPin();
  if (isNative()) await import("../services/nativeNotifications").then((n) => n.cancelAllAlarms()).catch(() => undefined);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [token, setToken] = useState<{ value: string; expires: number } | null>(null);
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const pending = useRef<((t: string | null) => void)[]>([]);
  const [, forceTick] = useState(0);

  // Restore profile: URL ?user= (demo links) > saved id > nothing (onboarding).
  useEffect(() => {
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("user") ?? (await storage.get(USER_ID_KEY));
      if (!id) return setLoading(false);
      try {
        const u = await api.getUser(id);
        setUserState(u);
        await storage.set(USER_ID_KEY, u.id);
        await offlineCache.setUser(u);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          await clearDevice();
          setNotice(GONE_NOTICE);
          return;
        }
        const cached = await offlineCache.getUser();
        if (cached && cached.id === id) setUserState(cached); // offline start
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Expire the caregiver session automatically.
  useEffect(() => {
    if (!token) return;
    const ms = token.expires - Date.now();
    const t = setTimeout(() => setToken(null), Math.max(0, ms));
    const tick = setInterval(() => forceTick((n) => n + 1), 30_000);
    return () => {
      clearTimeout(t);
      clearInterval(tick);
    };
  }, [token]);

  const setUser = useCallback((u: User) => {
    setUserState((prev) => {
      if (prev && prev.id !== u.id && isNative()) {
        void import("../services/nativeNotifications").then((n) => n.cancelAllAlarms()).catch(() => undefined);
      }
      return u;
    });
    setNotice(null);
    void storage.set(USER_ID_KEY, u.id);
    void offlineCache.setUser(u);
  }, []);

  const signOut = useCallback(async () => {
    setToken(null);
    setUserState(null);
    setNotice(null);
    await clearDevice();
  }, []);

  const profileGone = useCallback(async () => {
    setToken(null);
    setUserState(null);
    setNotice(GONE_NOTICE);
    await clearDevice();
  }, []);

  const unlockWithPin = useCallback(
    async (pin: string) => {
      if (!user) throw new Error("No profile");
      const res = await api.unlock(user.id, pin);
      setToken({ value: res.token, expires: new Date(res.expires_at).getTime() });
      return res.token;
    },
    [user],
  );

  const lock = useCallback(() => setToken(null), []);

  const isUnlocked = !!token && token.expires > Date.now();

  const requireCaregiver = useCallback((): Promise<string | null> => {
    if (token && token.expires > Date.now() + 5_000) return Promise.resolve(token.value);
    return new Promise((resolve) => {
      pending.current.push(resolve);
      setLockModalOpen(true);
    });
  }, [token]);

  const resolveLockModal = useCallback((t: string | null) => {
    setLockModalOpen(false);
    const waiters = pending.current;
    pending.current = [];
    waiters.forEach((w) => w(t));
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      setUser,
      signOut,
      profileGone,
      notice,
      caregiverToken: isUnlocked ? token!.value : null,
      isUnlocked,
      unlockWithPin,
      lock,
      requireCaregiver,
      lockModalOpen,
      resolveLockModal,
    }),
    [user, loading, setUser, signOut, profileGone, notice, isUnlocked, token, unlockWithPin, lock, requireCaregiver, lockModalOpen, resolveLockModal],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
