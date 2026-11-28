import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { applySystemBarsTheme, storage } from "../services/nativeBridge";
import type { Theme } from "../types/api";

interface ThemeState {
  theme: Theme;
  largeText: boolean;
  setTheme: (t: Theme) => void;
  toggleTheme: () => void;
  setLargeText: (v: boolean) => void;
  toggleLargeText: () => void;
}

const ThemeCtx = createContext<ThemeState | null>(null);

const urlParams = () => new URLSearchParams(window.location.search);

function initialTheme(): Theme {
  const fromUrl = urlParams().get("theme");
  if (fromUrl === "light" || fromUrl === "dark") return fromUrl;
  try {
    const saved = localStorage.getItem("am.theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* ignore */
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function initialLarge(): boolean {
  const fromUrl = urlParams().get("large");
  if (fromUrl !== null) return fromUrl === "1";
  try {
    return localStorage.getItem("am.largeText") === "1";
  } catch {
    return false;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [largeText, setLargeState] = useState<boolean>(initialLarge);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#111827" : "#0F766E");
    void storage.set("am.theme", theme);
    applySystemBarsTheme(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle("large-text", largeText);
    void storage.set("am.largeText", largeText ? "1" : "0");
  }, [largeText]);

  const setTheme = useCallback((t: Theme) => setThemeState(t), []);
  const toggleTheme = useCallback(() => setThemeState((t) => (t === "dark" ? "light" : "dark")), []);
  const setLargeText = useCallback((v: boolean) => setLargeState(v), []);
  const toggleLargeText = useCallback(() => setLargeState((v) => !v), []);

  const value = useMemo(
    () => ({ theme, largeText, setTheme, toggleTheme, setLargeText, toggleLargeText }),
    [theme, largeText, setTheme, toggleTheme, setLargeText, toggleLargeText],
  );
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error("useTheme must be inside ThemeProvider");
  return ctx;
}
