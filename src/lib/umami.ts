/**
 * Umami tracking through the self-hosted tracker script (window.umami).
 *
 * - trackUmami and trackUmamiPageview call window.umami.track once the script has loaded.
 *   Until then they queue, poll for the script every 100 ms, flush the queue when it appears,
 *   and drop the queue if it has not appeared within 5 s.
 * - trackUmamiPageviewWhenTitled delays a pageview until document.title is non-empty.
 * - umamiBeforeSend is registered as window.umamiBeforeSend at module load. The tracker
 *   script names it in data-before-send and calls it before every send: it cancels sends
 *   for visitors who opted out and for /admin pages, removes the email and token query
 *   parameters from the url and referrer, and removes the whole query from /unsubscribe urls.
 * - At module load in the browser the localStorage key "umami_visitor_id", which nothing
 *   reads, is removed.
 */

/** localStorage key under which the consent banner stores "granted" or "denied". */
export const CONSENT_STORAGE_KEY = "cookie_consent";
/** localStorage key the Umami tracker checks before every send; any value disables it. */
export const UMAMI_DISABLED_STORAGE_KEY = "umami.disabled";

const UNUSED_VISITOR_ID_STORAGE_KEY = "umami_visitor_id";
const REDACTED_QUERY_PARAMS = new Set(["email", "token"]);

const MAX_EVENT_NAME_LENGTH = 50;
const POLL_INTERVAL_MS = 100;
const POLL_TIMEOUT_MS = 5000;
const TITLE_WAIT_MS = 3000;

type EventData = Record<string, string | number | boolean>;
type TrackerProps = Record<string, unknown>;
type UmamiTrack = (
  eventNameOrPayload?: string | TrackerProps | ((props: TrackerProps) => TrackerProps),
  data?: TrackerProps
) => void;

export type UmamiPayload = Record<string, unknown>;

declare global {
  interface Window {
    umami?: { track?: UmamiTrack };
    umamiBeforeSend?: typeof umamiBeforeSend;
  }
  interface Navigator {
    globalPrivacyControl?: boolean;
  }
}

/** True when the browser sends the Global Privacy Control signal. */
export function hasGlobalPrivacyControl(): boolean {
  try {
    return typeof navigator !== "undefined" && navigator.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

function hasDeniedConsent(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(CONSENT_STORAGE_KEY) === "denied"
    );
  } catch {
    return false;
  }
}

let optedOutInMemory = false;

/**
 * While set to true, umamiBeforeSend cancels every send. The value is kept in memory until
 * the next full page load, so unlike the stored consent and the umami.disabled flag it also
 * works when localStorage is unavailable.
 */
export function setUmamiOptOut(optOut: boolean): void {
  optedOutInMemory = optOut;
}

/** Applies rewrite to the query of a URL or path, leaving every other part as written. */
function rewriteQuery(value: string, rewrite: (query: string) => string): string {
  const hashIndex = value.indexOf("#");
  const beforeHash = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const queryIndex = beforeHash.indexOf("?");
  if (queryIndex === -1) return value;

  const query = rewrite(beforeHash.slice(queryIndex + 1));
  const hash = hashIndex === -1 ? "" : value.slice(hashIndex);
  return `${beforeHash.slice(0, queryIndex)}${query ? `?${query}` : ""}${hash}`;
}

function removeRedactedParams(query: string): string {
  return query
    .split("&")
    .filter((pair) => {
      const rawName = pair.split("=", 1)[0];
      let name = rawName;
      try {
        name = decodeURIComponent(rawName.replace(/\+/g, " "));
      } catch {
        /* malformed escape: compare the raw name */
      }
      return !REDACTED_QUERY_PARAMS.has(name.toLowerCase());
    })
    .join("&");
}

function isPathUnder(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`);
}

/**
 * Umami before-send hook, called by the tracker as fn(type, payload) before each send.
 * Returns null to cancel the send when the visitor declined analytics in the consent banner
 * (stored consent or setUmamiOptOut), the browser sends Global Privacy Control, or the
 * payload's path is under /admin.
 * Otherwise returns a copy of the payload with the query string removed from url on
 * /unsubscribe, and the email and token query parameters (any case) removed from url and
 * referrer. url and referrer keep their form: an absolute URL stays absolute and a path
 * stays a path. Returns the payload unchanged when it cannot be parsed.
 */
export function umamiBeforeSend(_type: string, payload: UmamiPayload): UmamiPayload | null {
  if (optedOutInMemory || hasGlobalPrivacyControl() || hasDeniedConsent()) return null;

  try {
    if (!payload || typeof payload !== "object") return payload;

    const result: UmamiPayload = { ...payload };
    const { url, referrer } = payload;

    if (typeof url === "string" && url) {
      const pathname = new URL(url, location.origin).pathname;
      if (isPathUnder(pathname, "/admin")) return null;
      result.url = isPathUnder(pathname, "/unsubscribe")
        ? rewriteQuery(url, () => "")
        : rewriteQuery(url, removeRedactedParams);
    }

    if (typeof referrer === "string" && referrer) {
      result.referrer = rewriteQuery(referrer, removeRedactedParams);
    }

    return result;
  } catch {
    return payload;
  }
}

type QueuedItem =
  | { type: "pageview"; url: string; title: string }
  | { type: "event"; name: string; data?: EventData };

const queue: QueuedItem[] = [];
let pollTimer: ReturnType<typeof setInterval> | null = null;
let timeoutWarned = false;

function sendPageview(track: UmamiTrack, url: string, title: string): void {
  track((props) => ({ ...props, url, title }));
}

function sendEvent(track: UmamiTrack, name: string, data?: EventData): void {
  if (data && Object.keys(data).length > 0) {
    track((props) => ({ ...props, name, data }));
  } else {
    track(name);
  }
}

function flushQueue(): void {
  const track = window.umami?.track;
  if (typeof track !== "function") return;

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) continue;
    if (item.type === "pageview") {
      sendPageview(track, item.url, item.title);
    } else {
      sendEvent(track, item.name, item.data);
    }
  }

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPoll(): void {
  if (pollTimer) return;

  const start = Date.now();
  pollTimer = setInterval(() => {
    if (typeof window.umami?.track === "function") {
      flushQueue();
      return;
    }
    if (Date.now() - start >= POLL_TIMEOUT_MS) {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (queue.length > 0 && process.env.NODE_ENV === "development" && !timeoutWarned) {
        timeoutWarned = true;
        console.warn(
          "[Umami] Script did not load within 5s; dropping",
          queue.length,
          "queued items"
        );
      }
      queue.length = 0;
    }
  }, POLL_INTERVAL_MS);
}

export function trackUmami(eventName: string, data?: EventData): void {
  if (typeof window === "undefined") return;
  if (!process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID) return;

  let safeName = eventName;
  if (eventName.length > MAX_EVENT_NAME_LENGTH) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        `Umami event name too long (${eventName.length}). Truncating:`,
        eventName
      );
    }
    safeName = eventName.slice(0, MAX_EVENT_NAME_LENGTH);
  }

  const track = window.umami?.track;
  if (typeof track === "function") {
    sendEvent(track, safeName, data);
  } else {
    queue.push({ type: "event", name: safeName, data });
    startPoll();
  }
}

/**
 * Sends a pageview for url (a path with its query string) with the given title.
 * When the script has not loaded yet, the url and title are queued as given.
 */
export function trackUmamiPageview(url: string, title: string): void {
  if (typeof window === "undefined") return;
  if (!process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID) return;

  const track = window.umami?.track;
  if (typeof track === "function") {
    sendPageview(track, url, title);
  } else {
    queue.push({ type: "pageview", url, title });
    startPoll();
  }
}

/**
 * Sends a pageview for url once document.title is non-empty: at once when it already is,
 * otherwise on the first non-empty title seen by a MutationObserver on document.head, after
 * at most 3 s, or on pagehide, whichever comes first. A title is only used while the
 * location still matches the one at call time; after the location changes the pageview is
 * sent with an empty title.
 * Returns a function that sends the pageview at once if it has not been sent. The pageview
 * is sent at most once.
 */
export function trackUmamiPageviewWhenTitled(url: string): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};

  const locationKey = () => window.location.pathname + window.location.search;
  const startKey = locationKey();
  const currentTitle = () => (locationKey() === startKey ? document.title : "");

  let sent = false;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const send = () => {
    if (sent) return;
    sent = true;
    observer?.disconnect();
    if (timer) clearTimeout(timer);
    window.removeEventListener("pagehide", send);
    trackUmamiPageview(url, currentTitle());
  };

  if (currentTitle()) {
    send();
    return send;
  }

  if (typeof MutationObserver === "function" && document.head) {
    observer = new MutationObserver(() => {
      if (currentTitle()) send();
    });
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
  }
  timer = setTimeout(send, TITLE_WAIT_MS);
  window.addEventListener("pagehide", send);
  return send;
}

if (typeof window !== "undefined") {
  window.umamiBeforeSend = umamiBeforeSend;
  try {
    window.localStorage.removeItem(UNUSED_VISITOR_ID_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}
