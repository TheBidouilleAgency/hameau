import { test } from "node:test";
import assert from "node:assert/strict";
import type { Lang } from "../../shared/protocol.ts";
import { createLangSync } from "./langSync.ts";

/** A Bureau page with a fake service: what was sent, what the page shows, and control over each send. */
function bureau(init: { current: Lang; stored?: Lang | null; url?: boolean; session?: boolean }) {
  const page = { current: init.current, stored: init.stored ?? null, url: init.url ?? false, session: init.session ?? true };
  const sent: Lang[] = [];
  const followed: Lang[] = [];
  const settle: { ok: () => void; fail: () => void }[] = [];
  const sync = createLangSync({
    canSend: () => page.session,
    send: (lang) => {
      sent.push(lang);
      return new Promise((resolve, reject) => settle.push({ ok: () => resolve(null), fail: () => reject(new Error("refused")) }));
    },
    current: () => page.current,
    stored: () => page.stored,
    urlForced: () => page.url,
    follow: (lang) => {
      followed.push(lang);
      page.current = lang;
      page.stored = lang;
    },
  });
  /** The user picks a language in the page: shown and stored at once (i18n.ts), then announced. */
  const choose = (lang: Lang) => {
    page.current = lang;
    page.stored = lang;
    sync.chosen(lang);
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { page, sent, followed, settle, sync, choose, tick };
}

test("a language chosen here is sent to the service, once", async () => {
  const b = bureau({ current: "fr" });
  b.sync.state({ lang: "fr" });
  b.choose("en");
  assert.deepEqual(b.sent, ["en"]);
  b.settle[0]!.ok();
  await b.tick();
  b.sync.state({ lang: "en" });
  b.sync.state({ lang: "en" });
  assert.deepEqual(b.sent, ["en"]);
  assert.deepEqual(b.followed, []);
});

test("migration: the service has no choice and this browser has one: sent once, never again", async () => {
  const b = bureau({ current: "en", stored: "en" });
  b.sync.state({});
  b.sync.state({}); // React's double effect, or a second state before the answer
  assert.deepEqual(b.sent, ["en"]);
  b.settle[0]!.ok();
  await b.tick();
  b.sync.state({});
  b.sync.state({ lang: "en" });
  assert.deepEqual(b.sent, ["en"]);
  assert.deepEqual(b.followed, []);
});

test("migration: nothing chosen in this browser (the language comes from the system): nothing is sent", () => {
  const b = bureau({ current: "en", stored: null });
  b.sync.state({});
  b.sync.state({});
  assert.deepEqual(b.sent, []);
  assert.deepEqual(b.followed, []);
});

test("migration: a refused send (an older service) is not retried", async () => {
  const b = bureau({ current: "fr", stored: "fr" });
  b.sync.state({});
  b.settle[0]!.fail();
  await b.tick();
  b.sync.state({});
  b.sync.state({});
  assert.deepEqual(b.sent, ["fr"]);
});

test("the service already has a choice: this browser's older one is not sent, the page follows", () => {
  const b = bureau({ current: "fr", stored: "fr" });
  b.sync.state({ lang: "en" });
  assert.deepEqual(b.sent, []);
  assert.deepEqual(b.followed, ["en"]);
  assert.equal(b.page.current, "en");
});

test("another window chose: an open page switches; with ?lang= in the address it stays", () => {
  const open = bureau({ current: "fr" });
  open.sync.state({ lang: "fr" });
  open.sync.state({ lang: "en" });
  open.sync.state({ lang: "en" });
  assert.deepEqual(open.followed, ["en"]);
  open.sync.state({ lang: "fr" });
  assert.deepEqual(open.followed, ["en", "fr"]);
  assert.deepEqual(open.sent, [], "following never sends anything back");

  const forced = bureau({ current: "fr", url: true });
  forced.sync.state({ lang: "en" });
  assert.deepEqual(forced.followed, []);
  assert.equal(forced.page.current, "fr");
});

test("a state sent before the service stored our choice does not undo it", async () => {
  const b = bureau({ current: "fr" });
  b.sync.state({ lang: "fr" });
  b.choose("en");
  b.sync.state({ lang: "fr" }); // already on its way when the choice was made
  assert.deepEqual(b.followed, []);
  assert.equal(b.page.current, "en");
  b.settle[0]!.ok();
  await b.tick();
  b.sync.state({ lang: "en" });
  assert.deepEqual(b.followed, []);
  // Later, another window chooses French: followed again.
  b.sync.state({ lang: "fr" });
  assert.deepEqual(b.followed, ["fr"]);
});

test("two quick choices: the last one is what the service ends with", async () => {
  const b = bureau({ current: "fr" });
  b.choose("en");
  b.choose("fr");
  b.choose("en");
  assert.deepEqual(b.sent, ["en"], "one request at a time");
  b.settle[0]!.ok();
  await b.tick();
  assert.deepEqual(b.sent, ["en", "en"]);
  b.settle[1]!.ok();
  await b.tick();
  assert.deepEqual(b.sent, ["en", "en"]);
});

test("chosen without a session (locked page): sent when the service answers again, instead of being undone", async () => {
  const b = bureau({ current: "fr", session: false });
  b.choose("en");
  assert.deepEqual(b.sent, []);
  b.page.session = true;
  b.sync.state({ lang: "fr" });
  assert.deepEqual(b.sent, ["en"]);
  assert.deepEqual(b.followed, []);
  assert.equal(b.page.current, "en");
});
