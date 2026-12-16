"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  denyAnalyticsConsent,
  grantAnalyticsConsent,
  readAnalyticsConsent,
  subscribeToAnalyticsConsent,
  type AnalyticsConsent,
} from "@/lib/analytics-consent";
import { hasGlobalPrivacyControl } from "@/lib/umami";

function subscribeToNothing() {
  return () => {};
}

/** Shows whether analytics is on in this browser and lets the visitor switch it. Renders nothing on the server. */
export function AnalyticsPreference() {
  const consent = useSyncExternalStore<AnalyticsConsent | undefined>(
    subscribeToAnalyticsConsent,
    readAnalyticsConsent,
    () => undefined
  );
  const gpc = useSyncExternalStore(subscribeToNothing, hasGlobalPrivacyControl, () => false);

  if (consent === undefined) return null;

  if (gpc) {
    return (
      <div className="rounded-md border border-border p-4 text-sm">
        Analytics in this browser: <strong>Off</strong>. Your browser sends a Global Privacy
        Control signal, so analytics stays off.
      </div>
    );
  }

  const on = consent !== "denied";

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <span>
        Analytics in this browser: <strong>{on ? "On" : "Off"}</strong>
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={on ? denyAnalyticsConsent : grantAnalyticsConsent}
      >
        {on ? "Turn analytics off" : "Turn analytics on"}
      </Button>
    </div>
  );
}
