import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export type Tab = "home" | "schedule" | "ai" | "caregiver" | "more";

interface NavState {
  tab: Tab;
  goto: (tab: Tab, opts?: { aiDraft?: string; autoSubmit?: boolean }) => void;
  aiDraft: { text: string; autoSubmit: boolean } | null;
  consumeAiDraft: () => void;
}

const NavCtx = createContext<NavState | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [tab, setTab] = useState<Tab>("home");
  const [aiDraft, setAiDraft] = useState<NavState["aiDraft"]>(null);

  const goto = useCallback<NavState["goto"]>((t, opts) => {
    if (opts?.aiDraft) setAiDraft({ text: opts.aiDraft, autoSubmit: !!opts.autoSubmit });
    setTab(t);
    window.scrollTo({ top: 0 });
  }, []);
  const consumeAiDraft = useCallback(() => setAiDraft(null), []);

  const value = useMemo(() => ({ tab, goto, aiDraft, consumeAiDraft }), [tab, goto, aiDraft, consumeAiDraft]);
  return <NavCtx.Provider value={value}>{children}</NavCtx.Provider>;
}

export function useNav(): NavState {
  const ctx = useContext(NavCtx);
  if (!ctx) throw new Error("useNav must be inside NavProvider");
  return ctx;
}
