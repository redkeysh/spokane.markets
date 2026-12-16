import { updateAnalyticsConsent } from "@/lib/analytics";
import {
  CONSENT_STORAGE_KEY,
  UMAMI_DISABLED_STORAGE_KEY,
  hasGlobalPrivacyControl,
  setUmamiOptOut,
} from "@/lib/umami";

/** The visitor's stored answer to the analytics consent question; null when not answered. */
export type AnalyticsConsent = "granted" | "denied" | null;

const CONSENT_CHANGE_EVENT = "analytics-consent-change";

export function readAnalyticsConsent(): AnalyticsConsent {
  try {
    const stored = localStorage.getItem(CONSENT_STORAGE_KEY);
    return stored === "granted" || stored === "denied" ? stored : null;
  } catch {
    return null;
  }
}

/** Subscribes to consent changes made in this tab or in other tabs. */
export function subscribeToAnalyticsConsent(onChange: () => void): () => void {
  window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Sets or removes the flag the Umami tracker checks before every send. */
export function setUmamiDisabled(disabled: boolean): void {
  try {
    if (disabled) localStorage.setItem(UMAMI_DISABLED_STORAGE_KEY, "1");
    else localStorage.removeItem(UMAMI_DISABLED_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

function storeConsent(value: "granted" | "denied"): void {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, value);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
}

/** Turns analytics on in this browser. Global Privacy Control still keeps Umami off. */
export function grantAnalyticsConsent(): void {
  updateAnalyticsConsent(true);
  setUmamiDisabled(hasGlobalPrivacyControl());
  setUmamiOptOut(false);
  storeConsent("granted");
}

/** Turns analytics off in this browser, including for the rest of the current page. */
export function denyAnalyticsConsent(): void {
  updateAnalyticsConsent(false);
  setUmamiDisabled(true);
  setUmamiOptOut(true);
  storeConsent("denied");
}
