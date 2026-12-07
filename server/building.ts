// The building's name in a village, when the person gives none. It is published, so it must say
// nothing about them: never the host name (often "Prénom's MacBook") nor the account name. A neutral
// "Atelier" plus a short random suffix, chosen once and kept in config.json ("defaultBuilding"), so
// every village linked from this machine shows the same name until the person picks another.

import crypto from "node:crypto";
import { readConfig, updateConfig } from "./config.ts";
import { PUBLISH_LIMITS } from "../shared/protocol.ts";

export const MAX_BUILDING_NAME = 40;
// No 0/O, 1/I/L: the suffix is read on a sign.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const STORED = /^Atelier [2-9A-HJKMNP-Z]{4}$/;

/** A name typed by the person, cleaned (control characters, spaces, length); empty if nothing is left. */
export function cleanBuildingName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_BUILDING_NAME);
}

export function randomBuildingName(): string {
  const bytes = crypto.randomBytes(4);
  return `Atelier ${[...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("")}`;
}

/** A name chosen but not stored (see below): kept for as long as this process runs. */
let unsaved: string | undefined;

/** This machine's neutral default name: read from config.json, or chosen now and stored there. */
export function defaultBuildingName(): string {
  const cfg = readConfig();
  if (typeof cfg.defaultBuilding === "string" && STORED.test(cfg.defaultBuilding)) return cfg.defaultBuilding;
  const name = unsaved ?? randomBuildingName();
  try {
    updateConfig((c) => {
      c.defaultBuilding = name;
    });
    unsaved = undefined;
  } catch {
    // A read-only home, or a config file that cannot be read and is therefore never replaced
    // (server/config.ts): the name is not stored. Still neutral, and the same until a restart.
    unsaved = name;
  }
  return name;
}

/**
 * Whether a stored name looks like the default older versions suggested: the machine's host name or
 * "L'atelier de <account>". The person may have kept it on purpose, so it is never renamed; the
 * settings only point out that it is published (see villageState).
 */
export function looksPersonal(name: string, host: string, user: string): boolean {
  const n = name.trim().toLowerCase();
  const full = host.toLowerCase();
  const short = full.replace(/\.local$/, "");
  // A stored name is cut to the published length: a long host name is still recognized once cut.
  const cut = (x: string) => x.slice(0, PUBLISH_LIMITS.maxNameLength);
  return !!n && [full, short, cut(full), cut(short), `l'atelier de ${user.toLowerCase()}`].includes(n);
}
