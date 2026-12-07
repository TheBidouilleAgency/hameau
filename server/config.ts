// config.json: the user's own file. People write their mission boards there by hand
// (server/missions.ts); Hameau adds a few settings of its own next to them: the sign's name, the
// interface language, the default building name.
//
// Reading never fails: a missing or damaged file gives no settings. Writing never replaces a file
// that could not be read: a typo in a hand-edited file must not cost its owner the boards. The
// setting is refused instead (ConfigUnreadable), the file stays byte for byte as it was, and the
// person fixes it.

import fs from "node:fs";
import { CodedError } from "./errors.ts";
import { isRecord, readJsonCached, writeFileAtomic } from "./files.ts";
import { CONFIG_FILE } from "./missions.ts";

/** config.json exists but is not a JSON object: nothing was written, the file is as it was. */
export class ConfigUnreadable extends CodedError {
  constructor(file = CONFIG_FILE) {
    super(`${file} n'est pas un objet JSON valide : le fichier est laissé tel quel, corrige-le pour enregistrer ce réglage`, "configUnreadable", { path: file });
  }
}

/**
 * What the file holds, or nothing when it is missing or is not a JSON object. Read at every refresh
 * (the sign, the language, every link's name): from disk only when the file changed.
 */
export function readConfig(): Record<string, unknown> {
  const cfg = readJsonCached(CONFIG_FILE);
  return isRecord(cfg) ? cfg : {};
}

/**
 * Applies `change` to the file's settings and saves them, keeping everything else it holds. A
 * missing file is created (private); an existing one keeps its permissions. A file that exists but
 * cannot be read as a JSON object (syntax error, `null`, a list, empty) is never written: this
 * throws ConfigUnreadable. A change that changes nothing writes nothing.
 */
export function updateConfig(change: (cfg: Record<string, unknown>) => void): void {
  // Straight from the disk, not from the cache: what is about to be replaced is what is there now.
  let text: string | null = null;
  try {
    text = fs.readFileSync(CONFIG_FILE, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new ConfigUnreadable();
  }
  let cfg: Record<string, unknown> = {};
  if (text !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ConfigUnreadable();
    }
    if (!isRecord(parsed)) throw new ConfigUnreadable();
    cfg = parsed;
  }
  const before = JSON.stringify(cfg);
  change(cfg);
  if (JSON.stringify(cfg) === before) return;
  // The user's own file (boards, sign): its permissions are kept; a new one is private.
  writeFileAtomic(CONFIG_FILE, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
}
