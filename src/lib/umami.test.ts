import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUmamiOptOut, umamiBeforeSend } from "./umami";

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
  };
}

function stubBrowser({
  consent,
  gpc,
}: { consent?: "granted" | "denied"; gpc?: boolean } = {}) {
  vi.stubGlobal("location", { origin: "https://spokane.markets" });
  vi.stubGlobal("navigator", gpc === undefined ? {} : { globalPrivacyControl: gpc });
  vi.stubGlobal(
    "localStorage",
    createStorage(consent ? { cookie_consent: consent } : {})
  );
}

describe("umamiBeforeSend", () => {
  beforeEach(() => stubBrowser());
  afterEach(() => vi.unstubAllGlobals());

  it("drops payloads for /admin and pages under it", () => {
    expect(umamiBeforeSend("event", { url: "/admin" })).toBeNull();
    expect(umamiBeforeSend("event", { url: "/admin/events?status=pending" })).toBeNull();
    expect(
      umamiBeforeSend("event", { url: "https://spokane.markets/admin/venues", name: "x" })
    ).toBeNull();
  });

  it("keeps paths that only start with the letters admin", () => {
    const payload = { url: "/administrators" };
    expect(umamiBeforeSend("event", payload)).toEqual(payload);
  });

  it("removes the whole query string from /unsubscribe urls", () => {
    expect(
      umamiBeforeSend("event", {
        url: "https://spokane.markets/unsubscribe?email=a%40b.com&source=newsletter",
      })
    ).toEqual({ url: "https://spokane.markets/unsubscribe" });
    expect(
      umamiBeforeSend("event", { url: "/unsubscribe?email=a%40b.com&source=alerts" })
    ).toEqual({ url: "/unsubscribe" });
  });

  it("removes email and token params from url and referrer and keeps the rest", () => {
    expect(
      umamiBeforeSend("event", {
        url: "/auth/verify?token=abc&email=a%40b.com&next=%2Fevents",
        referrer: "https://example.com/page?Email=a%40b.com&utm_source=newsletter",
        title: "Verify",
      })
    ).toEqual({
      url: "/auth/verify?next=%2Fevents",
      referrer: "https://example.com/page?utm_source=newsletter",
      title: "Verify",
    });
  });

  it("matches param names in any case and keeps absolute urls absolute", () => {
    expect(
      umamiBeforeSend("event", {
        url: "https://spokane.markets/events?TOKEN=t&q=fair+market#top",
        referrer: "/unsubscribe?eMail=a%40b.com&source=alerts",
      })
    ).toEqual({
      url: "https://spokane.markets/events?q=fair+market#top",
      referrer: "/unsubscribe?source=alerts",
    });
  });

  it("drops the question mark when every param is removed", () => {
    expect(
      umamiBeforeSend("event", { url: "/auth/verify?token=a&email=b", referrer: "/x?token=1" })
    ).toEqual({ url: "/auth/verify", referrer: "/x" });
  });

  it("returns null when the visitor declined analytics", () => {
    stubBrowser({ consent: "denied" });
    expect(umamiBeforeSend("event", { url: "/events" })).toBeNull();
  });

  it("returns null after setUmamiOptOut(true) until it is set back to false", () => {
    stubBrowser({ consent: "granted", gpc: false });
    try {
      setUmamiOptOut(true);
      expect(umamiBeforeSend("event", { url: "/events" })).toBeNull();
      setUmamiOptOut(false);
      expect(umamiBeforeSend("event", { url: "/events" })).toEqual({ url: "/events" });
    } finally {
      setUmamiOptOut(false);
    }
  });

  it("returns null when the browser sends Global Privacy Control", () => {
    stubBrowser({ consent: "granted", gpc: true });
    expect(umamiBeforeSend("event", { url: "/events" })).toBeNull();
  });

  it("returns an equal payload when nothing needs to change", () => {
    stubBrowser({ consent: "granted", gpc: false });
    const payload = {
      website: "site",
      url: "https://spokane.markets/events?q=fair&page=2",
      referrer: "https://www.google.com/",
      title: "Events",
      name: "event_view",
      data: { auth_state: "anonymous" },
    };
    expect(umamiBeforeSend("event", payload)).toEqual(payload);
  });

  it("returns the payload unchanged when the url cannot be parsed", () => {
    const payload = { url: "http://[bad", referrer: "/x?email=a" };
    expect(umamiBeforeSend("event", payload)).toBe(payload);
  });
});

type TrackerProps = Record<string, unknown>;
type Listener = () => void;

/** Loads a fresh umami module against a stubbed browser and returns handles to drive it. */
async function loadUmamiInBrowser({
  tracker = true,
  storage = {},
}: { tracker?: boolean; storage?: Record<string, string> } = {}) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_UMAMI_WEBSITE_ID", "test-site");

  const track = vi.fn();
  const doc = { title: "", head: {} };
  const loc = { pathname: "/events", search: "?q=1" };
  const pagehide = new Set<Listener>();
  const observer: { callback: Listener | null } = { callback: null };
  const localStorage = createStorage(storage);
  const win: Record<string, unknown> = {
    location: loc,
    localStorage,
    addEventListener: (type: string, fn: Listener) => {
      if (type === "pagehide") pagehide.add(fn);
    },
    removeEventListener: (type: string, fn: Listener) => {
      if (type === "pagehide") pagehide.delete(fn);
    },
  };
  if (tracker) win.umami = { track };

  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(callback: Listener) {
        observer.callback = callback;
      }
      observe() {}
      disconnect() {
        observer.callback = null;
      }
    }
  );

  const umami = await import("./umami");
  const pageviews = (): TrackerProps[] =>
    track.mock.calls.map(([arg]) => (arg as (props: TrackerProps) => TrackerProps)({}));
  return { umami, track, win, doc, loc, pagehide, observer, localStorage, pageviews };
}

describe("umami module load", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("registers umamiBeforeSend on window and removes the old visitor id", async () => {
    const { umami, win, localStorage } = await loadUmamiInBrowser({
      storage: { umami_visitor_id: "old-id", cookie_consent: "granted" },
    });
    expect(win.umamiBeforeSend).toBe(umami.umamiBeforeSend);
    expect(localStorage.getItem("umami_visitor_id")).toBeNull();
    expect(localStorage.getItem("cookie_consent")).toBe("granted");
  });
});

describe("trackUmamiPageviewWhenTitled", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends at once when the title is already set", async () => {
    const { umami, doc, pageviews } = await loadUmamiInBrowser();
    doc.title = "Events";
    const flush = umami.trackUmamiPageviewWhenTitled("/events?q=1");
    flush();
    expect(pageviews()).toEqual([{ url: "/events?q=1", title: "Events" }]);
  });

  it("waits for the first non-empty title and then stops listening", async () => {
    const { umami, doc, observer, pagehide, pageviews } = await loadUmamiInBrowser();
    umami.trackUmamiPageviewWhenTitled("/events?q=1");
    observer.callback?.();
    expect(pageviews()).toEqual([]);

    doc.title = "Events";
    observer.callback?.();
    expect(pageviews()).toEqual([{ url: "/events?q=1", title: "Events" }]);
    expect(observer.callback).toBeNull();
    expect(pagehide.size).toBe(0);
  });

  it("sends with an empty title after 3 s without one", async () => {
    vi.useFakeTimers();
    const { umami, pageviews } = await loadUmamiInBrowser();
    umami.trackUmamiPageviewWhenTitled("/events?q=1");
    vi.advanceTimersByTime(2999);
    expect(pageviews()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(pageviews()).toEqual([{ url: "/events?q=1", title: "" }]);
  });

  it("sends on pagehide", async () => {
    const { umami, pagehide, pageviews } = await loadUmamiInBrowser();
    umami.trackUmamiPageviewWhenTitled("/events?q=1");
    for (const listener of [...pagehide]) listener();
    expect(pageviews()).toEqual([{ url: "/events?q=1", title: "" }]);
  });

  it("flush sends once with its own url and not the next page's title", async () => {
    vi.useFakeTimers();
    const { umami, doc, loc, observer, pageviews } = await loadUmamiInBrowser();
    const flush = umami.trackUmamiPageviewWhenTitled("/events?q=1");
    loc.pathname = "/markets";
    loc.search = "";
    doc.title = "Markets";
    flush();
    flush();
    observer.callback?.();
    vi.advanceTimersByTime(5000);
    expect(pageviews()).toEqual([{ url: "/events?q=1", title: "" }]);
  });

  it("keeps the title captured when a pageview was queued", async () => {
    vi.useFakeTimers();
    const { umami, win, doc, track, pageviews } = await loadUmamiInBrowser({ tracker: false });
    umami.trackUmamiPageview("/events?q=1", "Events");
    doc.title = "Markets";
    win.umami = { track };
    vi.advanceTimersByTime(100);
    expect(pageviews()).toEqual([{ url: "/events?q=1", title: "Events" }]);
  });
});
