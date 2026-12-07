// Addresses found in data (agent messages, the daemon's state) before they reach the page.

/** A path on this server ("/api/upload/a.png"), not an address elsewhere ("//x", "https://x"). */
export function isLocalUrl(src: string): boolean {
  return /^\/(?![/\\])/.test(src.trim());
}

/**
 * The page a village asks us to open to confirm a link (device flow). The daemon already checked it;
 * checked again here because window.open() of a `javascript:` address would run in this page.
 * https://, or http:// on a loopback name only (localhost, 127.0.0.1, [::1]).
 */
export function isSafeVerificationUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol === "https:") return true;
  const h = u.hostname.toLowerCase();
  return u.protocol === "http:" && (h === "localhost" || h === "127.0.0.1" || h === "[::1]");
}
