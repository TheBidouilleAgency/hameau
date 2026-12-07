// A native client (a desktop app wrapping the Bureau) shows this page in a web view that has no IPC.
// It marks the page at load (`window.__hameauApp`, our origin only); the page asks it something
// by navigating to `/__hameau-app__/<what>`, a navigation the app cancels and answers with a
// `hameau-app` event on `window`. Outside the app (a browser), none of this exists.

/** "pending": the app asked macOS, whose banner awaits an answer (desktop app only). */
export type NotifPermission = NotificationPermission | "unsupported" | "pending";

interface AppMark {
  /** The app's name, as System Settings shows it. */
  appName?: string;
  /** The last answers of the app, kept for the listeners that come late. */
  notifications?: NotifPermission;
  location?: AppLocation;
}

declare global {
  interface Window {
    __hameauApp?: AppMark;
  }
}

export const inDesktopApp = (): boolean => typeof window !== "undefined" && !!window.__hameauApp;

/** What the page can ask the app. */
export type AppRequest = "notifications" | "notifications/request" | "notifications/test" | "notifications/settings" | "location";

/** The app's name as System Settings shows it ("Hameau" when the app does not say). */
export const appName = (): string => (typeof window.__hameauApp?.appName === "string" && window.__hameauApp.appName) || "Hameau";

export function askApp(what: AppRequest) {
  if (inDesktopApp()) location.assign(`/__hameau-app__/${what}`);
}

/** The position the app found (rounded to ~1 km already), or why not. */
export type AppLocation = { lat: number; lon: number } | "denied" | "unavailable";

/** The position in a `hameau-app` event, if it holds one. */
export function locationOf(detail: unknown): AppLocation | null {
  const l = (detail as AppMark | null)?.location as unknown;
  if (l === "denied" || l === "unavailable") return l;
  if (l && typeof l === "object") {
    const { lat, lon } = l as { lat?: unknown; lon?: unknown };
    if (typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  }
  return null;
}

/**
 * Asks the app for the position (macOS asks the person the first time) and waits for its answer.
 * Only an answer that comes after the request counts.
 */
export function askAppLocation(timeoutMs = 120_000): Promise<AppLocation> {
  return new Promise((resolve) => {
    const done = (l: AppLocation) => {
      clearTimeout(timer);
      window.removeEventListener("hameau-app", on);
      resolve(l);
    };
    const on = (e: Event) => {
      const l = locationOf((e as CustomEvent).detail);
      if (l) done(l);
    };
    // the system prompt can stay open a while; past this, "unavailable"
    const timer = setTimeout(() => done("unavailable"), timeoutMs);
    window.addEventListener("hameau-app", on);
    askApp("location");
  });
}

const PERMISSIONS: readonly string[] = ["granted", "denied", "default", "unsupported", "pending"];

/** The notification permission in a `hameau-app` event (or the mark), if it holds one. */
export function permissionOf(detail: unknown): NotifPermission | null {
  const p = (detail as AppMark | null)?.notifications;
  return typeof p === "string" && PERMISSIONS.includes(p) ? (p as NotifPermission) : null;
}

/** Calls `fn` with each permission the app reports, the last known one first. */
export function onAppPermission(fn: (p: NotifPermission) => void): () => void {
  const known = permissionOf(window.__hameauApp);
  if (known) fn(known);
  const on = (e: Event) => {
    const p = permissionOf((e as CustomEvent).detail);
    if (p) fn(p);
  };
  window.addEventListener("hameau-app", on);
  return () => window.removeEventListener("hameau-app", on);
}
