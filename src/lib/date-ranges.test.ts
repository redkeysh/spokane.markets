import { describe, expect, it } from "vitest";
import {
  addDaysToDateOnly,
  getEventDateRange,
  getEventToday,
  scheduleDayDateFilter,
  scheduleDaysInRange,
} from "./date-ranges";

// 2026-12-16 is a Wednesday; 2026-12-19 and 2026-12-20 are Saturday and Sunday.
const WEDNESDAY_NOON_PT = new Date("2026-12-16T20:00:00.000Z");
// 21:00 Pacific on Tuesday 2026-12-15, already Wednesday in UTC.
const TUESDAY_EVENING_PT = new Date("2026-12-16T05:00:00.000Z");
const SATURDAY_NOON_PT = new Date("2026-12-19T20:00:00.000Z");
// 23:30 Pacific on Saturday 2026-12-19, already Sunday in UTC.
const SATURDAY_LATE_PT = new Date("2026-12-20T07:30:00.000Z");
const SUNDAY_NOON_PT = new Date("2026-12-20T20:00:00.000Z");
// 20:00 Pacific on 2026-12-31, already 2027 in UTC.
const NEW_YEARS_EVE_PT = new Date("2027-01-01T04:00:00.000Z");

function day(dateOnly: string) {
  return { date: new Date(`${dateOnly}T00:00:00.000Z`) };
}

describe("getEventToday", () => {
  it("uses the Pacific date, not the UTC date", () => {
    expect(getEventToday(TUESDAY_EVENING_PT)).toBe("2026-12-15");
    expect(getEventToday(SATURDAY_LATE_PT)).toBe("2026-12-19");
    expect(getEventToday(NEW_YEARS_EVE_PT)).toBe("2026-12-31");
  });

  it("follows daylight saving time", () => {
    // 00:30 PDT on 2027-07-01; a fixed UTC-8 offset would give June 30.
    expect(getEventToday(new Date("2027-07-01T07:30:00.000Z"))).toBe("2027-07-01");
    // 23:59 PST on 2027-03-13, the evening before clocks go forward.
    expect(getEventToday(new Date("2027-03-14T07:59:00.000Z"))).toBe("2027-03-13");
    // 00:30 PDT on 2027-03-15.
    expect(getEventToday(new Date("2027-03-15T07:30:00.000Z"))).toBe("2027-03-15");
    // 01:30 PDT on 2027-11-07, before clocks go back.
    expect(getEventToday(new Date("2027-11-07T08:30:00.000Z"))).toBe("2027-11-07");
    // 23:30 PST on 2027-11-07; a fixed UTC-7 offset would give November 8.
    expect(getEventToday(new Date("2027-11-08T07:30:00.000Z"))).toBe("2027-11-07");
  });
});

describe("addDaysToDateOnly", () => {
  it("crosses month, year and daylight saving boundaries by calendar days", () => {
    expect(addDaysToDateOnly("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToDateOnly("2027-03-13", 1)).toBe("2027-03-14");
    expect(addDaysToDateOnly("2027-03-14", 1)).toBe("2027-03-15");
    expect(addDaysToDateOnly("2027-11-07", 1)).toBe("2027-11-08");
    expect(addDaysToDateOnly("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysToDateOnly("2028-02-29", 1)).toBe("2028-03-01");
    expect(addDaysToDateOnly("2027-01-01", -1)).toBe("2026-12-31");
  });
});

describe("getEventDateRange", () => {
  it("today is the Pacific date in the evening", () => {
    expect(getEventDateRange("today", TUESDAY_EVENING_PT)).toEqual({
      gteDate: "2026-12-15",
      ltDate: "2026-12-16",
    });
  });

  it("weekend from a weekday is the coming Saturday and Sunday", () => {
    expect(getEventDateRange("weekend", WEDNESDAY_NOON_PT)).toEqual({
      gteDate: "2026-12-19",
      ltDate: "2026-12-21",
    });
  });

  it("weekend on a Saturday is today and tomorrow, until midnight Pacific", () => {
    const expected = { gteDate: "2026-12-19", ltDate: "2026-12-21" };
    expect(getEventDateRange("weekend", SATURDAY_NOON_PT)).toEqual(expected);
    expect(getEventDateRange("weekend", SATURDAY_LATE_PT)).toEqual(expected);
  });

  it("weekend on a Sunday is today only, until midnight Pacific", () => {
    const expected = { gteDate: "2026-12-20", ltDate: "2026-12-21" };
    expect(getEventDateRange("weekend", SUNDAY_NOON_PT)).toEqual(expected);
    // 23:30 Pacific on Sunday, already Monday in UTC.
    expect(getEventDateRange("weekend", new Date("2026-12-21T07:30:00.000Z"))).toEqual(expected);
  });

  it("weekend in summer time uses the Pacific weekday", () => {
    // 22:00 PDT on Friday 2027-07-09, already Saturday in UTC.
    expect(getEventDateRange("weekend", new Date("2027-07-10T05:00:00.000Z"))).toEqual({
      gteDate: "2027-07-10",
      ltDate: "2027-07-12",
    });
  });

  it("week is today and the next 6 days", () => {
    expect(getEventDateRange("week", TUESDAY_EVENING_PT)).toEqual({
      gteDate: "2026-12-15",
      ltDate: "2026-12-22",
    });
  });

  it("plan-ahead is 14 to 28 days out", () => {
    expect(getEventDateRange("plan-ahead", WEDNESDAY_NOON_PT)).toEqual({
      gteDate: "2026-12-30",
      ltDate: "2027-01-14",
    });
  });

  it("month is the current Pacific month", () => {
    expect(getEventDateRange("month", NEW_YEARS_EVE_PT)).toEqual({
      gteDate: "2026-12-01",
      ltDate: "2027-01-01",
    });
    expect(getEventDateRange("month", new Date("2027-02-10T20:00:00.000Z"))).toEqual({
      gteDate: "2027-02-01",
      ltDate: "2027-03-01",
    });
    expect(getEventDateRange("month", new Date("2028-02-29T20:00:00.000Z"))).toEqual({
      gteDate: "2028-02-01",
      ltDate: "2028-03-01",
    });
  });

  it("all and unknown values are today onward", () => {
    const expected = { gteDate: "2026-12-15", ltDate: "2100-01-01" };
    expect(getEventDateRange("all", TUESDAY_EVENING_PT)).toEqual(expected);
    expect(getEventDateRange("someday", TUESDAY_EVENING_PT)).toEqual(expected);
    expect(getEventDateRange("", TUESDAY_EVENING_PT)).toEqual(expected);
  });
});

describe("scheduleDaysInRange", () => {
  it("keeps days in the window from today onward, in order", () => {
    const days = [
      day("2026-12-14"),
      day("2026-12-15"),
      day("2026-12-21"),
      day("2026-12-22"),
    ];
    const range = getEventDateRange("week", TUESDAY_EVENING_PT);
    expect(scheduleDaysInRange(days, range, TUESDAY_EVENING_PT)).toEqual([
      day("2026-12-15"),
      day("2026-12-21"),
    ]);
  });

  it("drops days of the month that are already past", () => {
    const days = [day("2026-12-02"), day("2026-12-16"), day("2027-01-02")];
    const range = getEventDateRange("month", WEDNESDAY_NOON_PT);
    expect(scheduleDaysInRange(days, range, WEDNESDAY_NOON_PT)).toEqual([day("2026-12-16")]);
  });
});

describe("scheduleDayDateFilter", () => {
  it("starts at today when the window starts earlier", () => {
    const range = getEventDateRange("month", TUESDAY_EVENING_PT);
    expect(scheduleDayDateFilter(range, TUESDAY_EVENING_PT)).toEqual({
      gte: new Date("2026-12-15T00:00:00.000Z"),
      lt: new Date("2027-01-01T00:00:00.000Z"),
    });
  });

  it("starts at the window when it starts later", () => {
    const range = getEventDateRange("plan-ahead", WEDNESDAY_NOON_PT);
    expect(scheduleDayDateFilter(range, WEDNESDAY_NOON_PT)).toEqual({
      gte: new Date("2026-12-30T00:00:00.000Z"),
      lt: new Date("2027-01-14T00:00:00.000Z"),
    });
  });
});
