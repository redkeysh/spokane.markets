import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackEvent }));

import { createScrollDepthHandler } from "./use-scroll-depth";

const fakeWindow = {
  location: { pathname: "/events/spring-market" },
  scrollY: 0,
  innerHeight: 1000,
};

function scrollTo(percent: number) {
  fakeWindow.scrollY = (percent / 100) * 2000;
}

describe("createScrollDepthHandler", () => {
  beforeEach(() => {
    trackEvent.mockReset();
    fakeWindow.location.pathname = "/events/spring-market";
    fakeWindow.scrollY = 0;
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("document", { documentElement: { scrollHeight: 3000 } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends each threshold once with the captured path", () => {
    const handler = createScrollDepthHandler("scroll_depth", [50, 100], new Set(), "/events/spring-market");

    scrollTo(60);
    handler();
    handler();
    scrollTo(100);
    handler();

    expect(trackEvent.mock.calls).toEqual([
      ["scroll_depth", { depth: 50, page_path: "/events/spring-market" }],
      ["scroll_depth", { depth: 100, page_path: "/events/spring-market" }],
    ]);
  });

  it("does nothing once the pathname no longer matches the captured path", () => {
    const handler = createScrollDepthHandler("scroll_depth", [50, 100], new Set(), "/events/spring-market");

    fakeWindow.location.pathname = "/events/fall-fair";
    scrollTo(100);
    handler();

    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("does nothing when the page cannot scroll", () => {
    vi.stubGlobal("document", { documentElement: { scrollHeight: 1000 } });
    const handler = createScrollDepthHandler("scroll_depth", [50, 100], new Set(), "/events/spring-market");

    handler();

    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("skips thresholds already recorded in the shared set", () => {
    const handler = createScrollDepthHandler("scroll_depth", [50, 100], new Set([50]), "/events/spring-market");

    scrollTo(100);
    handler();

    expect(trackEvent.mock.calls).toEqual([["scroll_depth", { depth: 100, page_path: "/events/spring-market" }]]);
  });
});
