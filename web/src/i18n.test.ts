import { test } from "node:test";
import assert from "node:assert/strict";
import { detectLang, followLang, format, frenchTypography, lang, langFromUrl, onLangChosen, pickLang, setLang, storedLang, t } from "./i18n.ts";

test("French typography: no-break spaces where French puts them, nothing else", () => {
  assert.equal(frenchTypography("Échec : {error}"), "Échec : {error}");
  assert.equal(frenchTypography("« {name} » : {scope}."), "« {name} » : {scope}.");
  assert.equal(frenchTypography("Prêt ? Oui ! Bon ; voilà"), "Prêt ? Oui ! Bon ; voilà");
  assert.equal(frenchTypography("Contexte : 40 %"), "Contexte : 40 %");
  assert.equal(frenchTypography("aujourd'hui l'atelier"), "aujourd’hui l’atelier");
  // Addresses and code-like text have no space before the sign: untouched.
  assert.equal(frenchTypography("https://server.example (?pack=cosy)"), "https://server.example (?pack=cosy)");
});

test("typography applies to the sentence, never to what goes into it", () => {
  assert.equal(lang(), "fr"); // no window under node: French
  assert.equal(format("Échec : {error}", { error: "connect ENOENT /tmp/a b : c" }), "Échec : connect ENOENT /tmp/a b : c");
  assert.equal(t("setup.failed", { error: "x ?" }), "Échec : x ?");
});

// --- which language (HAM-25) ----------------------------------------------------------------------

test("language order: ?lang, the local service's choice, localStorage, the cookie, then the browser", () => {
  const all = { url: "en", service: "fr", stored: "en", cookie: "fr", browser: "fr-FR" };
  assert.equal(pickLang(all), "en");
  assert.equal(pickLang({ ...all, url: null }), "fr", "the service's choice wins over this browser's storage");
  assert.equal(pickLang({ ...all, url: null, service: null }), "en");
  assert.equal(pickLang({ ...all, url: null, service: null, stored: null }), "fr");
  assert.equal(pickLang({ url: null, service: null, stored: null, cookie: null, browser: "fr-CA" }), "fr");
  assert.equal(pickLang({ browser: "en-US" }), "en");
  assert.equal(pickLang({ browser: "de-DE" }), "en");
  assert.equal(pickLang({}), "en");
  // Anything but fr / en is skipped, wherever it comes from.
  assert.equal(pickLang({ url: "de", service: "FR", stored: "", cookie: "en", browser: "fr" }), "en");
  assert.equal(pickLang({ url: "x", service: "en", stored: "fr" }), "en");
});

/** A page as detectLang sees it: address, the attribute the local service may have written, storage, cookie, browser. */
function page(p: { search?: string; service?: string | null; stored?: string | null; cookie?: string; browser?: string }, fn: (written: { storage: Record<string, string>; cookies: string[]; urls: string[] }) => void) {
  const g = globalThis as Record<string, unknown>;
  const names = ["window", "location", "document", "localStorage", "navigator", "history"];
  const saved = names.map((n) => Object.getOwnPropertyDescriptor(g, n));
  const storage: Record<string, string> = p.stored == null ? {} : { "hameau:lang": p.stored };
  const cookies: string[] = [];
  const urls: string[] = [];
  const html = { lang: "fr", getAttribute: (name: string) => (name === "data-hameau-lang" ? (p.service ?? null) : null) };
  const fake: Record<string, unknown> = {
    window: {},
    location: { search: p.search ?? "", hash: "", protocol: "http:" },
    document: {
      documentElement: html,
      get cookie() {
        return p.cookie ?? "";
      },
      set cookie(v: string) {
        cookies.push(v);
      },
    },
    localStorage: { getItem: (k: string) => storage[k] ?? null, setItem: (k: string, v: string) => void (storage[k] = v) },
    navigator: { language: p.browser ?? "en-US" },
    history: { state: null, replaceState: (_s: unknown, _t: string, url: string) => void urls.push(url) },
  };
  for (const n of names) Object.defineProperty(g, n, { value: fake[n], configurable: true, writable: true });
  try {
    fn({ storage, cookies, urls });
  } finally {
    names.forEach((n, i) => {
      if (saved[i]) Object.defineProperty(g, n, saved[i]!);
      else delete g[n];
    });
  }
}

test("detectLang reads the page in that order; the online viewer's page (no service attribute) is as before", () => {
  const everything = { search: "?demo&lang=en", service: "fr", stored: "en", cookie: "a=1; hameau_lang=fr; b=2", browser: "fr-FR" };
  page(everything, () => {
    assert.equal(detectLang(), "en");
    assert.equal(langFromUrl(), "en");
    assert.equal(storedLang(), "en");
  });
  page({ ...everything, search: "?demo" }, () => assert.equal(detectLang(), "fr", "the service's choice, before this browser's own"));
  page({ ...everything, search: "", service: "en", stored: "fr", cookie: "hameau_lang=fr" }, () => assert.equal(detectLang(), "en"));
  // An English system, nothing stored (the desktop app's own window): the service's choice decides.
  page({ service: "fr", browser: "en-US" }, () => assert.equal(detectLang(), "fr"));
  // No service attribute (the online viewer, or nobody chose yet): localStorage, cookie, browser, as before.
  page({ stored: "en", cookie: "hameau_lang=fr", browser: "fr-FR" }, () => assert.equal(detectLang(), "en"));
  page({ cookie: "hameau_lang=en", browser: "fr-FR" }, () => assert.equal(detectLang(), "en"));
  page({ browser: "fr-FR" }, () => assert.equal(detectLang(), "fr"));
  page({ browser: "en-GB" }, () => {
    assert.equal(detectLang(), "en");
    assert.equal(langFromUrl(), null);
    assert.equal(storedLang(), null);
  });
  // Invalid values are skipped, not trusted.
  page({ search: "?lang=de", service: "it", stored: "es", cookie: "hameau_lang=pt", browser: "fr" }, () => {
    assert.equal(detectLang(), "fr");
    assert.equal(langFromUrl(), null);
    assert.equal(storedLang(), null);
  });
});

test("choosing a language writes localStorage and the cookie and is announced; following the service is not announced", () => {
  const chosen: string[] = [];
  const stop = onLangChosen((l) => chosen.push(l));
  try {
    page({ search: "?lang=fr&demo" }, ({ storage, cookies, urls }) => {
      setLang("en");
      assert.equal(lang(), "en");
      assert.equal(storage["hameau:lang"], "en");
      assert.match(cookies.at(-1)!, /^hameau_lang=en; path=\/; max-age=31536000; SameSite=Lax$/);
      assert.deepEqual(urls, ["?lang=en&demo"], "?lang= in the address follows the choice");
      assert.deepEqual(chosen, ["en"]);

      // Another window chose: shown and remembered here, but nothing to send back.
      followLang("fr");
      assert.equal(lang(), "fr");
      assert.equal(storage["hameau:lang"], "fr");
      assert.match(cookies.at(-1)!, /^hameau_lang=fr;/);
      assert.deepEqual(chosen, ["en"]);
    });
  } finally {
    stop();
    assert.equal(lang(), "fr"); // as the other tests of this file expect
  }
  page({}, () => setLang("fr"));
  assert.deepEqual(chosen, ["en"], "no listener left: the online viewer registers none");
});
