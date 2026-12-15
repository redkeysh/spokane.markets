"use client";

import dynamic from "next/dynamic";

const AnalyticsProvider = dynamic(
  () => import("@/components/analytics/analytics-provider").then((m) => ({ default: m.AnalyticsProvider })),
  { ssr: false }
);

export function AnalyticsLoader() {
  return <AnalyticsProvider />;
}
