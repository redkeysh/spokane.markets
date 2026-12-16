import { describe, expect, it } from "vitest";
import {
  CALENDAR_HORIZON_MONTHS,
  addMonths,
  formatCalendarMonthLabel,
  getCalendarHref,
  getCalendarNavigation,
  getCalendarRobots,
  getMonthGrid,
  getMonthQueryBounds,
  getPacificToday,
  isWithinCalendarHorizon,
  monthOffset,
  parseCalendarMonth,
} from "./calendar-month";

const DEC_2026 = { year: 2026, month: 11 };

describe("getPacificToday", () => {
  it("uses the Pacific date when UTC has already moved to the next month", () => {
    expect(getPacificToday(new Date("2027-01-01T05:00:00Z"))).toEqual({ year: 2026, month: 11, day: 31 });
  });

  it("uses the Pacific date during daylight saving time", () => {
    expect(getPacificToday(new Date("2026-07-01T06:59:00Z"))).toEqual({ year: 2026, month: 5, day: 30 });
    expect(getPacificToday(new Date("2026-07-01T07:00:00Z"))).toEqual({ year: 2026, month: 6, day: 1 });
  });
});

describe("parseCalendarMonth", () => {
  it("falls back to the current month when params are missing", () => {
    expect(parseCalendarMonth({}, DEC_2026)).toEqual(DEC_2026);
  });

  it("treats month=0 as January", () => {
    expect(parseCalendarMonth({ year: "2027", month: "0" }, DEC_2026)).toEqual({ year: 2027, month: 0 });
  });

  it("clamps numeric months outside 0-11", () => {
    expect(parseCalendarMonth({ year: "2027", month: "12" }, DEC_2026)).toEqual({ year: 2027, month: 11 });
    expect(parseCalendarMonth({ year: "2027", month: "-3" }, DEC_2026)).toEqual({ year: 2027, month: 0 });
  });

  it("falls back for non-numeric values and years outside 1000-9999", () => {
    expect(parseCalendarMonth({ year: "abc", month: "x" }, DEC_2026)).toEqual(DEC_2026);
    expect(parseCalendarMonth({ year: "0", month: "3" }, DEC_2026)).toEqual({ year: 2026, month: 3 });
    expect(parseCalendarMonth({ year: "275760", month: "3" }, DEC_2026)).toEqual({ year: 2026, month: 3 });
  });

  it("uses the first value of a repeated param", () => {
    expect(parseCalendarMonth({ year: ["2027", "2029"], month: ["4", "9"] }, DEC_2026)).toEqual({
      year: 2027,
      month: 4,
    });
  });
});

describe("month arithmetic", () => {
  it("adds months across year boundaries in both directions", () => {
    expect(addMonths(DEC_2026, 1)).toEqual({ year: 2027, month: 0 });
    expect(addMonths({ year: 2027, month: 0 }, -1)).toEqual(DEC_2026);
    expect(addMonths(DEC_2026, 12)).toEqual({ year: 2027, month: 11 });
    expect(addMonths(DEC_2026, -25)).toEqual({ year: 2024, month: 10 });
  });

  it("measures signed month offsets", () => {
    expect(monthOffset(DEC_2026, { year: 2027, month: 11 })).toBe(12);
    expect(monthOffset(DEC_2026, { year: 2025, month: 11 })).toBe(-12);
    expect(monthOffset(DEC_2026, { year: 2029, month: 0 })).toBe(25);
  });
});

describe("calendar horizon", () => {
  it("covers 12 months either side of the current month", () => {
    expect(CALENDAR_HORIZON_MONTHS).toBe(12);
    expect(isWithinCalendarHorizon({ year: 2027, month: 11 }, DEC_2026)).toBe(true);
    expect(isWithinCalendarHorizon({ year: 2028, month: 0 }, DEC_2026)).toBe(false);
    expect(isWithinCalendarHorizon({ year: 2025, month: 11 }, DEC_2026)).toBe(true);
    expect(isWithinCalendarHorizon({ year: 2025, month: 10 }, DEC_2026)).toBe(false);
  });

  it("links both ways from the current month", () => {
    expect(getCalendarNavigation(DEC_2026, DEC_2026)).toEqual({
      prev: { year: 2026, month: 10 },
      next: { year: 2027, month: 0 },
    });
  });

  it("drops the next link at +12 months and the prev link at -12 months", () => {
    expect(getCalendarNavigation({ year: 2027, month: 11 }, DEC_2026)).toEqual({
      prev: { year: 2027, month: 10 },
      next: null,
    });
    expect(getCalendarNavigation({ year: 2025, month: 11 }, DEC_2026)).toEqual({
      prev: null,
      next: { year: 2026, month: 0 },
    });
  });

  it("only links back toward the horizon from months outside it", () => {
    expect(getCalendarNavigation({ year: 2029, month: 0 }, DEC_2026)).toEqual({
      prev: { year: 2028, month: 11 },
      next: null,
    });
    expect(getCalendarNavigation({ year: 2023, month: 5 }, DEC_2026)).toEqual({
      prev: null,
      next: { year: 2023, month: 6 },
    });
  });

  it("never links past +12 months when walking forward from the current month", () => {
    let cursor: { year: number; month: number } | null = DEC_2026;
    let steps = 0;
    while (cursor) {
      const next: { year: number; month: number } | null = getCalendarNavigation(cursor, DEC_2026).next;
      if (!next) break;
      cursor = next;
      steps++;
    }
    expect(steps).toBe(12);
    expect(cursor).toEqual({ year: 2027, month: 11 });
  });
});

describe("getCalendarRobots", () => {
  it("leaves the current and future months inside the horizon indexable", () => {
    expect(getCalendarRobots(DEC_2026, DEC_2026)).toBeUndefined();
    expect(getCalendarRobots({ year: 2027, month: 11 }, DEC_2026)).toBeUndefined();
  });

  it("marks past months inside the horizon noindex,follow", () => {
    expect(getCalendarRobots({ year: 2026, month: 10 }, DEC_2026)).toEqual({ index: false, follow: true });
    expect(getCalendarRobots({ year: 2025, month: 11 }, DEC_2026)).toEqual({ index: false, follow: true });
  });

  it("marks months outside the horizon noindex,nofollow", () => {
    expect(getCalendarRobots({ year: 2028, month: 0 }, DEC_2026)).toEqual({ index: false, follow: false });
    expect(getCalendarRobots({ year: 2029, month: 5 }, DEC_2026)).toEqual({ index: false, follow: false });
    expect(getCalendarRobots({ year: 2025, month: 10 }, DEC_2026)).toEqual({ index: false, follow: false });
  });
});

describe("month rendering helpers", () => {
  it("builds hrefs with the 0-11 month convention", () => {
    expect(getCalendarHref({ year: 2027, month: 0 })).toBe("/events/calendar?year=2027&month=0");
  });

  it("computes the grid independent of the server time zone", () => {
    expect(getMonthGrid({ year: 2026, month: 11 })).toEqual({ firstWeekday: 2, daysInMonth: 31 });
    expect(getMonthGrid({ year: 2028, month: 1 })).toEqual({ firstWeekday: 2, daysInMonth: 29 });
  });

  it("formats the month label", () => {
    expect(formatCalendarMonthLabel({ year: 2027, month: 0 })).toBe("January 2027");
  });

  it("widens the query range by a day on each side of the month", () => {
    expect(getMonthQueryBounds({ year: 2027, month: 0 })).toEqual({
      start: new Date("2026-12-31T00:00:00.000Z"),
      end: new Date("2027-02-02T00:00:00.000Z"),
    });
  });
});
