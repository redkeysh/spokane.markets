/**
 * Date windows for the public event filters (the dateRange search param), the home page
 * sections and the email jobs. Every window is a span of Pacific calendar dates matched
 * against EventScheduleDay.date, so the result does not depend on the server's time zone.
 */
import { formatDateOnlyUTC, getDateOnlyInTimezone } from "@/lib/utils";

export const EVENT_TIME_ZONE = "America/Los_Angeles";

/** First date in the window and the first date after it, both YYYY-MM-DD. */
export interface DateOnlyRange {
  gteDate: string;
  ltDate: string;
}

/** End of the "all" window. */
const ALL_UPCOMING_END_DATE = "2100-01-01";

/** Today's date in the event time zone, as YYYY-MM-DD. */
export function getEventToday(now: Date = new Date()): string {
  return getDateOnlyInTimezone(now, EVENT_TIME_ZONE);
}

export function addDaysToDateOnly(dateOnly: string, days: number): string {
  const d = new Date(`${dateOnly}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return formatDateOnlyUTC(d);
}

/** Day of the week of a YYYY-MM-DD date, 0 for Sunday. */
function weekdayOfDateOnly(dateOnly: string): number {
  return new Date(`${dateOnly}T12:00:00.000Z`).getUTCDay();
}

/**
 * The window for a dateRange filter value, relative to today in the event time zone:
 * - today: today.
 * - weekend: the coming Saturday and Sunday; on a Saturday, today and tomorrow; on a
 *   Sunday, today only.
 * - week: today and the next 6 days.
 * - plan-ahead: 14 to 28 days from today.
 * - month: the current calendar month.
 * - all, and any other value: today onward.
 * Past dates are not excluded here; scheduleDayDateFilter and scheduleDaysInRange start at today.
 */
export function getEventDateRange(filter: string, now: Date = new Date()): DateOnlyRange {
  const today = getEventToday(now);

  switch (filter) {
    case "today":
      return { gteDate: today, ltDate: addDaysToDateOnly(today, 1) };
    case "weekend": {
      const weekday = weekdayOfDateOnly(today);
      if (weekday === 0) return { gteDate: today, ltDate: addDaysToDateOnly(today, 1) };
      const saturday = addDaysToDateOnly(today, 6 - weekday);
      return { gteDate: saturday, ltDate: addDaysToDateOnly(saturday, 2) };
    }
    case "week":
      return { gteDate: today, ltDate: addDaysToDateOnly(today, 7) };
    case "plan-ahead":
      return { gteDate: addDaysToDateOnly(today, 14), ltDate: addDaysToDateOnly(today, 29) };
    case "month": {
      const [year, month] = today.split("-").map(Number);
      const nextYear = month === 12 ? year + 1 : year;
      const nextMonth = month === 12 ? 1 : month + 1;
      return {
        gteDate: `${today.slice(0, 7)}-01`,
        ltDate: `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01`,
      };
    }
    default:
      return { gteDate: today, ltDate: ALL_UPCOMING_END_DATE };
  }
}

/**
 * Prisma filter values for EventScheduleDay.date (a @db.Date column, read back as UTC
 * midnight) that match the window from today onward.
 */
export function scheduleDayDateFilter(
  range: DateOnlyRange,
  now: Date = new Date()
): { gte: Date; lt: Date } {
  const today = getEventToday(now);
  const start = range.gteDate > today ? range.gteDate : today;
  return {
    gte: new Date(`${start}T00:00:00.000Z`),
    lt: new Date(`${range.ltDate}T00:00:00.000Z`),
  };
}

/** The schedule days that fall in the window and are not before today, in their given order. */
export function scheduleDaysInRange<T extends { date: Date }>(
  scheduleDays: T[],
  range: DateOnlyRange,
  now: Date = new Date()
): T[] {
  const today = getEventToday(now);
  return scheduleDays.filter((day) => {
    const dayDate = formatDateOnlyUTC(day.date);
    return dayDate >= today && dayDate >= range.gteDate && dayDate < range.ltDate;
  });
}
