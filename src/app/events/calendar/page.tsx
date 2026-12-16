import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import Link from "next/link";
import Image from "next/image";
import { db } from "@/lib/db";
import { getBannerImages } from "@/lib/banner-images";
import { eventOccursInMonth, getEventDaysInMonth } from "@/lib/calendar-events";
import { isBannerUnoptimized } from "@/lib/utils";
import { EventTimeLabel } from "@/components/event/event-time-label";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  formatCalendarMonthLabel,
  getCalendarHref,
  getCalendarNavigation,
  getCalendarRobots,
  getMonthGrid,
  getMonthQueryBounds,
  getPacificToday,
  parseCalendarMonth,
  type CalendarSearchParam,
} from "./calendar-month";

export const dynamic = "force-dynamic";

interface CalendarSearchParams {
  year?: CalendarSearchParam;
  month?: CalendarSearchParam;
}

interface CalendarMetadataProps {
  searchParams: Promise<CalendarSearchParams>;
}

export async function generateMetadata({ searchParams }: CalendarMetadataProps): Promise<Metadata> {
  const params = await searchParams;
  const today = getPacificToday();
  const robots = getCalendarRobots(parseCalendarMonth(params, today), today);

  return {
    title: "Events Calendar",
    description: "Browse upcoming markets and events by date.",
    ...(robots && { robots }),
  };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const NAV_LINK_CLASS =
  "flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-border transition-colors hover:bg-muted";

interface CalendarPageProps {
  searchParams: Promise<CalendarSearchParams>;
}

export default async function CalendarPage({ searchParams }: CalendarPageProps) {
  const params = await searchParams;
  const today = getPacificToday();
  const target = parseCalendarMonth(params, today);
  const { year, month } = target;

  const { start: queryStart, end: queryEnd } = getMonthQueryBounds(target);

  const where: Prisma.EventWhereInput = {
    status: "PUBLISHED",
    deletedAt: null,
    startDate: { lte: queryEnd },
    endDate: { gte: queryStart },
  };

  const events = await db.event.findMany({
    where,
    include: { venue: true, tags: true, features: true, scheduleDays: { orderBy: { date: "asc" } } },
    orderBy: { startDate: "asc" },
  });
  const visibleEvents = events.filter((event) => eventOccursInMonth(event, year, month));

  const eventsByDay = new Map<number, typeof events>();
  for (const event of visibleEvents) {
    for (const day of getEventDaysInMonth(event, year, month)) {
      if (!eventsByDay.has(day)) eventsByDay.set(day, []);
      eventsByDay.get(day)!.push(event);
    }
  }

  const { firstWeekday, daysInMonth } = getMonthGrid(target);
  const { prev, next } = getCalendarNavigation(target, today);
  const monthName = formatCalendarMonthLabel(target);

  const banners = await getBannerImages();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="relative -mx-4 mb-10 overflow-hidden rounded-xl sm:-mx-6 lg:-mx-8">
        <Image
          src={banners.marketCrowd.url}
          alt="Markets and events calendar"
          width={1200}
          height={400}
          className="h-52 w-full object-cover sm:h-64"
          style={{ objectPosition: banners.marketCrowd.objectPosition }}
          unoptimized={isBannerUnoptimized(banners.marketCrowd.url)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />
        <div className="absolute bottom-4 left-4 right-4 sm:bottom-6 sm:left-6 sm:right-6">
          <div className="inline-block max-w-2xl rounded-lg bg-black/50 px-4 py-3 backdrop-blur-sm sm:px-5 sm:py-4">
            <h1 className="text-3xl font-bold tracking-tight text-white drop-shadow-sm sm:text-4xl">
              Events Calendar
            </h1>
            <p className="mt-1 text-base text-white/95 sm:text-lg">
              Browse events by date
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          {prev ? (
            <Link href={getCalendarHref(prev)} aria-label="Previous month" className={NAV_LINK_CLASS}>
              <ChevronLeft className="h-5 w-5" />
            </Link>
          ) : (
            <span aria-hidden className="min-h-[44px] min-w-[44px]" />
          )}
          <h2 className="text-xl font-semibold">{monthName}</h2>
          {next ? (
            <Link href={getCalendarHref(next)} aria-label="Next month" className={NAV_LINK_CLASS}>
              <ChevronRight className="h-5 w-5" />
            </Link>
          ) : (
            <span aria-hidden className="min-h-[44px] min-w-[44px]" />
          )}
        </div>
        <Link
          href="/events"
          className="min-h-[44px] rounded-lg border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
        >
          List View
        </Link>
      </div>

      {/* Mobile: list view */}
      <div className="sm:hidden space-y-4">
        {visibleEvents.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">No events this month</p>
        ) : (
          visibleEvents.map((event) => (
            <Link
              key={event.id}
              href={`/events/${event.slug}`}
              className="block rounded-lg border border-border p-4 transition-colors hover:bg-muted"
            >
              <span className="block font-medium">{event.title}</span>
              <span className="mt-1 block text-sm text-muted-foreground">
                <EventTimeLabel
                  startDate={event.startDate}
                  endDate={event.endDate}
                />
              </span>
              <p className="mt-1 text-sm text-muted-foreground">{event.venue.name}</p>
            </Link>
          ))
        )}
      </div>

      {/* Desktop: month grid */}
      <div className="hidden sm:block overflow-x-auto">
        <div className="min-w-[600px] rounded-lg border border-border">
          <div className="grid grid-cols-7 border-b border-border">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="min-h-[36px] border-r border-border px-2 py-2 text-center text-sm font-medium last:border-r-0"
              >
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: firstWeekday }, (_, i) => (
              <div key={`empty-${i}`} className="min-h-[100px] border-b border-r border-border bg-muted/30 last:border-r-0" />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const day = i + 1;
              const dayEvents = eventsByDay.get(day) ?? [];
              const isToday = today.year === year && today.month === month && today.day === day;
              return (
                <div
                  key={day}
                  className={`min-h-[100px] border-b border-r border-border p-1 last:border-r-0 ${
                    isToday ? "bg-primary/5" : ""
                  }`}
                >
                  <span className={`text-sm font-medium ${isToday ? "text-primary" : ""}`}>
                    {day}
                  </span>
                  <div className="mt-1 space-y-1">
                    {dayEvents.slice(0, 3).map((event) => (
                      <Link
                        key={event.id}
                        href={`/events/${event.slug}`}
                        className="block truncate rounded px-1 py-0.5 text-xs font-medium text-primary hover:bg-primary/10"
                        title={event.title}
                      >
                        {event.title}
                      </Link>
                    ))}
                    {dayEvents.length > 3 && (
                      <span className="block px-1 text-xs text-muted-foreground">
                        +{dayEvents.length - 3} more
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
