import { useState } from "react";
import { Bell, ChevronRight, Info, Languages, LogOut, MessageCircle, Moon, Sun, Type } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useNav } from "../context/NavContext";
import { useTheme } from "../context/ThemeContext";
import { useDoseNotifications } from "../hooks/useDoseNotifications";
import { api } from "../services/api";
import type { VoiceLocale } from "../types/api";
import { Button, Card, cx, Modal } from "../components/ui";
import { DISCLAIMER } from "../components/SafetyDisclaimerBanner";

function Row({ Icon, label, children }: { Icon: typeof Sun; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-line py-3 last:border-0">
      <span className="flex items-center gap-2 font-bold">
        <Icon aria-hidden className="size-6 shrink-0 text-primary" /> {label}
      </span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx("min-h-12 rounded-xl border-2 px-4 font-bold", on ? "border-primary bg-primary text-on-primary" : "border-line bg-surface")}
    >
      {children}
    </button>
  );
}

/** "More" tab: settings anyone can change safely (no medication edits here). */
export function ProfileSettings() {
  const { theme, setTheme, largeText, setLargeText } = useTheme();
  const { user, setUser, signOut } = useAuth();
  const { goto } = useNav();
  const { enableAlerts } = useDoseNotifications();
  const [alertsMsg, setAlertsMsg] = useState<string | null>(null);
  const [confirmSwitch, setConfirmSwitch] = useState(false);

  const savePref = (patch: Partial<{ theme: "light" | "dark"; large_text: boolean; voice_locale: VoiceLocale }>) => {
    if (!user) return;
    api
      .updatePreferences(user.id, patch)
      .then(setUser)
      .catch(() => undefined); // offline: the local setting still applies
  };

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-heading m-0">More</h1>

      <Card className="flex flex-col gap-3">
        <button type="button" onClick={() => goto("ai")} className="flex min-h-14 items-center justify-between gap-3 rounded-xl text-left font-bold">
          <span className="flex items-center gap-2">
            <MessageCircle aria-hidden className="size-6 shrink-0 text-primary" /> Ask AI Helper
          </span>
          <ChevronRight aria-hidden className="size-6 shrink-0" />
        </button>
      </Card>

      <Card aria-label="Settings">
        <Row Icon={theme === "dark" ? Moon : Sun} label="Colours">
          <Choice
            on={theme === "light"}
            onClick={() => {
              setTheme("light");
              savePref({ theme: "light" });
            }}
          >
            Light
          </Choice>
          <Choice
            on={theme === "dark"}
            onClick={() => {
              setTheme("dark");
              savePref({ theme: "dark" });
            }}
          >
            Dark
          </Choice>
        </Row>
        <Row Icon={Type} label="Text size">
          <Choice
            on={!largeText}
            onClick={() => {
              setLargeText(false);
              savePref({ large_text: false });
            }}
          >
            Normal
          </Choice>
          <Choice
            on={largeText}
            onClick={() => {
              setLargeText(true);
              savePref({ large_text: true });
            }}
          >
            Large
          </Choice>
        </Row>
        <Row Icon={Languages} label="Voice language">
          {(["en-IN", "hi-IN"] as VoiceLocale[]).map((l) => (
            <Choice key={l} on={user?.voice_locale === l} onClick={() => savePref({ voice_locale: l })}>
              {l === "en-IN" ? "English (India)" : "हिन्दी / Hinglish"}
            </Choice>
          ))}
        </Row>
        <Row Icon={Bell} label="Reminder sound & alerts">
          <Button
            variant="outline"
            size="md"
            onClick={async () => setAlertsMsg((await enableAlerts()) ? "Alerts are on." : "Alerts are blocked in this browser. The in-app reminder will still show.")}
          >
            Turn on alerts
          </Button>
        </Row>
        {alertsMsg && <p role="status" className="m-0 pt-2 font-bold">{alertsMsg}</p>}
      </Card>

      <Card className="flex flex-col gap-3">
        <p className="m-0 flex items-start gap-2">
          <Info aria-hidden className="mt-0.5 size-6 shrink-0 text-primary" />
          <span>{DISCLAIMER}</span>
        </p>
        <Button variant="outline" onClick={() => setConfirmSwitch(true)} icon={<LogOut aria-hidden className="size-5" />}>
          Switch profile
        </Button>
      </Card>

      <Modal
        open={confirmSwitch}
        title="Switch profile?"
        onClose={() => setConfirmSwitch(false)}
        closeLabel="Cancel"
        footer={
          <div className="grid gap-3 sm:grid-cols-2">
            <Button onClick={() => void signOut()}>Yes, switch</Button>
            <Button variant="outline" onClick={() => setConfirmSwitch(false)}>
              Cancel
            </Button>
          </div>
        }
      >
        <p className="m-0">This phone will forget this profile. The medicines stay saved on the server.</p>
      </Modal>
    </div>
  );
}
