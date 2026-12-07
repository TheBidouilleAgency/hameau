// Where a device token and the building's snapshots may be sent (review item C9). Over plain
// http:// they would cross the network in clear (a café's Wi-Fi), so only https:// is accepted,
// except for a village developed on this machine.
//
// "On this machine" means the literal loopback names only: localhost, 127.0.0.1, [::1]. Not
// *.localhost nor .test: the system resolver may send those to ordinary DNS, and checking the
// resolution first would still leave a gap between the check and the request.

const LITERALS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** http:// is fine for these: the traffic never leaves the machine. */
export function isLocalDevHost(hostname: string): boolean {
  return LITERALS.has(hostname.toLowerCase().replace(/\.$/, ""));
}

export const INSECURE_VILLAGE =
  "adresse du village refusée : seul https:// est accepté (le jeton de l'appareil et l'instantané partiraient en clair) ; http:// ne l'est que pour un village sur cette machine (localhost, 127.0.0.1, [::1])";

/** Why this village address can't receive a token or a snapshot, or null if it can. */
export function villageUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `adresse du village invalide : ${raw.slice(0, 80)}`;
  }
  if (url.protocol === "https:") return null;
  if (url.protocol === "http:" && isLocalDevHost(url.hostname)) return null;
  return INSECURE_VILLAGE;
}

/** Same, for the senders (kept asynchronous so a later check can be added without touching them). */
export async function checkVillageUrl(raw: string): Promise<string | null> {
  return villageUrlProblem(raw);
}

/**
 * The page a village sends the person to (device flow): https://, or http:// only on the exact
 * origin (scheme, host, port) of a village on this machine. Anything else (javascript:, data:, another
 * http host or port) is refused, here and again in the interface before it opens a window.
 */
export function safeVerificationUri(uri: unknown, villageUrl: string): string | null {
  if (typeof uri !== "string") return null;
  let u: URL;
  let v: URL;
  try {
    u = new URL(uri);
    v = new URL(villageUrl);
  } catch {
    return null;
  }
  if (u.protocol === "https:") return u.href;
  if (u.protocol === "http:" && u.origin === v.origin && isLocalDevHost(u.hostname)) return u.href;
  return null;
}
