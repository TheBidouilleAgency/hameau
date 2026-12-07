// What hameau remembers about agents, shared by every browser and kept across restarts:
// - a first name per agent, keyed by Claude session id (survives `claude --resume`), else by agent;
// - the "done" sessions already opened in hameau, shown as idle until they change state again.
// herdr only clears "done" when the pane is focused in its own client; hameau does not steal
// that focus, so it keeps its own acknowledgement.

import fs from "node:fs";
import type { AgentStatus, Subagent } from "../shared/protocol.ts";
import type { RawAgent } from "./sources/types.ts";
import { CodedError } from "./errors.ts";
import { isRecord, writeFileAtomic } from "./files.ts";
import { paths } from "./paths.ts";

const FILE = paths.roster();

const FIRST_NAMES = [
  "Alice", "Basile", "Camille", "Diane", "Élise", "Félix", "Gaspard", "Hugo", "Inès", "Jules",
  "Léa", "Margaux", "Nina", "Oscar", "Paul", "Rose", "Simon", "Théo", "Victor", "Zoé",
  "Agathe", "Bastien", "Chloé", "Émile", "Joséphine", "Louise", "Mathis", "Noémie", "Raphaël", "Sacha",
  "Anouk", "Baptiste", "Clara", "Gabin", "Jeanne", "Lucien", "Maël", "Olivia", "Romane", "Timothée",
  // ces prénoms ont leur propre apparence dans le Bureau (CAST, engine.ts)
  "Charlotte", "Enzo", "Jeff",
];
const MAX_NAME = 24;
/** Names of agents not seen for this long are forgotten, so the list does not grow forever. */
const FORGET_MS = 30 * 24 * 3600 * 1000;

interface Roster {
  names: Record<string, { name: string; lastSeen: number }>;
  /** agent id -> acknowledged while "done". */
  seen: Record<string, true>;
}

let roster: Roster = load();
let saveTimer: NodeJS.Timeout | undefined;

function load(): Roster {
  try {
    const r: unknown = JSON.parse(fs.readFileSync(FILE, "utf8"));
    if (!isRecord(r)) return { names: {}, seen: {} };
    return { names: (isRecord(r.names) ? r.names : {}) as Roster["names"], seen: (isRecord(r.seen) ? r.seen : {}) as Roster["seen"] };
  } catch {
    return { names: {}, seen: {} };
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      writeFileAtomic(FILE, JSON.stringify(roster, null, 2), { mode: 0o600, force: true });
    } catch (e) {
      console.error(`roster: cannot save ${FILE}: ${(e as Error).message}`);
    }
  }, 300);
}

export function nameKey(a: Pick<RawAgent, "id" | "sessionId">): string {
  if (a.sessionId) return a.sessionId.toLowerCase();
  return a.id.startsWith("herdr:") ? `pane:${a.id.slice(6)}` : a.id;
}

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}

/** A first name not in `used` (then added to it): the key's own pick, else the next free one, else numbered. */
function freeName(key: string, used: Set<string>): string {
  let i = hash(key) % FIRST_NAMES.length;
  for (let t = 0; t < FIRST_NAMES.length && used.has(FIRST_NAMES[i]!); t++) i = (i + 1) % FIRST_NAMES.length;
  let name = FIRST_NAMES[i]!;
  for (let n = 2; used.has(name); n++) name = `${FIRST_NAMES[i]} ${n}`;
  used.add(name);
  return name;
}

/**
 * Names every agent, hides acknowledged "done" states, and returns the patched agents with the
 * names (key: nameKey).
 */
export function applyRoster(agents: RawAgent[]): { agents: RawAgent[]; names: Record<string, string> } {
  const now = Date.now();
  let dirty = false;

  // Names: keep existing ones, give a free one to newcomers.
  const used = new Set(agents.map((p) => roster.names[nameKey(p)]?.name).filter((n): n is string => !!n));
  for (const p of [...agents].sort((a, b) => a.id.localeCompare(b.id))) {
    const key = nameKey(p);
    const entry = roster.names[key];
    if (entry) {
      if (now - entry.lastSeen > 60_000) {
        entry.lastSeen = now;
        dirty = true;
      }
      continue;
    }
    roster.names[key] = { name: freeName(key, used), lastSeen: now };
    dirty = true;
  }
  for (const [k, v] of Object.entries(roster.names)) {
    if (now - v.lastSeen > FORGET_MS) {
      delete roster.names[k];
      dirty = true;
    }
  }

  // Acknowledged "done": shown as idle; forgotten as soon as the agent leaves "done".
  const patched = agents.map((p) => {
    if (!roster.seen[p.id]) return p;
    if (p.status === "done") return { ...p, status: "idle" as AgentStatus };
    delete roster.seen[p.id];
    dirty = true;
    return p;
  });
  for (const id of Object.keys(roster.seen)) {
    if (!agents.some((p) => p.id === id)) {
      delete roster.seen[id];
      dirty = true;
    }
  }

  if (dirty) save();
  const names = Object.fromEntries(agents.map((p) => [nameKey(p), roster.names[nameKey(p)]!.name]));
  return { agents: patched, names };
}

/** Subagents are short-lived: their names are forgotten sooner. */
const FORGET_SUB_MS = 2 * 24 * 3600 * 1000;

/**
 * Gives a first name to every subagent (key `sub:<agent id>`), unique among the names in use
 * (sessions' and other subagents'). Mutates `first` on each subagent.
 */
export function nameSubagents(all: Subagent[], sessionNames: Iterable<string>) {
  const now = Date.now();
  let dirty = false;
  const used = new Set(sessionNames);
  for (const s of all) {
    const known = roster.names[`sub:${s.id}`];
    if (known) used.add(known.name);
  }
  for (const s of all) {
    const key = `sub:${s.id}`;
    let entry = roster.names[key];
    if (!entry) {
      entry = roster.names[key] = { name: freeName(key, used), lastSeen: now };
      dirty = true;
    } else if (now - entry.lastSeen > 60_000) {
      entry.lastSeen = now;
      dirty = true;
    }
    s.first = entry.name;
  }
  for (const [k, v] of Object.entries(roster.names)) {
    if (k.startsWith("sub:") && now - v.lastSeen > FORGET_SUB_MS) {
      delete roster.names[k];
      dirty = true;
    }
  }
  if (dirty) save();
}

export function renameAgent(key: string, name: string) {
  // The key comes from the browser: it must not reach Object.prototype through `names[key] =`.
  if (key === "__proto__") throw new CodedError("clé de prénom invalide");
  const clean = name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  if (!clean) throw new CodedError("prénom vide", "emptyName");
  roster.names[key] = { name: clean, lastSeen: Date.now() };
  save();
}

/** Only an agent currently "done" can be acknowledged. */
export function markSeen(agents: RawAgent[], id: string): boolean {
  const p = agents.find((x) => x.id === id);
  if (p?.status !== "done") return false;
  roster.seen[id] = true;
  save();
  return true;
}
