import { useEffect } from "react";
import type { HameauState } from "../../../shared/protocol.ts";
import { authState } from "../auth.ts";
import { followLang, lang, langFromUrl, onLangChosen, storedLang } from "../i18n.ts";
import { createLangSync } from "../langSync.ts";
import { postAction } from "../lib.ts";

const sync = createLangSync({
  canSend: () => !!authState().session,
  send: (next) => postAction({ action: "set_lang", lang: next }),
  current: lang,
  stored: storedLang,
  urlForced: () => langFromUrl() !== null,
  follow: followLang,
});
// Every language button of the Bureau goes through setLang (web/src/i18n.ts).
onLangChosen(sync.chosen);

/** Keeps the Bureau's language and the local service's choice in step (web/src/langSync.ts). */
export function useLangSync(state: HameauState | null) {
  useEffect(() => {
    if (state) sync.state(state);
  }, [state]);
}
