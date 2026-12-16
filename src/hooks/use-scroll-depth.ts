"use client";

import { useEffect, useRef } from "react";
import { trackEvent } from "@/lib/analytics";

const DEFAULT_THRESHOLDS = [50, 100];

/**
 * Builds the scroll listener for useScrollDepth. It sends `eventName` once per threshold in
 * `thresholds` (recorded in `fired`) with `pagePath` as page_path, and does nothing while
 * window.location.pathname differs from `pagePath`.
 */
export function createScrollDepthHandler(
  eventName: string,
  thresholds: number[],
  fired: Set<number>,
  pagePath: string
): () => void {
  return () => {
    if (window.location.pathname !== pagePath) return;

    const scrollTop = window.scrollY;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (docHeight <= 0) return;

    const percent = Math.round((scrollTop / docHeight) * 100);

    for (const thresh of thresholds) {
      if (percent >= thresh && !fired.has(thresh)) {
        fired.add(thresh);
        trackEvent(eventName, { depth: thresh, page_path: pagePath });
      }
    }
  };
}

/**
 * Tracks scroll depth. Fires once per threshold when user scrolls past it.
 * Use on key detail pages where content-depth signal is useful.
 */
export function useScrollDepth(
  eventName: string,
  thresholds: number[] = DEFAULT_THRESHOLDS
): void {
  const firedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const handleScroll = createScrollDepthHandler(
      eventName,
      thresholds,
      firedRef.current,
      window.location.pathname
    );

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener("scroll", handleScroll);
  }, [eventName, thresholds]);
}
