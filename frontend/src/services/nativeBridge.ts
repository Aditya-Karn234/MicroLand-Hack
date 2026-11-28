/**
 * Single place for device capabilities (CLAUDE.md §5.1). Every call is guarded by isNative()
 * and degrades gracefully in a desktop / mobile browser.
 */
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { Haptics } from "@capacitor/haptics";
import { TextToSpeech } from "@capacitor-community/text-to-speech";
import { SpeechRecognition } from "@capacitor-community/speech-recognition";
import { NativeBiometric } from "@capgo/capacitor-native-biometric";
import { SafeArea, SystemBarsStyle } from "@capacitor-community/safe-area";

export const isNative = (): boolean => Capacitor.isNativePlatform();

// ------------------------------------------------------------------ storage (offline cache)
export const storage = {
  async get(key: string): Promise<string | null> {
    if (isNative()) return (await Preferences.get({ key })).value;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    if (isNative()) return Preferences.set({ key, value });
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage full / private mode: app still works online */
    }
  },
  async remove(key: string): Promise<void> {
    if (isNative()) return Preferences.remove({ key });
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

// ------------------------------------------------------------------ text to speech
export const TTS_RATE = 0.85; // 15% slower than normal: clear and unhurried

export function ttsAvailable(): boolean {
  return isNative() || (typeof window !== "undefined" && "speechSynthesis" in window);
}

function pickVoice(locale: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === locale) ??
    voices.find((v) => v.lang.startsWith(locale.split("-")[0])) ??
    voices.find((v) => v.lang.startsWith("en"))
  );
}

export async function speak(text: string, locale = "en-IN"): Promise<void> {
  if (!text.trim()) return;
  if (isNative()) {
    try {
      await TextToSpeech.stop();
      await TextToSpeech.speak({ text, lang: locale, rate: TTS_RATE, pitch: 1, volume: 1 });
    } catch {
      /* no TTS engine for this language: the text is still on screen */
    }
    return;
  }
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = locale;
    u.rate = TTS_RATE;
    u.pitch = 1;
    const voice = pickVoice(locale);
    if (voice) u.voice = voice;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    synth.speak(u);
  });
}

export function stopSpeaking(): void {
  if (isNative()) void TextToSpeech.stop().catch(() => undefined);
  else if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

// ------------------------------------------------------------------ speech to text (tap-to-speak)
/* Minimal typings: the Web Speech API is not in every TS DOM lib. */
interface RecognitionResultLike {
  0: { transcript: string };
  isFinal: boolean;
}
interface RecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<RecognitionResultLike>;
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function sttAvailable(): boolean {
  return isNative() || recognitionCtor() !== null;
}

export interface ListenHandlers {
  locale: string;
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}

export const SILENCE_STOP_MS = 2500;
const NOTHING_HEARD = "I did not hear anything. Please tap the microphone and try again.";
const MIC_BLOCKED = "Please allow the microphone so AayuMitra can hear you.";

/** Android: native recognizer (stops by itself on silence) with live partial results. */
function startNativeListening(h: ListenHandlers): () => void {
  let transcript = "";
  let finished = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const handles: Promise<{ remove: () => Promise<void> }>[] = [];

  const finish = (error?: string) => {
    if (finished) return;
    finished = true;
    clearTimeout(silenceTimer);
    handles.forEach((p) => void p.then((x) => x.remove()).catch(() => undefined));
    if (error) h.onError(error);
    else if (transcript) h.onFinal(transcript);
    else h.onError(NOTHING_HEARD);
  };
  const stop = () => void SpeechRecognition.stop().catch(() => undefined).finally(() => finish());
  const armSilence = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(stop, SILENCE_STOP_MS);
  };

  (async () => {
    try {
      const perm = await SpeechRecognition.checkPermissions();
      if (perm.speechRecognition !== "granted") {
        const asked = await SpeechRecognition.requestPermissions();
        if (asked.speechRecognition !== "granted") return finish(MIC_BLOCKED);
      }
      if (!(await SpeechRecognition.available()).available) {
        return finish("Voice recognition is not available on this phone. Please type instead.");
      }
      handles.push(
        SpeechRecognition.addListener("partialResults", ({ matches }) => {
          if (matches?.[0]) {
            transcript = matches[0];
            h.onPartial(transcript);
            armSilence();
          }
        }),
      );
      handles.push(
        SpeechRecognition.addListener("listeningState", ({ status }) => {
          if (status === "stopped") setTimeout(() => finish(), 300); // let the last partial arrive
        }),
      );
      armSilence();
      await SpeechRecognition.start({ language: h.locale, maxResults: 1, partialResults: true, popup: false });
    } catch {
      finish(transcript ? undefined : "Sorry, I could not hear that clearly. Please try again.");
    }
  })();
  return stop;
}

/** Starts listening; auto-stops after 2.5 s of silence. Returns a stop() function. */
export function startListening(h: ListenHandlers): () => void {
  if (isNative()) return startNativeListening(h);
  const Ctor = recognitionCtor();
  if (!Ctor) {
    h.onError("Voice is not available in this browser. Please type instead, or use Chrome.");
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = h.locale;
  rec.interimResults = true;
  rec.continuous = true;
  rec.maxAlternatives = 1;

  let transcript = "";
  let finished = false;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const armSilence = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => rec.stop(), SILENCE_STOP_MS);
  };

  rec.onresult = (e) => {
    let finalText = "";
    let interim = "";
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    transcript = (finalText + " " + interim).trim();
    h.onPartial(transcript);
    armSilence();
  };
  rec.onerror = (e) => {
    if (finished) return;
    finished = true;
    clearTimeout(silenceTimer);
    h.onError(
      e.error === "not-allowed" || e.error === "service-not-allowed"
        ? MIC_BLOCKED
        : e.error === "no-speech"
          ? NOTHING_HEARD
          : "Sorry, I could not hear that clearly. Please try again.",
    );
  };
  rec.onend = () => {
    clearTimeout(silenceTimer);
    if (finished) return;
    finished = true;
    if (transcript) h.onFinal(transcript);
    else h.onError(NOTHING_HEARD);
  };

  try {
    rec.start();
    armSilence();
  } catch {
    h.onError("Voice could not start. Please try again.");
  }
  return () => rec.stop();
}

// ------------------------------------------------------------------ alerts: chime, notification, vibration
let chime: HTMLAudioElement | null = null;

/** Web only: on Android the notification channel plays dose_chime.wav itself. */
export async function playChime(times = 2): Promise<void> {
  if (isNative()) return;
  try {
    chime ??= new Audio("/sounds/dose_chime.wav");
    for (let i = 0; i < times; i++) {
      chime.currentTime = 0;
      await chime.play();
      await new Promise((r) => setTimeout(r, 2000));
    }
  } catch {
    /* Autoplay blocked until the user has tapped once; the on-screen banner still shows. */
  }
}

/** Call from a tap handler so later chimes are allowed to play (web). */
export function unlockAudio(): void {
  if (isNative()) return;
  chime ??= new Audio("/sounds/dose_chime.wav");
  chime.muted = true;
  chime
    .play()
    .then(() => {
      chime!.pause();
      chime!.muted = false;
      chime!.currentTime = 0;
    })
    .catch(() => {
      if (chime) chime.muted = false;
    });
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (isNative()) {
    const { requestNativeNotificationPermission } = await import("./nativeNotifications");
    return requestNativeNotificationPermission();
  }
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

/** Web only: on Android, reminders are scheduled as real local notifications instead. */
export function showSystemNotification(title: string, body: string, tag: string): void {
  if (isNative()) return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, tag, icon: "/logo.svg", requireInteraction: true });
  } catch {
    /* some mobile browsers only allow notifications from a service worker */
  }
}

export function vibrate(pattern: number[] = [400, 200, 400]): void {
  if (isNative()) {
    void Haptics.vibrate({ duration: 600 }).catch(() => undefined);
    return;
  }
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not supported */
  }
}

// ------------------------------------------------------------------ phone
export function callPhone(phone: string): void {
  // Capacitor hands tel: links to the Android dialer (no CALL_PHONE permission: nothing dials by itself).
  window.location.href = `tel:${phone.replace(/[^\d+]/g, "")}`;
}

// ------------------------------------------------------------------ biometrics (Caregiver Lock)
const BIOMETRIC_SERVER = "in.aayumitra.caregiver";

export async function biometricAvailable(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const res = await NativeBiometric.isAvailable();
    if (!res.isAvailable) return false;
    // Only offer fingerprint once a caregiver has unlocked with the PIN on this phone.
    await NativeBiometric.getCredentials({ server: BIOMETRIC_SERVER });
    return true;
  } catch {
    return false;
  }
}

/** After a successful PIN unlock, keep the PIN in the Android Keystore for fingerprint unlock. */
export async function rememberPinForBiometric(userId: string, pin: string): Promise<void> {
  if (!isNative()) return;
  try {
    if (!(await NativeBiometric.isAvailable()).isAvailable) return;
    await NativeBiometric.setCredentials({ server: BIOMETRIC_SERVER, username: userId, password: pin });
  } catch {
    /* fingerprint just won't be offered */
  }
}

/** Fingerprint prompt -> stored PIN (or null if cancelled / failed). */
export async function biometricPin(userId: string): Promise<string | null> {
  try {
    await NativeBiometric.verifyIdentity({
      title: "Caregiver Lock",
      subtitle: "Use your fingerprint to unlock",
      reason: "Unlock caregiver mode",
      negativeButtonText: "Use PIN instead",
    });
    const cred = await NativeBiometric.getCredentials({ server: BIOMETRIC_SERVER });
    return cred.username === userId ? cred.password : null;
  } catch {
    return null;
  }
}

export async function forgetBiometricPin(): Promise<void> {
  if (!isNative()) return;
  await NativeBiometric.deleteCredentials({ server: BIOMETRIC_SERVER }).catch(() => undefined);
}

// ------------------------------------------------------------------ safe areas & system bars
/**
 * Insets are handled by @capacitor-community/safe-area (env() values on new WebViews, WebView padding
 * on old ones). Here we only keep the status / navigation bar icons readable for the current theme.
 */
export function applySystemBarsTheme(theme: "light" | "dark"): void {
  if (!isNative()) return;
  void SafeArea.setSystemBarsStyle({ style: theme === "dark" ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
}

/** Escape hatch if a device reports insets wrongly: lets native code feed real pixel values to CSS. */
export function setNativeSafeAreas(topPx: number, bottomPx: number): void {
  const root = document.documentElement.style;
  root.setProperty("--native-safe-top", `${topPx}px`);
  root.setProperty("--native-safe-bottom", `${bottomPx}px`);
}
