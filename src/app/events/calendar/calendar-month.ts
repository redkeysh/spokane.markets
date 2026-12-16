import { getDateOnlyInTimezone } from "@/lib/utils";

const PACIFIC_TZ = "America/Los_Angeles";

/**
 * Months either side of the current Pacific month that calendar navigation links to. Months
 * beyond it are served noindex,nofollow.
 */
export const CALENDAR_HORIZON_MONTHS = 12;

const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CalendarMonth {
  year: number;
  /** 0 = January through 11 = December, the convention of the `month` search param. */
  month: number;
}

export interface CalendarDay extends CalendarMonth {
  day: number;
}

export type CalendarSearchParam = string | string[] | undefined;

/** Today's date in America/Los_Angeles, independent of the server time zone. */
export function getPacificToday(now: Date = new Date()): CalendarDay {
  const [year, month, day] = getDateOnlyInTimezone(now, PACIFIC_TZ).split("-").map(Number);
  return { year, month: month - 1, day };
}

function parseIntegerParam(value: CalendarSearchParam): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined) return null;
  const parsed = parseInt(raw, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Reads the `year` and `month` (0-11) search params. A missing or non-numeric value, or a year
 * outside 1000-9999, falls back to `current`; a numeric month outside 0-11 is clamped.
 */
export function parseCalendarMonth(
  params: { year?: CalendarSearchParam; month?: CalendarSearchParam },
  current: CalendarMonth
): CalendarMonth {
  const year = parseIntegerParam(params.year);
  const month = parseIntegerParam(params.month);
  return {
    year: year !== null && year >= MIN_YEAR && year <= MAX_YEAR ? year : current.year,
    month: month !== null ? Math.max(0, Math.min(11, month)) : current.month,
  };
}

/** Signed number of months from `from` to `to`. */
export function monthOffset(from: CalendarMonth, to: CalendarMonth): number {
  return (to.year - from.year) * 12 + (to.month - from.month);
}

export function addMonths(value: CalendarMonth, delta: number): CalendarMonth {
  const index = value.year * 12 + value.month + delta;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}

export function isWithinCalendarHorizon(target: CalendarMonth, current: CalendarMonth): boolean {
  return Math.abs(monthOffset(current, target)) <= CALENDAR_HORIZON_MONTHS;
}

/**
 * Robots directives for a calendar month: noindex,nofollow outside the horizon, noindex,follow
 * for past months inside it, and none (indexable) for the current and future months inside it.
 */
export function getCalendarRobots(
  target: CalendarMonth,
  current: CalendarMonth
): { index: false; follow: boolean } | undefined {
  if (!isWithinCalendarHorizon(target, current)) return { index: false, follow: false };
  if (monthOffset(current, target) < 0) return { index: false, follow: true };
  return undefined;
}

/**
 * Adjacent months to link to. `next` is null when it would be more than the horizon after
 * `current`, `prev` is null when it would be more than the horizon before it.
 */
export function getCalendarNavigation(
  target: CalendarMonth,
  current: CalendarMonth
): { prev: CalendarMonth | null; next: CalendarMonth | null } {
  const offset = monthOffset(current, target);
  return {
    prev: offset - 1 >= -CALENDAR_HORIZON_MONTHS ? addMonths(target, -1) : null,
    next: offset + 1 <= CALENDAR_HORIZON_MONTHS ? addMonths(target, 1) : null,
  };
}

export function getCalendarHref({ year, month }: CalendarMonth): string {
  return `/events/calendar?year=${year}&month=${month}`;
}

/**
 * Database prefilter range for events in a month: the UTC month widened by one day at each end,
 * which contains the Pacific month because a Pacific day ends up to 8 hours into the next UTC
 * day. eventOccursInMonth does the exact filtering afterwards.
 */
export function getMonthQueryBounds({ year, month }: CalendarMonth): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, month, 1) - DAY_MS),
    end: new Date(Date.UTC(year, month + 1, 1) + DAY_MS),
  };
}

/** Grid layout of a month: weekday of the 1st (0 = Sunday) and number of days. */
export function getMonthGrid({ year, month }: CalendarMonth): { firstWeekday: number; daysInMonth: number } {
  return {
    firstWeekday: new Date(Date.UTC(year, month, 1)).getUTCDay(),
    daysInMonth: new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  };
}

/** "December 2026" style label. */
export function formatCalendarMonthLabel({ year, month }: CalendarMonth): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month, 1))
  );
}
