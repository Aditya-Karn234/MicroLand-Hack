/**
 * Single place for device capabilities (CLAUDE.md §5.1). Every call degrades gracefully in a
 * desktop browser. Phase 3 adds Capacitor plugin branches behind `isNative()`.
 */
import { Capacitor } from "@capacitor/core";

export const isNative = (): boolean => Capacitor.isNativePlatform();

// ------------------------------------------------------------------ storage
export const storage = {
  async get(key: string): Promise<string | null> {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage full / private mode: app still works online */
    }
  },
  async remove(key: string): Promise<void> {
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
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function pickVoice(locale: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === locale) ??
    voices.find((v) => v.lang.startsWith(locale.split("-")[0])) ??
    voices.find((v) => v.lang.startsWith("en"))
  );
}

export function speak(text: string, locale = "en-IN"): Promise<void> {
  return new Promise((resolve) => {
    if (!ttsAvailable() || !text.trim()) return resolve();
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
  if (ttsAvailable()) window.speechSynthesis.cancel();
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
  return recognitionCtor() !== null;
}

export interface ListenHandlers {
  locale: string;
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}

export const SILENCE_STOP_MS = 2500;

/** Starts listening; auto-stops after 2.5 s of silence. Returns a stop() function. */
export function startListening(h: ListenHandlers): () => void {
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
    const msg =
      e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "Please allow the microphone so AayuMitra can hear you."
        : e.error === "no-speech"
          ? "I did not hear anything. Please tap the microphone and try again."
          : "Sorry, I could not hear that clearly. Please try again.";
    h.onError(msg);
  };
  rec.onend = () => {
    clearTimeout(silenceTimer);
    if (finished) return;
    finished = true;
    if (transcript) h.onFinal(transcript);
    else h.onError("I did not hear anything. Please tap the microphone and try again.");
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

export async function playChime(times = 2): Promise<void> {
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

/** Call from a tap handler so later chimes are allowed to play. */
export function unlockAudio(): void {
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
  if (typeof Notification === "undefined") return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

export function showSystemNotification(title: string, body: string, tag: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, tag, icon: "/logo.svg", requireInteraction: true });
  } catch {
    /* some mobile browsers only allow notifications from a service worker */
  }
}

export function vibrate(pattern: number[] = [400, 200, 400]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not supported */
  }
}

// ------------------------------------------------------------------ phone
export function callPhone(phone: string): void {
  window.location.href = `tel:${phone.replace(/[^\d+]/g, "")}`;
}

// ------------------------------------------------------------------ biometrics (native in Phase 3)
export async function biometricAvailable(): Promise<boolean> {
  return false;
}

// ------------------------------------------------------------------ safe areas
/** On Android, CSS env() insets can be 0; Phase 3 sets the real values here. */
export function setNativeSafeAreas(topPx: number, bottomPx: number): void {
  const root = document.documentElement.style;
  root.setProperty("--native-safe-top", `${topPx}px`);
  root.setProperty("--native-safe-bottom", `${bottomPx}px`);
}
