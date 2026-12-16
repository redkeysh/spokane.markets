import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { db } from "@/lib/db";
import { getBannerImages } from "@/lib/banner-images";
import { formatDateOnlyUTC, isBannerUnoptimized } from "@/lib/utils";
import { getEventDateRange, scheduleDayDateFilter } from "@/lib/date-ranges";
import { TrackEventOnMount } from "@/components/analytics/track-event-on-mount";
import { EventsMapLazy as EventsMap } from "@/components/event/events-map-lazy";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Events Map",
  description: "Find markets and events near you on the map.",
};

interface MapPageProps {
  searchParams: Promise<{ dateRange?: string }>;
}

const MAX_MAP_EVENTS = 100;

export default async function EventsMapPage({ searchParams }: MapPageProps) {
  const params = await searchParams;
  const dateRange = params.dateRange ?? "all";
  const now = new Date();
  const scheduleDayDates = scheduleDayDateFilter(getEventDateRange(dateRange, now), now);

  const candidates = await db.event.findMany({
    where: {
      status: "PUBLISHED",
      deletedAt: null,
      scheduleDays: { some: { date: scheduleDayDates } },
    },
    select: {
      id: true,
      slug: true,
      title: true,
      startDate: true,
      endDate: true,
      venue: { select: { name: true, lat: true, lng: true } },
      scheduleDays: {
        where: { date: scheduleDayDates },
        orderBy: { date: "asc" },
        take: 1,
        select: { date: true },
      },
    },
  });

  const events = candidates
    .filter((e) => e.scheduleDays.length > 0 && (e.venue.lat !== 0 || e.venue.lng !== 0))
    .sort((a, b) => {
      const aFirst = formatDateOnlyUTC(a.scheduleDays[0].date);
      const bFirst = formatDateOnlyUTC(b.scheduleDays[0].date);
      if (aFirst !== bFirst) return aFirst < bFirst ? -1 : 1;
      return a.title.localeCompare(b.title);
    })
    .slice(0, MAX_MAP_EVENTS)
    .map(({ scheduleDays: _scheduleDays, ...event }) => event);

  const banners = await getBannerImages();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <TrackEventOnMount
        eventName="map_opened"
        params={{
          surface: "map_page",
          date_range: dateRange !== "all" ? dateRange : undefined,
        }}
      />
      <div className="relative -mx-4 mb-10 overflow-hidden rounded-xl sm:-mx-6 lg:-mx-8">
        <Image
          src={banners.marketCrowd.url}
          alt="Markets and events map"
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
              Events Map
            </h1>
            <p className="mt-1 text-base text-white/95 sm:text-lg">
              Find events near you
            </p>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link
          href="/events"
          className="min-h-[44px] inline-flex items-center rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
        >
          List View
        </Link>
        <Link
          href="/events/calendar"
          className="min-h-[44px] inline-flex items-center rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
        >
          Calendar View
        </Link>
      </div>

      <div className="min-h-[400px] w-full rounded-lg border border-border overflow-hidden">
        <EventsMap events={events} />
      </div>

      {events.length === 0 && (
        <p className="mt-4 text-center text-muted-foreground">
          No events with location data for this period. Try a different date range or{" "}
          <Link href="/events" className="text-primary hover:underline">
            browse the list
          </Link>
          .
        </p>
      )}
    </div>
  );
}
