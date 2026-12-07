// The Bureau's side of the shared language (HAM-25). Browser tabs and the desktop app each have their
// own localStorage, so the local service remembers the choice (HameauState.lang) and every window
// follows it:
//
// - a language chosen here is sent to the service (the `set_lang` action);
// - the service has no choice yet and this browser has one (localStorage): sent once, so the other
//   windows follow (the choices made before the service remembered anything);
// - the service's choice changes (another window chose): this page switches, unless `?lang=` is in
//   the address.
//
// Only the Bureau imports this (web/src/App.tsx). The online village viewer shares i18n.ts but has no
// local service: it never comes here, and never calls the action.

import type { Lang } from "../../shared/protocol.ts";

export interface LangSyncDeps {
  /** The page may call the service (it has a session). */
  canSend: () => boolean;
  /** Tells the service the language chosen here. */
  send: (lang: Lang) => Promise<unknown>;
  /** The language the page shows now. */
  current: () => Lang;
  /** The language chosen in this browser (localStorage), if any. */
  stored: () => Lang | null;
  /** `?lang=` is in the address: the page keeps it whatever the service says. */
  urlForced: () => boolean;
  /** Shows (and remembers in this browser) the language another window chose. */
  follow: (lang: Lang) => void;
}

export interface LangSync {
  /** The user chose a language in this page. */
  chosen: (lang: Lang) => void;
  /** A state arrived from the service (`lang` absent: nobody chose yet). */
  state: (state: { lang?: Lang }) => void;
}

export function createLangSync(d: LangSyncDeps): LangSync {
  /** Chosen here, not sent yet (no session at that moment, or another send was under way). */
  let want: Lang | null = null;
  let sending = false;
  /** This browser's own choice was offered to a service that had none: once per page. */
  let offered = false;

  function flush() {
    if (want === null || sending || !d.canSend()) return;
    const lang = want;
    want = null;
    sending = true;
    // A failure is not retried: the next state from the service says what it holds.
    void d
      .send(lang)
      .catch(() => {})
      .finally(() => {
        sending = false;
        flush();
      });
  }

  return {
    chosen(lang) {
      want = lang;
      flush();
    },
    state(state) {
      // A choice made here is on its way: a state sent before the service stored it must not undo it.
      if (want !== null || sending) return flush();
      if (!state.lang) {
        if (offered) return;
        offered = true;
        want = d.stored();
        return flush();
      }
      if (!d.urlForced() && state.lang !== d.current()) d.follow(state.lang);
    },
  };
}
