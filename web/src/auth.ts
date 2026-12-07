// The browser's side of the local token (server/auth.ts). The page never sees the token itself:
//
// - `hameau open`, `npm run open` or the desktop app open `/#open=<one-time code>`. The code is taken
//   out of the address before anything else runs (so it doesn't stay in the bar nor in the next
//   history entries) and traded once for a session (POST /api/session).
// - The session is kept in localStorage: per origin, port included, so no other page, not even
//   another server on 127.0.0.1, can read it. Every API call sends it in `x-hameau-session`, a header
//   no other page can attach (it would need a preflight, which the daemon always refuses).
// - A session lasts 7 days at most, and dies with the token. Without one, the page only explains how
//   to open Hameau (`hameau open`, `npm run open`, the app): no field to paste the token, which a
//   fake page on another localhost port could imitate to collect it.

import { useSyncExternalStore } from "react";

const KEY = "hameau:session";

export type AuthPhase = "opening" | "ready" | "locked";
interface AuthState {
  phase: AuthPhase;
  session: string | null;
  /** Why the page is locked: the code was refused, the session expired… (a daemon error code). */
  reason: string | null;
}

function storedSession(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Removes `open=<code>` from the address (keeping `#agent=…` and the rest) and returns the code. */
export function takeOpenCode(loc: { hash: string; pathname: string; search: string } = location, replace = (url: string) => history.replaceState(history.state, "", url)): string | null {
  // Raw string work: the other parts (`agent=herdr%3A…`) keep their exact encoding.
  const parts = loc.hash.replace(/^#/, "").split("&");
  const found = parts.find((p) => p.startsWith("open="));
  if (!found) return null;
  const rest = parts.filter((p) => p && !p.startsWith("open=")).join("&");
  replace(loc.pathname + loc.search + (rest ? `#${rest}` : ""));
  const code = found.slice(5);
  return /^[A-Za-z0-9_-]{16,128}$/.test(code) ? code : null;
}

let state: AuthState = { phase: "locked", session: null, reason: null };
const listeners = new Set<() => void>();

function set(next: Partial<AuthState>) {
  state = { ...state, ...next };
  for (const fn of listeners) fn();
}

/** The current phase and session; components re-render when they change. */
export function useAuth(): AuthState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

export const authState = () => state;

/** The header every API call carries (empty while locked). */
export function authHeaders(): Record<string, string> {
  return state.session ? { "x-hameau-session": state.session } : {};
}

/** The daemon refused our session (rotation, or a session from another machine): back to the lock screen. */
export function sessionRefused(reason = "sessionInvalid") {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  set({ phase: "locked", session: null, reason });
}

/** "Se déconnecter": forgets this browser's session (the others keep theirs). */
export function logout() {
  sessionRefused("loggedOut");
}

/**
 * "Déconnecter tous les navigateurs": asks the daemon for a new token, then forgets this browser's
 * session. If the daemon refuses (token not writable…), nothing changed: the error is thrown and this
 * browser stays signed in, so the person sees it failed instead of believing it worked.
 */
export async function logoutEverywhere(rotate: () => Promise<unknown>, signOut: () => void = logout): Promise<void> {
  await rotate();
  signOut();
}

/** Trades a one-time code for a session. */
export async function exchange(body: { code: string }): Promise<boolean> {
  set({ phase: "opening", reason: null });
  try {
    const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as { session?: string; code?: string };
    if (!res.ok || !data.session) {
      set({ phase: state.session ? "ready" : "locked", reason: data.code ?? "codeInvalid" });
      return false;
    }
    try {
      localStorage.setItem(KEY, data.session);
    } catch {
      /* private mode: the session lives as long as the page */
    }
    set({ phase: "ready", session: data.session, reason: null });
    return true;
  } catch {
    set({ phase: state.session ? "ready" : "locked", reason: "unreachable" });
    return false;
  }
}

/** fetch() with the session; a 401 locks the page. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(input, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), ...authHeaders() } });
  if (res.status === 401) sessionRefused();
  return res;
}

/** Called once at start (before React renders): takes the code from the address, if any. */
export function startAuth() {
  const code = takeOpenCode();
  const saved = storedSession();
  state = { phase: code ? "opening" : saved ? "ready" : "locked", session: saved, reason: null };
  if (code) void exchange({ code });
  // The desktop app may hand a new code to a page that is already open.
  window.addEventListener("hashchange", () => {
    const next = takeOpenCode();
    if (next) void exchange({ code: next });
  });
}
