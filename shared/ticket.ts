// Ticket key of a work branch ("feature/demo-137-dashboard" -> "DEMO-137"). This pattern belongs to the
// publication spec (docs/spec/publication.md, "Ticket keys"): a team server checks keys with the same one.
// A prefix is a letter, then letters, digits or underscores, 2 to 20 characters (as Jira allows
// project keys); then a dash and 1 to 7 digits.
// A match may start right after an underscore ("fix_payment_demo-42"); every match is scanned.
// Only the key ever leaves the machine, never the branch name, and only when its prefix (the part
// before the dash) is one the village said it knows (see server/account.ts).

export const TICKET_KEY_RE = /(?<![A-Z0-9])([A-Z][A-Z0-9_]{1,19}-\d{1,7})(?!\d)/;

/** Longest key the pattern accepts: 20 (prefix) + 1 (dash) + 7 (number). Same in the publication spec. */
export const TICKET_KEY_MAX = 28;

/** A ticket prefix (a Jira project key) on its own. */
export const TICKET_PREFIX_RE = /^[A-Z][A-Z0-9_]{1,19}$/;

const MAX_KEYS = 12;

/**
 * Every key a branch name may stand for, in order: each match of the pattern (global scan:
 * "hotfix_2026-01-demo-5" gives HOTFIX_2026-01, then DEMO-5), each expanded with keyCandidates.
 * Upper case, without duplicates. The rule of the publication spec (docs/spec/publication.md).
 */
export function ticketKeysOf(branch: string | null | undefined): string[] {
  const out: string[] = [];
  if (!branch) return out;
  for (const m of branch.toUpperCase().matchAll(new RegExp(TICKET_KEY_RE.source, "g"))) {
    for (const k of keyCandidates(m[1]!)) if (!out.includes(k)) out.push(k);
    if (out.length >= MAX_KEYS) break;
  }
  return out.slice(0, MAX_KEYS);
}

/** The first ticket key in a branch name (case-insensitive), upper case, or null. */
export function ticketKeyOf(branch: string | null | undefined): string | null {
  return ticketKeysOf(branch)[0] ?? null;
}

/** "DEMO-137" -> "DEMO". */
export function prefixOf(key: string): string {
  return key.slice(0, key.lastIndexOf("-"));
}

/**
 * Since prefixes may hold underscores, "feat_demo-12" reads "FEAT_DEMO-12". The keys a match may stand
 * for, longest first: the match itself, then what follows each underscore of its prefix when that is
 * still a valid prefix ("FEAT_DEMO-12" -> ["FEAT_DEMO-12", "DEMO-12"]). Same rule in the publication spec.
 */
export function keyCandidates(key: string): string[] {
  const dash = key.lastIndexOf("-");
  if (dash < 0) return [key];
  const prefix = key.slice(0, dash);
  const out = [key];
  for (let i = prefix.indexOf("_"); i >= 0; i = prefix.indexOf("_", i + 1)) {
    const rest = prefix.slice(i + 1);
    if (TICKET_PREFIX_RE.test(rest)) out.push(`${rest}${key.slice(dash)}`);
  }
  return out;
}

/**
 * The key to send given the prefixes a village accepts: the first of the branch's keys (ticketKeysOf,
 * or the candidates of a single key) whose prefix is allowed, or null. Nothing else may leave.
 */
export function allowedKey(keys: string | readonly string[] | null | undefined, allowed: ReadonlySet<string>): string | null {
  if (!keys) return null;
  const list = typeof keys === "string" ? keyCandidates(keys) : keys;
  return list.find((k) => k.length <= TICKET_KEY_MAX && allowed.has(prefixOf(k))) ?? null;
}
