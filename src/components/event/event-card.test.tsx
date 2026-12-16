import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EventCard } from "./event-card";

type CardEvent = Parameters<typeof EventCard>[0]["event"];

function cardEvent(startDate: string, endDate: string): CardEvent {
  return {
    id: "e1",
    slug: "test-event",
    title: "Test Event",
    startDate: new Date(startDate),
    endDate: new Date(endDate),
    imageUrl: null,
    venue: { id: "v1", name: "Test Venue", city: "Spokane", state: "WA" },
    tags: [],
    features: [],
    scheduleDays: [],
  } as unknown as CardEvent;
}

function text(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

describe("EventCard dates without schedule days", () => {
  it("shows an event ending in the Pacific evening as one day", () => {
    const html = text(renderToStaticMarkup(<EventCard event={cardEvent("2026-06-06T16:00:00Z", "2026-06-07T04:00:00Z")} />));
    expect(html).toContain("Sat, Jun 6");
    expect(html).not.toContain("thru");
  });

  it("shows an event that starts in the Pacific evening on its Pacific date", () => {
    const html = text(renderToStaticMarkup(<EventCard event={cardEvent("2026-06-07T03:00:00Z", "2026-06-07T22:00:00Z")} />));
    expect(html).toContain("Sat, Jun 6 - Sun, Jun 7");
    expect(html).toContain("thru");
  });
});
