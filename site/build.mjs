// Builds hameau.io into dist/, in French (at the root) and English (under /en/), plus the blog.
// Run from anywhere: `node site/build.mjs` (after `npm ci` in site/). Nothing outside site/ is read.
//
//   src/assets/        copied to dist/ as is (styles, images, icons)
//   fonts/             the self-hosted fonts and their licences, copied to dist/fonts/ (only the files in FONTS)
//   src/fr/, src/en/   pages; @head / @top / @footer come from each language's partials.html;
//                      {{key}} are values from legal.json and site.json (empty → « à compléter »);
//                      {{?key}}…{{/key}} is kept only when that value is filled in, {{!key}}…{{/key}} only
//                      when it is empty (e.g. "code", the public repository; "plica", the team offer's site)
//   site.json          "maintenance": true replaces the home pages by « On revient bientôt » (src/fr/bientot.html,
//                      src/en/soon.html), drops the header's links to the home sections and appends
//                      src/maintenance.css to styles.css. false: the full site. SITE_MAINTENANCE=0|1 overrides it
//                      for one build. "plica": the address of Plica's site; empty, no link to it. "release": the
//                      version of the published release archive (0.6.0); empty, the home page offers git clone only.
//   ../docs/           the documentation of the open repository (DOCS_DIR=/path overrides it), built by
//                      docs.mjs into /docs/, /en/docs/ and /docs/spec/; without it, no documentation and no
//                      link to it ({{?docs}}…{{/docs}}).
//   src/blog/fr|en/    articles in markdown with a front matter (title, description, date, slug,
//                      translation, draft). Drafts are left out unless BLOG_DRAFTS=1.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Marked } from "marked";
import { readDocs, renderDocs, checkAbsoluteLinks } from "./docs.mjs";

const SITE = "https://hameau.io";
// Where the code will live once public: used by the install commands until legal.json "code" is filled in.
const REPO = "https://github.com/TheBidouilleAgency/hameau";
const root = path.dirname(new URL(import.meta.url).pathname);
const src = path.join(root, "src");
const dist = path.join(root, "dist");
const legal = JSON.parse(fs.readFileSync(path.join(root, "legal.json"), "utf8"));
const drafts = !!process.env.BLOG_DRAFTS;
const site = JSON.parse(fs.readFileSync(path.join(root, "site.json"), "utf8"));
if (typeof site.maintenance !== "boolean") throw new Error("site.json: « maintenance » must be true or false");
if (site.release !== undefined && (typeof site.release !== "string" || (site.release && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(site.release)))) throw new Error("site.json: « release » must be empty or a version such as 0.6.0");
for (const k of ["plica"]) if (site[k] !== undefined && typeof site[k] !== "string") throw new Error(`site.json: « ${k} » must be a string`);
for (const [file, v] of [["legal.json", legal.code], ["site.json", site.plica]]) if (v && !/^https:\/\/[^\s"'<>]+$/.test(v)) throw new Error(`${file}: ${v} must be an https:// address`);
// The values pages can use: legal details, the site's links, and the address to clone.
const values = { ...legal, plica: site.plica ?? "", release: site.release ?? "", clone: legal.code || REPO };
const docs = readDocs(process.env.DOCS_DIR ? path.resolve(process.env.DOCS_DIR) : path.join(root, "..", "docs"));
// {{?docs}}…{{/docs}}: the links to the documentation, kept only when there is one.
values.docs = docs ? "/docs/" : "";
const maintenance = process.env.SITE_MAINTENANCE ? process.env.SITE_MAINTENANCE === "1" : site.maintenance;
// The page that stands for the home page while the site is in maintenance (same URL, same alternates).
const SOON = { fr: "bientot", en: "soon" };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// @fontsource 5.3.0 latin subsets, SIL OFL 1.1 (licences next to the files).
// Declared in styles.css (@font-face), preloaded in partials.html.
const FONTS_SRC = path.join(root, "fonts");
const FONTS = [
  "fraunces-latin-500-normal.woff2",
  "fraunces-latin-500-italic.woff2",
  "fraunces-latin-600-normal.woff2",
  "inter-latin-wght-normal.woff2",
  "jetbrains-mono-latin-500-normal.woff2",
  "OFL-Fraunces.txt",
  "OFL-Inter.txt",
  "OFL-JetBrainsMono.txt",
];
const missing = new Set();
/** Indexable pages: `lastmod` only where a real date is known (the articles), never the build day. */
const sitemap = [];

const LANGS = {
  fr: { prefix: "", locale: "fr_FR", og: "/og.png" },
  en: { prefix: "/en", locale: "en_US", og: "/og-en.png" },
};
// The same page in each language (file name without .html).
const PAGES = [
  { fr: "index", en: "index" },
  { fr: "confidentialite", en: "privacy" },
  { fr: "mentions-legales", en: "legal-notice" },
];
const urlOf = (lang, name) => `${LANGS[lang].prefix}/${name === "index" ? "" : name}`;

function partials(lang) {
  const raw = fs.readFileSync(path.join(src, lang, "partials.html"), "utf8");
  return Object.fromEntries(raw.split(/<!-- @(\w+) -->\n/).slice(1).reduce((acc, v, i, a) => (i % 2 ? acc : [...acc, [v, a[i + 1].trim()]]), []));
}

/** Alternate-language links (head) and the FR | EN switch, for a page known in both languages. */
function alternates(urls, lang) {
  const tags = Object.entries(urls).map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${SITE}${u}">`);
  tags.push(`<link rel="alternate" hreflang="x-default" href="${SITE}${urls.en ?? urls.fr}">`);
  tags.push(`<link rel="canonical" href="${SITE}${urls[lang]}">`);
  return tags.join("\n");
}
function switcher(urls, lang) {
  return `<span class="lang">${Object.entries(urls)
    .map(([l, u]) => (l === lang ? `<b>${l.toUpperCase()}</b>` : `<a href="${u}" hreflang="${l}" lang="${l}">${l.toUpperCase()}</a>`))
    .join(" ")}</span>`;
}

function fill(html, lang, urls) {
  const p = partials(lang);
  html = html.replace(/^@(head|top|footer)$/gm, (_, k) => p[k]).replace('href="/styles.css"', `href="/styles.css?v=${cssVersion}"`);
  if (maintenance) html = quietHeader(html);
  // No published article yet in this language: no "Blog" link.
  if (!hasBlog[lang]) html = html.replace(/\s*<a href="(\/en)?\/blog\/">Blog<\/a>/g, "");
  html = html.replace("@alternates", alternates(urls, lang)).replace("@lang-switch", switcher(urls, lang));
  const filled = (k) => typeof values[k] === "string" && values[k].trim() !== "";
  // {{?key}}…{{/key}} is kept when the field is filled in, {{!key}}…{{/key}} when it is empty.
  // Until nothing is left, so that a block may sit inside another one ({{?release}}…{{?docs}}…{{/docs}}…{{/release}}).
  for (let before = ""; before !== html; ) {
    before = html;
    html = html.replace(/\{\{([?!])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, op, k, inner) => ((op === "?") === filled(k) ? inner : ""));
  }
  return html.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const v = values[k];
    if (typeof v === "string" && v.trim()) return k === "contact" ? `<a href="mailto:${esc(v)}">${esc(v)}</a>` : esc(v);
    missing.add(k);
    return `<mark class="todo">${lang === "fr" ? "à compléter" : "to fill in"} : ${k}</mark>`;
  });
}

/**
 * In maintenance, the header keeps the logo, the documentation, the blog and the language: its links to
 * the home sections (gone with the full home page) are removed.
 */
function quietHeader(html) {
  return html.replace(/<header class="top">[\s\S]*?<\/header>/, (header) => {
    const out = header.replace(/^[ \t]*<a (?:class="[^"]*" )?href="(?:\/en)?\/#[^"]*">[^<]*<\/a>\n/gm, "");
    if (/href="(?:\/en)?\/#/.test(out)) throw new Error("maintenance: a header link to the home sections is left");
    return out;
  });
}

function write(url, html) {
  // The Content-Security-Policy of .htaccess (style-src without 'unsafe-inline') ignores style attributes.
  const inline = /<[^>]*\sstyle="[^"]*"/.exec(html);
  if (inline) throw new Error(`${url}: style attribute blocked by the CSP, use a class in styles.css: ${inline[0].slice(0, 120)}`);
  const file = url.endsWith("/") ? path.join(dist, url, "index.html") : path.join(dist, `${url}.html`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

/** Structured data: the software, and the FAQ exactly as the page shows it. */
function jsonLd(html, lang) {
  const strip = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const faq = [...html.matchAll(/<details[^>]*><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map(([, q, a]) => ({
    "@type": "Question",
    name: strip(q),
    acceptedAnswer: { "@type": "Answer", text: strip(a) },
  }));
  const fr = lang === "fr";
  const app = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Hameau",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "macOS",
    url: `${SITE}${urlOf(lang, "index")}`,
    image: `${SITE}${LANGS[lang].og}`,
    inLanguage: lang,
    description: fr
      ? "Hameau est un projet libre : un petit démon local qui écoute les hooks de Claude Code et montre toutes les sessions de la machine, ce qu'elles font et celles qui attendent une réponse. Son protocole est ouvert aux autres outils."
      : "Hameau is an open-source project: a small local daemon that listens to Claude Code's hooks and shows every session on the machine, what each one is doing and which ones are waiting for an answer. Its protocol is open to other tools.",
    license: "https://www.apache.org/licenses/LICENSE-2.0",
    isAccessibleForFree: true,
    ...(legal.code ? { codeRepository: legal.code } : {}),
    publisher: { "@type": "Organization", name: "The Bidouille Agency", url: SITE },
  };
  return [app, ...(faq.length ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq }] : [])]
    .map((b) => `<script type="application/ld+json">${JSON.stringify(b).replace(/</g, "\\u003c")}</script>`)
    .join("\n");
}

// --- blog -----------------------------------------------------------------------------------------

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A slug ends up in file paths and URLs, a date in the sort and the page: refuse what would break them. */
function checkPost(p, file) {
  const fail = (msg) => {
    throw new Error(`blog/${p.lang}/${file}: ${msg}`);
  };
  for (const k of ["title", "description", "date"]) if (typeof p[k] !== "string" || !p[k].trim()) fail(`« ${k} » missing in the front matter`);
  for (const k of ["date", "updated"]) if (p[k] !== undefined && (!DAY.test(p[k]) || Number.isNaN(Date.parse(p[k])))) fail(`« ${k} » must be YYYY-MM-DD, not ${p[k]}`);
  for (const k of ["slug", "translation"]) if (p[k] !== undefined && !SLUG.test(p[k])) fail(`« ${k} » must be lowercase letters, digits and dashes, not ${p[k]}`);
}

// Articles are written by us, but a slip must not ship a script: raw HTML is shown as text, and
// only web, mail, absolute and anchor links are accepted (a javascript: link fails the build).
const markdown = new Marked({
  renderer: { html: ({ text }) => esc(text) },
  walkTokens(t) {
    if ((t.type === "link" || t.type === "image") && !/^(https?:|mailto:|\/|#)/i.test(t.href)) throw new Error(`link not allowed: ${t.href}`);
  },
});
function render(p) {
  try {
    return markdown.parse(p.body);
  } catch (e) {
    throw new Error(`blog/${p.lang}/${p.file}: ${e.message}`);
  }
}

function readPosts(lang) {
  const dir = path.join(src, "blog", lang);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const raw = fs.readFileSync(path.join(dir, f), "utf8");
      const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
      if (!m) throw new Error(`blog/${lang}/${f}: front matter missing`);
      const meta = Object.fromEntries(m[1].split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf(":")).trim(), ((v) => (v.startsWith('"') ? JSON.parse(v) : v))(l.slice(l.indexOf(":") + 1).trim())]));
      const post = { ...meta, lang, file: f, slug: meta.slug ?? f.replace(/\.md$/, ""), body: m[2], draft: meta.draft === "true" };
      checkPost(post, f);
      return post;
    })
    .filter((p) => drafts || !p.draft)
    .sort((a, b) => b.date.localeCompare(a.date));
}

const T = {
  fr: { blog: "Le blog", blogTitle: "Le blog de Hameau", blogDesc: "Guides et coulisses pour faire travailler plusieurs agents Claude Code sans s'y perdre.", read: "Lire", date: (d) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), cta: "Hameau montre toutes les sessions Claude Code de ta machine : ce que fait chacune, et celles qui attendent ta réponse. Un projet libre, sous licence Apache-2.0.", ctaBtn: "Découvrir Hameau", ctaSoon: "Hameau devient un projet libre : le code et sa documentation ouvrent bientôt.", ctaSoonBtn: "En savoir plus", back: "← Tous les articles" },
  en: { blog: "Blog", blogTitle: "The Hameau blog", blogDesc: "Guides and behind-the-scenes on running several Claude Code agents without losing track.", read: "Read", date: (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), cta: "Hameau shows every Claude Code session on your machine: what each one is doing, and which ones are waiting for you. An open-source project, under the Apache-2.0 licence.", ctaBtn: "Discover Hameau", ctaSoon: "Hameau is becoming an open-source project: the code and its documentation open soon.", ctaSoonBtn: "Learn more", back: "← All articles" },
};

function blog() {
  const find = (lang, slug) => posts[lang].find((p) => p.slug === slug);
  for (const lang of ["fr", "en"]) {
    const t = T[lang];
    const base = `${LANGS[lang].prefix}/blog/`;
    if (!posts[lang].length) continue;
    const other = lang === "fr" ? "en" : "fr";
    const indexUrls = { [lang]: base, ...(posts[other].length ? { [other]: `${LANGS[other].prefix}/blog/` } : {}) };
    const cards = posts[lang]
      .map((p) => `<article class="post-card"><p class="eyebrow">${esc(t.date(p.date))}</p><h2><a href="${base}${p.slug}">${esc(p.title)}</a></h2><p>${esc(p.description)}</p><a class="more" href="${base}${p.slug}">${t.read} →</a></article>`)
      .join("\n");
    write(base, fill(`<!DOCTYPE html>
<html lang="${lang}">
<head>
@head
<title>${esc(t.blogTitle)}</title>
<meta name="description" content="${esc(t.blogDesc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}${base}">
<meta property="og:site_name" content="Hameau">
<meta property="og:title" content="${esc(t.blogTitle)}">
<meta property="og:description" content="${esc(t.blogDesc)}">
<meta property="og:image" content="${SITE}${LANGS[lang].og}">
<meta property="og:locale" content="${LANGS[lang].locale}">
@alternates
</head>
<body>
@top
<main class="blog"><div class="wrap">
<p class="eyebrow">${t.blog}</p>
<h1>${esc(t.blogTitle)}</h1>
<p class="lead-blog">${esc(t.blogDesc)}</p>
<div class="posts">${cards}</div>
</div></main>
@footer
</body>
</html>`, lang, indexUrls));
    sitemap.push({ url: indexUrls[lang], lastmod: posts[lang].map((p) => p.updated ?? p.date).sort().at(-1) });
    for (const p of posts[lang]) {
      const url = `${base}${p.slug}`;
      const tr = p.translation ? find(other, p.translation) : null;
      const urls = { [lang]: url, ...(tr ? { [other]: `${LANGS[other].prefix}/blog/${tr.slug}` } : {}) };
      const ld = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: p.title,
        description: p.description,
        datePublished: p.date,
        dateModified: p.updated ?? p.date,
        inLanguage: lang,
        mainEntityOfPage: `${SITE}${url}`,
        image: `${SITE}${LANGS[lang].og}`,
        author: { "@type": "Person", name: p.author ?? "Enzo Viry" },
        publisher: { "@type": "Organization", name: "Hameau", logo: { "@type": "ImageObject", url: `${SITE}/apple-touch-icon.png` } },
      };
      write(url, fill(`<!DOCTYPE html>
<html lang="${lang}">
<head>
@head
<title>${esc(p.title)} · Hameau</title>
<meta name="description" content="${esc(p.description)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${SITE}${url}">
<meta property="og:site_name" content="Hameau">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:image" content="${SITE}${LANGS[lang].og}">
<meta property="og:locale" content="${LANGS[lang].locale}">
<meta name="twitter:card" content="summary_large_image">
@alternates
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body>
@top
<main class="post"><div class="wrap"><article>
<a class="back" href="${base}">${t.back}</a>
<p class="eyebrow">${esc(t.date(p.date))}</p>
<h1>${esc(p.title)}</h1>
<div class="prose">${render(p)}</div>
<aside class="post-cta"><p>${esc(maintenance ? t.ctaSoon : t.cta)}</p><a class="btn btn-or" href="${urlOf(lang, "index")}">${esc(maintenance ? t.ctaSoonBtn : t.ctaBtn)}</a></aside>
</article></div></main>
@footer
</body>
</html>`, lang, urls));
      sitemap.push({ url, lastmod: p.updated ?? p.date });
    }
  }
}

// --- build ----------------------------------------------------------------------------------------

// Read once: the home pages need to know whether a language has a blog, the blog needs the posts.
const posts = { fr: readPosts("fr"), en: readPosts("en") };
const hasBlog = { fr: posts.fr.length > 0, en: posts.en.length > 0 };
// The « On revient bientôt » page has its styles only in maintenance.
const stylesheet = Buffer.concat([
  fs.readFileSync(path.join(src, "assets", "styles.css")),
  ...(maintenance ? [fs.readFileSync(path.join(src, "maintenance.css"))] : []),
]);
// The stylesheet is cached for a day: its URL changes with its content, so new pages never get an old one.
const cssVersion = crypto.createHash("sha256").update(stylesheet).digest("hex").slice(0, 8);
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);
for (const f of fs.readdirSync(path.join(src, "assets"))) fs.copyFileSync(path.join(src, "assets", f), path.join(dist, f));
if (maintenance) fs.writeFileSync(path.join(dist, "styles.css"), stylesheet);
fs.mkdirSync(path.join(dist, "fonts"));
for (const f of FONTS) fs.copyFileSync(path.join(FONTS_SRC, f), path.join(dist, "fonts", f));
for (const page of PAGES) {
  const urls = Object.fromEntries(Object.entries(page).map(([l, n]) => [l, urlOf(l, n)]));
  for (const [lang, name] of Object.entries(page)) {
    const soon = maintenance && name === "index";
    let html = fill(fs.readFileSync(path.join(src, lang, `${soon ? SOON[lang] : name}.html`), "utf8"), lang, urls);
    // The software's structured data (and the FAQ) only with the full home page.
    if (name === "index" && !soon) html = html.replace("</head>", `${jsonLd(html, lang)}\n</head>`);
    write(urls[lang], html);
    if (name === "index") sitemap.push({ url: urls[lang] });
  }
}
blog();
const built = docs ? renderDocs(docs, { fill, write, sitemap, SITE, dist, repo: values.clone, prefix: (l) => LANGS[l].prefix, og: (l) => LANGS[l].og }) : null;

fs.writeFileSync(path.join(dist, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
fs.writeFileSync(
  path.join(dist, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map(({ url, lastmod }) => `  <url><loc>${SITE}${url}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`,
);
fs.writeFileSync(path.join(dist, ".htaccess"), `Options -MultiViews
DirectoryIndex index.html
RewriteEngine On
RewriteCond %{HTTPS} off
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
RewriteCond %{HTTP_HOST} ^www\\.hameau\\.io$ [NC]
RewriteRule ^ https://hameau.io%{REQUEST_URI} [L,R=301]
# /en → /en/, /blog → /blog/, /docs → /docs/
RewriteRule ^(en|blog|en/blog|docs|en/docs|docs/spec)$ /$1/ [L,R=301]
# Clean URLs: /confidentialite → confidentialite.html, /en/privacy → en/privacy.html, /blog/x → blog/x.html
RewriteCond %{REQUEST_FILENAME} !-d
RewriteCond %{DOCUMENT_ROOT}/$1.html -f
RewriteRule ^(.+?)/?$ $1.html [L]
<IfModule mod_deflate.c>
AddOutputFilterByType DEFLATE text/html text/css application/javascript image/svg+xml application/xml text/plain
</IfModule>
AddType font/woff2 .woff2
AddType application/schema+json .schema.json
<IfModule mod_expires.c>
ExpiresActive On
ExpiresByType text/html "access plus 10 minutes"
ExpiresByType text/css "access plus 1 day"
ExpiresByType image/png "access plus 7 days"
ExpiresByType image/jpeg "access plus 7 days"
ExpiresByType image/svg+xml "access plus 7 days"
# A font file never changes under the same name (a new version gets a new name).
ExpiresByType font/woff2 "access plus 1 year"
</IfModule>
<IfModule mod_headers.c>
Header set X-Content-Type-Options "nosniff"
Header set Referrer-Policy "strict-origin-when-cross-origin"
Header set Strict-Transport-Security "max-age=31536000"
Header set Content-Security-Policy "default-src 'self'; style-src 'self'; font-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src https://cloudflareinsights.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'none'"
</IfModule>
`);
if (built) checkAbsoluteLinks(built.absLinks, dist);
console.log(`dist/ prêt (${sitemap.length} pages indexables${drafts ? ", brouillons inclus" : ""}).`);
console.log(built ? `Documentation : ${built.pages} pages, ${built.files} fichiers, liens vérifiés.` : "Documentation absente : aucun dossier docs/.");
if (missing.size) console.log(`À compléter dans legal.json ou site.json : ${[...missing].join(", ")}`);
if (maintenance) console.log("Maintenance : page d'accueil « Hameau devient libre » (site.json).");
