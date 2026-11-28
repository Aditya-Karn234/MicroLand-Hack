import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "in.aayumitra.app",
  appName: "AayuMitra",
  webDir: "dist",
  android: {
    // Production talks to the HTTPS Render backend only. (USB testing via `adb reverse` uses
    // http://localhost, which Android WebView already treats as secure.)
    allowMixedContent: false,
  },
  plugins: {
    // Edge-to-edge + safe areas are handled by @capacitor-community/safe-area (see its Capacitor 8 docs):
    // env(safe-area-inset-*) is correct on new WebViews; old WebViews get padded so nothing sits under
    // the status bar or the Home / Back / Recents bar.
    SystemBars: { insetsHandling: "disable" },
    SafeArea: { initialViewportFitCover: true, detectViewportFitCoverChanges: true },
    LocalNotifications: {
      smallIcon: "ic_stat_aayumitra",
      iconColor: "#0F766E",
      sound: "dose_chime.wav",
    },
  },
};

export default config;
