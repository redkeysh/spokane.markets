"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { updateAnalyticsConsent, trackEvent } from "@/lib/analytics";
import {
  denyAnalyticsConsent,
  grantAnalyticsConsent,
  readAnalyticsConsent,
  setUmamiDisabled,
  subscribeToAnalyticsConsent,
} from "@/lib/analytics-consent";
import { hasGlobalPrivacyControl } from "@/lib/umami";

export function ConsentBanner() {
  const [dismissed, setDismissed] = useState(false);
  const storedConsent = useSyncExternalStore(
    subscribeToAnalyticsConsent,
    readAnalyticsConsent,
    () => null
  );

  // Runs on every page that mounts the banner, shown or not. For a visitor who has not
  // answered, the Umami flag is left as it is unless Global Privacy Control is on.
  useEffect(() => {
    if (storedConsent === "granted") updateAnalyticsConsent(true);
    else if (storedConsent === "denied") updateAnalyticsConsent(false);

    if (storedConsent === "denied" || hasGlobalPrivacyControl()) setUmamiDisabled(true);
    else if (storedConsent === "granted") setUmamiDisabled(false);
  }, [storedConsent]);

  function handleAccept() {
    grantAnalyticsConsent();
    trackEvent("consent_accept");
    setDismissed(true);
  }

  function handleDecline() {
    denyAnalyticsConsent();
    setDismissed(true);
  }

  const show = storedConsent === null && !dismissed;

  if (!show) return null;

  return (
    <div
      role="dialog"
      aria-label="Analytics consent"
      className="fixed bottom-0 left-0 right-0 z-[100] border-t border-border bg-background px-4 py-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] sm:px-6"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          We collect anonymous usage analytics on our own infrastructure to improve this
          site. No data is shared with third parties.{" "}
          <Link href="/privacy" className="text-primary underline underline-offset-4 hover:no-underline">
            Privacy Policy
          </Link>
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={handleDecline}>
            Decline
          </Button>
          <Button size="sm" onClick={handleAccept}>
            Allow analytics
          </Button>
        </div>
      </div>
    </div>
  );
}
