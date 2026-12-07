// The name on the hamlet's signs (the big sign above the lobby, the one over the door). Stored in
// ~/.config/hameau/config.json ("brand"), next to the boards; by default the building's name in
// its first village, else "Mon hameau".

import { readConfig, updateConfig } from "./config.ts";
import { readLinks } from "./publish.ts";

const MAX = 40;

export function brand(): string {
  const b = readConfig().brand;
  if (typeof b === "string" && b.trim()) return b.trim().slice(0, MAX);
  return readLinks()[0]?.name || "Mon hameau";
}

/** No name chosen and no building name: the sign shows the default, which the interface translates. */
export function brandIsDefault(): boolean {
  const b = readConfig().brand;
  return !(typeof b === "string" && b.trim()) && !readLinks()[0]?.name;
}

/**
 * Saves the sign's name (empty: back to the default); keeps the rest of the config file. A config
 * file that cannot be read is left as it is (ConfigUnreadable, server/config.ts).
 */
export function setBrand(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX);
  updateConfig((cfg) => {
    if (clean) cfg.brand = clean;
    else delete cfg.brand;
  });
  return brand();
}
