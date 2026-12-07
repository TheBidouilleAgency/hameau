// Explicit declarations: any agentic workflow (an orchestrator plugin, Cohorte, a script) tells
// Hameau what a session is, instead of Hameau guessing. Two ways in:
// - environment, read by the hook on every event: HAMEAU_ROLE, HAMEAU_TEAM, HAMEAU_CONTROL,
//   HAMEAU_MANAGER, HAMEAU_MISSION (set when the session is launched);
// - the `hameau` command, from inside a session (it posts to /api/declare with
//   CLAUDE_CODE_SESSION_ID): mission title, status, fields, link, and the same keys.
//
// A team is one orchestrator and the sessions it pilots or watches: several orchestrators can run
// side by side (one per project), each with its own team.
// Declarations win over the missions board and over any guess. Kept on disk for a week.

import fs from "node:fs";
import type { Control } from "../shared/protocol.ts";
import { isRecord, writeFileAtomic } from "./files.ts";
import { paths } from "./paths.ts";

export interface Declaration {
  role?: "orchestrator" | "agent";
  /** Team name, shared by an orchestrator and its sessions ("acme", "cohorte"…). */
  team?: string;
  control?: Control;
  /** Session id of the session that pilots or watches this one. */
  manager?: string;
  mission?: { title?: string; status?: string; link?: string; fields?: Record<string, string> };
  at: number;
}

const FILE = paths.declarations();
const FORGET_MS = 7 * 24 * 3600_000;
const MAX = { text: 120, field: 200, fields: 12 };

let decl: Record<string, Declaration> = load();
let saveTimer: NodeJS.Timeout | undefined;

function load(): Record<string, Declaration> {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(FILE, "utf8"));
    // A damaged or hand-edited file must not break every refresh: keep only well-formed entries.
    if (!isRecord(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => isRecord(v) && typeof v.at === "number")) as Record<string, Declaration>;
  } catch {
    return {};
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const now = Date.now();
    for (const [k, v] of Object.entries(decl)) if (now - v.at > FORGET_MS) delete decl[k];
    try {
      // Mission titles and team names may name a client: this user only.
      writeFileAtomic(FILE, JSON.stringify(decl, null, 2), { mode: 0o600, force: true });
    } catch (e) {
      console.error(`déclarations : écriture impossible (${(e as Error).message})`);
    }
  }, 300);
}

const clean = (v: unknown, n = MAX.text): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  return s || undefined;
};
const SESSION_RE = /^[0-9a-f-]{8,64}$/i;

export function getDeclaration(sessionId: string | null | undefined): Declaration | null {
  return sessionId ? (decl[sessionId.toLowerCase()] ?? null) : null;
}

/**
 * Merges what a session declares. Unknown or invalid values are ignored; an empty string clears
 * a key. Returns true when something changed.
 */
export function declare(sessionId: string, input: Record<string, unknown>): boolean {
  const id = sessionId.toLowerCase();
  if (!SESSION_RE.test(id)) throw new Error("identifiant de session invalide");
  const cur: Declaration = decl[id] ? structuredClone(decl[id]) : { at: Date.now() };
  const before = JSON.stringify({ ...cur, at: 0 });
  const has = (k: string) => typeof input[k] === "string";
  const cleared = (k: string) => input[k] === "";

  if (has("role")) {
    const r = clean(input.role)?.toLowerCase();
    if (cleared("role")) delete cur.role;
    else if (r === "orchestrator" || r === "orchestrateur") cur.role = "orchestrator";
    else if (r === "agent") cur.role = "agent";
  }
  if (has("team")) {
    if (cleared("team")) delete cur.team;
    else cur.team = clean(input.team, 40);
  }
  if (has("control")) {
    const c = clean(input.control)?.toLowerCase();
    if (cleared("control")) delete cur.control;
    else if (c === "piloted" || c === "pilotée" || c === "pilotee") cur.control = "piloted";
    else if (c === "observed" || c === "observée" || c === "observee") cur.control = "observed";
    else if (c === "free" || c === "autonome") cur.control = "free";
  }
  if (has("manager")) {
    const m = clean(input.manager)?.toLowerCase();
    if (cleared("manager")) delete cur.manager;
    else if (m && SESSION_RE.test(m) && m !== id) cur.manager = m;
  }
  const mission = { ...(cur.mission ?? {}) };
  for (const k of ["title", "status", "link"] as const) {
    if (has(k)) {
      if (cleared(k)) delete mission[k];
      else mission[k] = clean(input[k], k === "link" ? 300 : MAX.text);
    }
  }
  if (mission.link && !/^https?:\/\//.test(mission.link)) delete mission.link;
  if (input.fields && typeof input.fields === "object") {
    const fields = { ...(mission.fields ?? {}) };
    for (const [k, v] of Object.entries(input.fields as Record<string, unknown>)) {
      const key = clean(k, 40);
      if (!key) continue;
      if (v === "") delete fields[key];
      else {
        const val = clean(v, MAX.field);
        if (val && (key in fields || Object.keys(fields).length < MAX.fields)) fields[key] = val;
      }
    }
    mission.fields = fields;
  }
  if (input.clear_mission === true || input.clear_mission === "1") delete cur.mission;
  else if (Object.values(mission).some((v) => v && (typeof v !== "object" || Object.keys(v).length))) cur.mission = mission;
  else delete cur.mission;

  cur.at = Date.now();
  decl[id] = cur;
  const changed = JSON.stringify({ ...cur, at: 0 }) !== before;
  save();
  return changed;
}

/** Everything a session declared about itself is forgotten. */
export function forget(sessionId: string): boolean {
  const id = sessionId.toLowerCase();
  if (!decl[id]) return false;
  delete decl[id];
  save();
  return true;
}
