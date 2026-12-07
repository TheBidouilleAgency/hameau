// The interface language chosen on this machine, shared by every window: browser tabs and the
// desktop app each have their own localStorage, so the service remembers the choice for all of them.
// Stored in ~/.config/hameau/config.json ("lang"), next to the sign's name; absent until someone
// chooses. Local only: it is in /api/state and in the page the service serves, never in what a
// village receives (server/publish.ts).

import { readConfig, updateConfig } from "./config.ts";
import { isLang, type Lang } from "../shared/protocol.ts";

/** The chosen language, or undefined when nobody chose yet (or the file holds something else). */
export function storedLang(): Lang | undefined {
  const l = readConfig().lang;
  return isLang(l) ? l : undefined;
}

/**
 * Saves the choice; keeps the rest of the config file. Anything but "fr" or "en" throws. A config
 * file that cannot be read is left as it is (ConfigUnreadable, server/config.ts): the pages send
 * their own choice by themselves when the service has none, and that must never cost a hand-edited
 * file its boards.
 */
export function setStoredLang(lang: unknown): Lang {
  if (!isLang(lang)) throw new Error(`langue inconnue : ${String(lang).slice(0, 20)} (fr ou en)`);
  updateConfig((cfg) => {
    cfg.lang = lang;
  });
  return lang;
}
