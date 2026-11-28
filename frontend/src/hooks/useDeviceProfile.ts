/**
 * PC vs. mobile + OS font-scale detection (CLAUDE.md §3.3 / §3.4).
 * Mobile layout = native app, or viewport < 768px.
 */
import { useEffect, useState } from "react";
import { isNative } from "../services/nativeBridge";

export type DeviceType = "mobile" | "tablet" | "desktop";

export interface DeviceProfile {
  isNative: boolean;
  viewportWidth: number;
  deviceType: DeviceType;
  coarsePointer: boolean;
  /** Font scale from the OS / browser, excluding the in-app Large Text toggle. */
  osFontScale: number;
  isMobileLayout: boolean;
  /** Stack "I Took This" + "Snooze 15m" vertically so nothing is squeezed. */
  stackButtons: boolean;
}

/** Measures how big 1rem really renders (honours Android WebView textZoom / browser font settings). */
function measureRootScale(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:auto;width:auto;font-size:1rem;line-height:1;padding:0;";
  probe.textContent = "M";
  document.body.appendChild(probe);
  const px = probe.getBoundingClientRect().height;
  probe.remove();
  const largeText = document.documentElement.classList.contains("large-text") ? 1.25 : 1;
  return px > 0 ? px / 16 / largeText : 1;
}

function compute(): DeviceProfile {
  const w = window.innerWidth;
  const native = isNative();
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const osFontScale = Math.round(measureRootScale() * 100) / 100;
  const deviceType: DeviceType = w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop";
  const largeText = document.documentElement.classList.contains("large-text");
  const isMobileLayout = native || w < 768;
  const effectiveScale = osFontScale * (largeText ? 1.25 : 1);
  return {
    isNative: native,
    viewportWidth: w,
    deviceType,
    coarsePointer: coarse,
    osFontScale,
    isMobileLayout,
    stackButtons: osFontScale >= 1.25 || (w < 400 && largeText) || w / effectiveScale < 340,
  };
}

export function useDeviceProfile(): DeviceProfile {
  const [profile, setProfile] = useState<DeviceProfile>(compute);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setProfile(compute()));
    };
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    // Large Text toggles a class on <html>: re-measure when it changes.
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      mo.disconnect();
    };
  }, []);

  return profile;
}
