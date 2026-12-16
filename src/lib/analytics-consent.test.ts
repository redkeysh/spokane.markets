import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  denyAnalyticsConsent,
  grantAnalyticsConsent,
  readAnalyticsConsent,
  subscribeToAnalyticsConsent,
} from "./analytics-consent";
import { setUmamiOptOut, umamiBeforeSend } from "./umami";

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
  };
}

function stubBrowser({ gpc = false }: { gpc?: boolean } = {}) {
  const target = new EventTarget();
  vi.stubGlobal("window", {
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  });
  vi.stubGlobal("location", { origin: "https://spokane.markets" });
  vi.stubGlobal("navigator", { globalPrivacyControl: gpc });
  const storage = createStorage();
  vi.stubGlobal("localStorage", storage);
  return storage;
}

describe("analytics consent", () => {
  beforeEach(() => setUmamiOptOut(false));
  afterEach(() => {
    setUmamiOptOut(false);
    vi.unstubAllGlobals();
  });

  it("deny stores the answer, sets the tracker flag and stops sends on this page", () => {
    const storage = stubBrowser();
    denyAnalyticsConsent();
    expect(readAnalyticsConsent()).toBe("denied");
    expect(storage.getItem("umami.disabled")).toBe("1");
    expect(umamiBeforeSend("event", { url: "/events" })).toBeNull();
  });

  it("grant after deny turns analytics back on", () => {
    const storage = stubBrowser();
    denyAnalyticsConsent();
    grantAnalyticsConsent();
    expect(readAnalyticsConsent()).toBe("granted");
    expect(storage.getItem("umami.disabled")).toBeNull();
    expect(umamiBeforeSend("event", { url: "/events" })).toEqual({ url: "/events" });
  });

  it("grant keeps the tracker flag set when Global Privacy Control is on", () => {
    const storage = stubBrowser({ gpc: true });
    grantAnalyticsConsent();
    expect(storage.getItem("umami.disabled")).toBe("1");
    expect(umamiBeforeSend("event", { url: "/events" })).toBeNull();
  });

  it("notifies subscribers when the answer changes", () => {
    stubBrowser();
    const onChange = vi.fn();
    const unsubscribe = subscribeToAnalyticsConsent(onChange);
    denyAnalyticsConsent();
    grantAnalyticsConsent();
    unsubscribe();
    denyAnalyticsConsent();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
