import { test } from "node:test";
import assert from "node:assert/strict";
import { BANNER_KEY, bannerHiddenAfter, bannerShown, explainIfHostDown, readHidden, setHostDown, writeHidden } from "./host.ts";
import { readOnlyReason } from "./contacts.ts";
import type { Agent } from "../../shared/protocol.ts";

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

test("Masquer hides the herdr banner, remembered, until herdr is seen running; a later drop shows it once more", () => {
  const store = memoryStore();
  const down = { connected: false };
  const up = { connected: true };
  let hidden = readHidden(store);
  assert.equal(bannerShown(down, hidden), true);

  writeHidden(store, true); // « Masquer »
  hidden = readHidden(store);
  assert.equal(store.m.get(BANNER_KEY), "1");
  assert.equal(bannerShown(down, hidden), false);
  hidden = bannerHiddenAfter(hidden, false); // still down, page reloaded: stays hidden
  assert.equal(bannerShown(down, hidden), false);

  hidden = bannerHiddenAfter(hidden, true); // herdr runs again: forgotten
  writeHidden(store, hidden);
  assert.equal(store.m.has(BANNER_KEY), false);
  assert.equal(bannerShown(up, hidden), false); // running: no banner anyway
  assert.equal(bannerShown(down, bannerHiddenAfter(hidden, false)), true); // drops again: back
  assert.equal(bannerShown(null, false), false); // no state yet: nothing
});

const readOnlyAgent = { readOnlyCode: "host", readOnly: "Session en lecture seule : lancée hors d'un hôte que Hameau pilote." } as unknown as Agent;

test("with herdr down, each action that needs it says why and how to start it", () => {
  setHostDown(true);
  // Writing to a session: the read-only note names herdr and the command.
  assert.match(readOnlyReason(readOnlyAgent), /herdr.*ne tourne pas.*herdr server/);
  // Hiring and reading a terminal: the raw error (connect ENOENT …) becomes the explanation.
  for (const raw of ["connect ENOENT /x/herdr.sock", "agent inconnu : herdr:1"]) {
    const said = explainIfHostDown(raw);
    assert.doesNotMatch(said, /ENOENT|inconnu/);
    assert.match(said, /herdr.*ne tourne pas.*«\u00a0herdr server\u00a0»/);
  }
});

test("with herdr running, the usual reasons stay as they are", () => {
  setHostDown(false);
  assert.equal(readOnlyReason(readOnlyAgent), "Session en lecture seule : lancée hors d’un hôte que Hameau pilote.");
  assert.equal(explainIfHostDown("dossier introuvable : ~/x"), "dossier introuvable : ~/x");
});
