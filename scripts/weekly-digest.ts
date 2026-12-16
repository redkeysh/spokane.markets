import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Resend } from "resend";
import { sendWithUnsubscribeHeaders } from "../src/server/email/send-with-headers";
import { getEventDateRange, scheduleDayDateFilter } from "../src/lib/date-ranges";
import { formatDateOnlyUTC, formatEventTimeFromSchedule } from "../src/lib/utils";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});
const prisma = new PrismaClient({ adapter });

type DigestEvent = {
  title: string;
  slug: string;
  venue: { name: string; neighborhood: string | null };
  scheduleDays: { date: Date; startTime: string; endTime: string; allDay: boolean }[];
};

/** Published events with a schedule day in this week's window (today and the next 6 days, Pacific), soonest first. */
async function getEventsForDigest(
  now: Date,
  areaFilter: { venue?: { neighborhood: { in: string[] } } }
): Promise<DigestEvent[]> {
  const dates = scheduleDayDateFilter(getEventDateRange("week", now), now);
  const events = await prisma.event.findMany({
    where: {
      status: "PUBLISHED",
      deletedAt: null,
      scheduleDays: { some: { date: dates } },
      ...areaFilter,
    },
    select: {
      title: true,
      slug: true,
      venue: { select: { name: true, neighborhood: true } },
      scheduleDays: {
        where: { date: dates },
        orderBy: { date: "asc" },
        select: { date: true, startTime: true, endTime: true, allDay: true },
      },
    },
  });
  return events
    .filter((event) => event.scheduleDays.length > 0)
    .sort((a, b) => {
      const aFirst = formatDateOnlyUTC(a.scheduleDays[0].date);
      const bFirst = formatDateOnlyUTC(b.scheduleDays[0].date);
      if (aFirst !== bFirst) return aFirst < bFirst ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
}

async function main() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("RESEND_API_KEY is not set — skipping digest send.");
    return;
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://spokane.markets";
  const resend = new Resend(apiKey);

  const now = new Date();

  const subscribers = await prisma.subscriber.findMany();
  console.log(`Found ${subscribers.length} subscriber(s)`);

  let sentCount = 0;
  let errorCount = 0;

  for (const subscriber of subscribers) {
    const user = await prisma.user.findUnique({
      where: { email: subscriber.email.toLowerCase() },
      include: { notificationPreference: true },
    });
    if (user?.notificationPreference) {
      if (user.notificationPreference.emailsPausedAt) {
        console.log(`Skipping ${subscriber.email} — emails paused`);
        continue;
      }
      if (!user.notificationPreference.weeklyDigestEnabled) {
        console.log(`Skipping ${subscriber.email} — weekly digest disabled`);
        continue;
      }
    }

    const areaFilter =
      subscriber.areas.length > 0
        ? { venue: { neighborhood: { in: subscriber.areas } } }
        : {};

    const events = await getEventsForDigest(now, areaFilter);

    if (events.length === 0) {
      console.log(`No events for ${subscriber.email} — skipping`);
      continue;
    }

    const eventsHtml = events
      .map((event) => {
        const date = formatEventTimeFromSchedule(event.scheduleDays);

        const neighborhood = event.venue.neighborhood
          ? ` · ${event.venue.neighborhood}`
          : "";

        return `
          <tr>
            <td style="padding:12px 0;border-bottom:1px solid #eee;">
              <a href="${appUrl}/events/${event.slug}" style="color:#16a34a;font-weight:600;text-decoration:none;font-size:16px;">
                ${escapeHtml(event.title)}
              </a>
              <div style="color:#666;font-size:14px;margin-top:4px;">
                ${escapeHtml(date)} · ${escapeHtml(event.venue.name)}${escapeHtml(neighborhood)}
              </div>
            </td>
          </tr>`;
      })
      .join("");

    const html = `
      <!DOCTYPE html>
      <html>
      <head><meta charset="utf-8"></head>
      <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#333;">
        <h1 style="color:#16a34a;font-size:24px;margin-bottom:4px;">This Week in Spokane Markets</h1>
        <p style="color:#888;margin-top:0;">Here are ${events.length} upcoming event${events.length === 1 ? "" : "s"} for you:</p>
        <table style="width:100%;border-collapse:collapse;">
          ${eventsHtml}
        </table>
        <p style="margin-top:24px;font-size:13px;color:#999;">
          <a href="${appUrl}/unsubscribe?email=${encodeURIComponent(subscriber.email)}" style="color:#999;">Unsubscribe</a>
        </p>
      </body>
      </html>`;

    try {
      await sendWithUnsubscribeHeaders(resend, {
        from: "Spokane Markets <digest@spokane.markets>",
        to: subscriber.email,
        subject: "This Week in Spokane Markets",
        html,
        unsubscribe: { type: "digest", email: subscriber.email },
      });
      sentCount++;
      console.log(`Sent to ${subscriber.email}`);
    } catch (err) {
      errorCount++;
      console.error(`Failed to send to ${subscriber.email}:`, err);
    }
  }

  console.log(`\nDigest complete: ${sentCount} sent, ${errorCount} errors`);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

main()
  .catch((err) => {
    console.error("Fatal error in weekly digest:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
