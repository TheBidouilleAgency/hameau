// herdr, the terminal host: whether it runs, the banner that says so, and the in-place explanations of
// what needs it (hire, write to a session, read its terminal). The banner can be hidden ("Masquer"):
// someone who doesn't use herdr shouldn't see it for ever. Hidden stays hidden until herdr has been
// seen running again; if it drops after that, the banner comes back once.

import { t } from "./i18n.ts";

export const HERDR_COMMAND = "herdr server";
export const BANNER_KEY = "hameau:herdr-banner-hidden";

let down = false;
/** Set by App from the service's state (connected === false), read by the panels while they render. */
export function setHostDown(value: boolean) {
  down = value;
}
export const isHostDown = () => down;

/** The hidden flag after a state: seeing herdr connected forgets "Masquer". */
export function bannerHiddenAfter(hidden: boolean, connected: boolean): boolean {
  return connected ? false : hidden;
}

/** The banner shows when there is a state, herdr is not connected, and it was not hidden. */
export function bannerShown(state: { connected: boolean } | null | undefined, hidden: boolean): boolean {
  return !!state && !state.connected && !hidden;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readHidden(store: Store): boolean {
  try {
    return store.getItem(BANNER_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeHidden(store: Store, hidden: boolean) {
  try {
    if (hidden) store.setItem(BANNER_KEY, "1");
    else store.removeItem(BANNER_KEY);
  } catch {
    /* storage unavailable: the banner just comes back next time */
  }
}

/** One sentence for the place where an action needs herdr: why not, and how to start it. */
export const hostDownExplain = () => t("host.needed", { cmd: HERDR_COMMAND });

/** An error from an action that needs herdr: with herdr down, say that instead of the raw reason. */
export const explainIfHostDown = (raw: string) => (down ? hostDownExplain() : raw);
