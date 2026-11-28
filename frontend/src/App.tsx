import { Settings } from "lucide-react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { NavProvider, useNav } from "./context/NavContext";
import { ScheduleProvider } from "./context/ScheduleContext";
import { ThemeProvider } from "./context/ThemeContext";
import { DoseNotificationProvider } from "./hooks/useDoseNotifications";
import { useDeviceProfile } from "./hooks/useDeviceProfile";
import { VoiceProvider } from "./hooks/useVoiceAssistant";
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

function Shell() {
  const { user, loading } = useAuth();
  const { tab, goto } = useNav();
  const profile = useDeviceProfile();
  const mobile = profile.isMobileLayout;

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
