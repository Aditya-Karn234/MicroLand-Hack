import { useEffect, useRef } from "react";
import { Settings } from "lucide-react";
import { App as CapApp } from "@capacitor/app";
import { isNative } from "./services/nativeBridge";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { NavProvider, useNav } from "./context/NavContext";
import { ScheduleProvider } from "./context/ScheduleContext";
import { ThemeProvider } from "./context/ThemeContext";
import { DoseNotificationProvider } from "./hooks/useDoseNotifications";
import { useDeviceProfile } from "./hooks/useDeviceProfile";
import { useVoiceAssistant, VoiceProvider } from "./hooks/useVoiceAssistant";
import { AppHeader } from "./components/AppHeader";
import { BottomNav } from "./components/BottomNav";
import { CaregiverLockModal } from "./components/CaregiverLockModal";
import { DoseAlertBanner } from "./components/DoseAlertBanner";
import { OfflineBanner } from "./components/GreetingCard";
import { TopTabs } from "./components/TopTabs";
import { VoiceListeningBanner } from "./components/VoiceListeningBanner";
import { Button, cx, Spinner } from "./components/ui";
import { AIConcierge } from "./pages/AIConcierge";
import { CaregiverPortal } from "./pages/CaregiverPortal";
import { ElderlyHome } from "./pages/ElderlyHome";
import { MySchedule } from "./pages/MySchedule";
import { Onboarding } from "./pages/Onboarding";
import { ProfileSettings } from "./pages/ProfileSettings";

/** Android hardware Back: close what's open first, then go Home, then leave the app. */
function AndroidBackButton() {
  const voice = useVoiceAssistant();
  const { lockModalOpen, resolveLockModal } = useAuth();
  const { tab, goto } = useNav();
  const state = useRef({ voice, lockModalOpen, resolveLockModal, tab, goto });
  state.current = { voice, lockModalOpen, resolveLockModal, tab, goto };

  useEffect(() => {
    if (!isNative()) return;
    const handle = CapApp.addListener("backButton", () => {
      const s = state.current;
      const dialogClose = document.querySelector<HTMLButtonElement>('[role="dialog"] button[data-close]');
      if (s.voice.phase !== "closed") s.voice.close();
      else if (s.lockModalOpen) s.resolveLockModal(null);
      else if (dialogClose) dialogClose.click();
      else if (s.tab !== "home") s.goto("home");
      else void CapApp.minimizeApp();
    });
    return () => void handle.then((h) => h.remove());
  }, []);
  return null;
}

function Shell() {
  const { user, loading } = useAuth();
  const { tab, goto } = useNav();
  const profile = useDeviceProfile();
  const mobile = profile.isMobileLayout;

  // A new or switched profile always starts on Home (sign-out happens from "More", which would otherwise stick).
  const userId = user?.id;
  useEffect(() => {
    if (userId) goto("home");
  }, [userId, goto]);

  if (loading) return <Spinner label="Opening AayuMitra" />;
  if (!user) return <Onboarding />;

  const page =
    tab === "home" ? (
      <ElderlyHome profile={profile} />
    ) : tab === "schedule" ? (
      <MySchedule />
    ) : tab === "ai" ? (
      <AIConcierge />
    ) : tab === "caregiver" ? (
      <CaregiverPortal />
    ) : (
      <ProfileSettings />
    );

  return (
    <div className="min-h-dvh bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-xl focus:bg-surface focus:p-3">
        Skip to content
      </a>
      <AppHeader mobile={mobile} />
      {!mobile && <TopTabs />}
      <main id="main" className={cx("px-page mx-auto flex flex-col gap-5 pt-5", mobile ? "pb-nav max-w-xl" : "max-w-5xl pb-12")}>
        <OfflineBanner />
        <DoseAlertBanner stack={profile.stackButtons} />
        {page}
        {!mobile && tab !== "more" && (
          <div className="flex justify-end">
            <Button variant="ghost" size="md" onClick={() => goto("more")} icon={<Settings aria-hidden className="size-5" />}>
              Settings & About
            </Button>
          </div>
        )}
      </main>
      {mobile && <BottomNav />}
      <VoiceListeningBanner />
      <CaregiverLockModal />
      <AndroidBackButton />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <NavProvider>
          <ScheduleProvider>
            <DoseNotificationProvider>
              <VoiceProvider>
                <Shell />
              </VoiceProvider>
            </DoseNotificationProvider>
          </ScheduleProvider>
        </NavProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
