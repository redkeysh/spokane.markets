import { afterEach, describe, expect, it, vi } from "vitest";
import { getReferrerType } from "./analytics";

describe("getReferrerType", () => {
  it("returns direct when no referrer is present", () => {
    expect(getReferrerType("", "spokane.markets")).toBe("direct");
  });

  it("classifies internal referrers", () => {
    expect(
      getReferrerType("https://www.spokane.markets/events", "spokane.markets")
    ).toBe("internal");
  });

  it("classifies search referrers", () => {
    expect(
      getReferrerType("https://www.google.com/search?q=markets", "spokane.markets")
    ).toBe("search");
  });

  it("classifies social referrers", () => {
    expect(
      getReferrerType("https://www.instagram.com/spokane", "spokane.markets")
    ).toBe("social");
  });

  it("classifies unknown valid hosts as referral", () => {
    expect(
      getReferrerType("https://example.com/some-page", "spokane.markets")
    ).toBe("referral");
  });

  it("classifies malformed referrers as unknown", () => {
    expect(getReferrerType("not-a-url", "spokane.markets")).toBe("unknown");
  });
});

type TrackerProps = Record<string, unknown>;

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
  };
}

/** Loads a fresh analytics module with a stubbed Umami tracker and returns the sent events. */
async function loadAnalytics() {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_UMAMI_WEBSITE_ID", "test-site");
  vi.stubEnv("NEXT_PUBLIC_GTM_ID", "");
  const track = vi.fn();
  vi.stubGlobal("window", { umami: { track } });
  vi.stubGlobal("localStorage", createStorage());
  const analytics = await import("./analytics");
  const sent = (): TrackerProps[] =>
    track.mock.calls.map(([arg]) =>
      typeof arg === "function" ? (arg({}) as TrackerProps) : { name: arg }
    );
  return { analytics, sent };
}

describe("trackEvent", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends auth_state unknown before any context is set", async () => {
    const { analytics, sent } = await loadAnalytics();
    analytics.trackEvent("event_view", { event_id: "e1" });
    expect(sent()).toEqual([
      { name: "event_view", data: { auth_state: "unknown", event_id: "e1" } },
    ]);
  });

  it("sends the context auth_state once a context is set", async () => {
    const { analytics, sent } = await loadAnalytics();
    analytics.setAnalyticsContext({ auth_state: "authenticated", user_role: "USER" });
    analytics.trackEvent("event_view");
    expect(sent()).toEqual([
      { name: "event_view", data: { auth_state: "authenticated", user_role: "USER" } },
    ]);
  });
});

describe("trackSessionUser", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends one login_success per signed-in user with the stored method", async () => {
    const { analytics, sent } = await loadAnalytics();
    analytics.setAnalyticsContext({ auth_state: "authenticated" });
    analytics.rememberLoginMethod("magic-link");
    analytics.trackSessionUser("user-1");
    analytics.trackSessionUser("user-1");
    expect(sent()).toEqual([
      {
        name: "login_success",
        data: { auth_state: "authenticated", method: "magic-link" },
      },
    ]);
  });

  it("sends method unknown when no method was stored", async () => {
    const { analytics, sent } = await loadAnalytics();
    analytics.trackSessionUser("user-1");
    expect(sent()[0]).toMatchObject({
      name: "login_success",
      data: { method: "unknown" },
    });
  });

  it("sends again after a signed-out session and does not send the user id", async () => {
    const { analytics, sent } = await loadAnalytics();
    analytics.rememberLoginMethod("oauth");
    analytics.trackSessionUser("user-1");
    analytics.trackSessionUser(null);
    analytics.rememberLoginMethod("credentials");
    analytics.trackSessionUser("user-1");
    const events = sent();
    expect(events.map((e) => (e.data as TrackerProps).method)).toEqual([
      "oauth",
      "credentials",
    ]);
    expect(JSON.stringify(events)).not.toContain("user-1");
  });

  it("does not send when a failed sign-in cleared the method and nobody signed in", async () => {
    const { analytics, sent } = await loadAnalytics();
    analytics.rememberLoginMethod("credentials");
    analytics.forgetLoginMethod();
    analytics.trackSessionUser(null);
    expect(sent()).toEqual([]);
  });
});
