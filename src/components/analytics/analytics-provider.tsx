"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { useEffect } from "react";
import {
  initializeAnalyticsSession,
  pushDataLayer,
  setAnalyticsContext,
  trackSessionUser,
} from "@/lib/analytics";
import { trackUmamiPageviewWhenTitled } from "@/lib/umami";

const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID;
const UMAMI_PAGEVIEW_DEBOUNCE_MS = 150;

export function AnalyticsProvider() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const session = authClient.useSession();

  useEffect(() => {
    if (typeof window === "undefined") return;
    initializeAnalyticsSession();

    if (GTM_ID) {
      pushDataLayer({
        event: "page_view",
        page_path: pathname,
        page_location: `${window.location.origin}${pathname}`,
        page_title: document.title,
      });
    }
  }, [pathname]);

  // Umami records one pageview per URL change, query changes included. A URL that changes
  // again within the debounce is not recorded. A pageview still waiting for its title when
  // the URL changes is sent at once with its own URL.
  useEffect(() => {
    let flushPageview: (() => void) | undefined;
    const timer = setTimeout(() => {
      flushPageview = trackUmamiPageviewWhenTitled(pathname + window.location.search);
    }, UMAMI_PAGEVIEW_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      flushPageview?.();
    };
  }, [pathname, search]);

  // /auth/redirect leaves with a full page load as soon as the session resolves, which can
  // drop a queued event; the sign-in is recorded on the page it redirects to.
  const onAuthRedirect = pathname.startsWith("/auth/redirect");

  useEffect(() => {
    if (typeof window === "undefined" || session.isPending) return;

    const user = session.data?.user as { id?: string; role?: string } | undefined;
    // A failed session fetch also has no user; only a successful one means signed out.
    // After a failed fetch the analytics context keeps its previous auth_state.
    if (user?.id || !session.error) {
      setAnalyticsContext({
        auth_state: user?.id ? "authenticated" : "anonymous",
        user_role: user?.role ?? undefined,
      });
      if (!onAuthRedirect) trackSessionUser(user?.id ?? null);
    }

    if (!GTM_ID) return;
    const role = user?.role?.toLowerCase() ?? "consumer";
    const hasVendorProfile =
      !!user && "hasVendorProfile" in user
        ? (user as { hasVendorProfile?: boolean }).hasVendorProfile
        : false;

    pushDataLayer({
      event: "user_properties",
      role,
      has_vendor_profile: hasVendorProfile,
    });
  }, [session.data, session.isPending, session.error, onAuthRedirect]);

  return null;
}
