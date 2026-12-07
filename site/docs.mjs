// The documentation of hameau.io, read from the open repository's docs/ (DOCS_DIR) and built by build.mjs.
//
//   docs/fr/*.md, docs/en/*.md   pages; the same file name in both languages is the same page translated
//                                (or `translation:` in the front matter). index.md or README.md is the index.
//   docs/spec/*.md               the protocol's specs, published as they are under /docs/spec/; any other file
//                                there (JSON Schemas…) is copied as is.
//   docs/nav.json                optional: {"fr": [{"section": "…", "pages": ["index", …]}], "en": […],
//                                "spec": ["declarations", …]}. Without it: `section` and `order` in the front
//                                matter, else alphabetical order.
//
// The markdown is written for GitHub: a title in the first `# …` (or `title:`), relative links between pages
// (`cli.md#hameau-mission`, `../spec/declarations.md`) and to files of the repository (`../../server/cli.ts`).
// Links are rewritten to the site's URLs (or to the public repository) and checked, anchors included: a broken
// link fails the build. Raw HTML is shown as text and code is highlighted at build time (classes only, no
// script, no style attribute: the CSP stays strict).
import fs from "node:fs";
import path from "node:path";
import { Marked, Renderer } from "marked";
import hljs from "highlight.js";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LANGS = ["fr", "en"];
const T = {
  fr: { docs: "Documentation", home: "Accueil de la documentation", toc: "Sur cette page", prev: "Précédent", next: "Suivant", edit: "Modifier cette page", spec: "Protocole (spécifications)", other: "Pages", indexDesc: "La documentation de Hameau : l'installer, comprendre ses concepts, déclarer un flux agentique, la commande hameau, l'API locale et le protocole." },
  en: { docs: "Documentation", home: "Documentation home", toc: "On this page", prev: "Previous", next: "Next", edit: "Edit this page", spec: "Protocol (specifications)", other: "Pages", indexDesc: "Hameau's documentation: install it, understand its concepts, declare an agentic flow, the hameau command, the local API and the protocol." },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]);
/** The page templates of build.mjs read {{…}} and lines like @head: documentation text must never trigger them. */
const inert = (html) => html.replace(/[{}@]/g, (c) => ({ "{": "&#123;", "}": "&#125;", "@": "&#64;" })[c]);
/** GitHub's heading anchors: lowercase, punctuation dropped, spaces to dashes. */
const slugify = (text) => text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

function frontMatter(raw, where) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  for (const line of m[1].split("\n").filter((l) => l.trim())) {
    const i = line.indexOf(":");
    if (i < 1) throw new Error(`${where}: front matter line without « key: value »: ${line}`);
    const v = line.slice(i + 1).trim();
    meta[line.slice(0, i).trim()] = v.startsWith('"') ? JSON.parse(v) : v;
  }
  return { meta, body: m[2] };
}

/** The docs found in `dir`, or null when there is none (the site is then built without documentation). */
export function readDocs(dir) {
  if (!fs.existsSync(dir)) return null;
  const fail = (msg) => {
    throw new Error(`docs: ${msg}`);
  };
  const navFile = path.join(dir, "nav.json");
  let nav = null;
  if (fs.existsSync(navFile)) {
    try {
      nav = JSON.parse(fs.readFileSync(navFile, "utf8"));
    } catch (e) {
      fail(`nav.json cannot be read as JSON (${e.message})`);
    }
  }
  const pages = { fr: [], en: [], spec: [] };
  const assets = [];
  for (const kind of [...LANGS, "spec"]) {
    const d = path.join(dir, kind);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const src = path.join(d, f.name);
      if (f.isDirectory() || f.name.startsWith(".")) {
        if (f.isDirectory() && kind === "spec") for (const g of fs.readdirSync(src, { recursive: true })) if (fs.statSync(path.join(src, g)).isFile()) assets.push({ src: path.join(src, g), url: `/docs/spec/${f.name}/${g.split(path.sep).join("/")}` });
        continue;
      }
      if (!f.name.endsWith(".md")) {
        // Specs: copied as is (schemas). Pages: only what a page links to is copied (images), see below.
        if (kind === "spec") assets.push({ src, url: `/docs/spec/${f.name}` });
        continue;
      }
      const name = f.name.replace(/\.md$/, "");
      const slug = /^(index|readme)$/i.test(name) ? "index" : name;
      if (!SLUG.test(slug)) fail(`${kind}/${f.name}: a file name must be lowercase letters, digits and dashes`);
      const { meta, body } = frontMatter(fs.readFileSync(src, "utf8"), `${kind}/${f.name}`);
      if (meta.translation !== undefined && !SLUG.test(meta.translation)) fail(`${kind}/${f.name}: « translation » must be a file name without .md`);
      const lang = kind === "spec" ? (meta.lang === "fr" ? "fr" : "en") : kind;
      const base = kind === "spec" ? "/docs/spec/" : `${kind === "en" ? "/en" : ""}/docs/`;
      pages[kind].push({ kind, lang, src, file: `${kind}/${f.name}`, slug, meta, body, url: slug === "index" ? base : `${base}${slug}` });
    }
  }
  if (!pages.fr.length && !pages.en.length && !pages.spec.length) return null;
  return { dir, nav, pages, assets };
}

/** Sections of a sidebar: from nav.json, else `section` / `order` in the front matter, else alphabetical. */
function sections(docs, kind) {
  const list = docs.pages[kind];
  const bySlug = new Map(list.map((p) => [p.slug, p]));
  // In nav.json a page is named by its file name: README (or index) is the index page.
  const norm = (slug) => (typeof slug === "string" && /^(index|readme)$/i.test(slug) ? "index" : slug);
  const raw = docs.nav?.[kind];
  const entry = Array.isArray(raw) ? (kind === "spec" ? raw.map(norm) : raw.map((s) => (s && Array.isArray(s.pages) ? { ...s, pages: s.pages.map(norm) } : s))) : raw;
  if (kind === "spec") {
    const order = Array.isArray(entry) ? entry : [];
    for (const s of order) if (!bySlug.has(s)) throw new Error(`docs: nav.json « spec » names ${s}, which has no spec/${s === "index" ? "README" : s}.md`);
    const rest = list.filter((p) => !order.includes(p.slug) && p.slug !== "index").sort((a, b) => a.title.localeCompare(b.title));
    return [{ section: null, pages: [...order.map((s) => bySlug.get(s)), ...rest] }];
  }
  if (Array.isArray(entry)) {
    const named = new Set();
    const out = entry.map((s, i) => {
      if (!s || typeof s.section !== "string" || !Array.isArray(s.pages)) throw new Error(`docs: nav.json « ${kind} »[${i}] must be {"section": "…", "pages": […]}`);
      return {
        section: s.section,
        pages: s.pages.filter((slug) => slug !== "index" || bySlug.has(slug)).map((slug) => {
          if (!bySlug.has(slug)) throw new Error(`docs: nav.json « ${kind} » names ${slug}, which has no ${kind}/${slug}.md`);
          named.add(slug);
          return bySlug.get(slug);
        }),
      };
    });
    const rest = list.filter((p) => !named.has(p.slug));
    if (rest.length) out.push({ section: T[kind].other, pages: rest.sort((a, b) => a.title.localeCompare(b.title)) });
    return out;
  }
  const order = (p) => (p.slug === "index" ? -Infinity : Number.isFinite(Number(p.meta.order)) ? Number(p.meta.order) : Infinity);
  const groups = new Map();
  for (const p of [...list].sort((a, b) => order(a) - order(b) || a.title.localeCompare(b.title))) {
    const s = p.meta.section ?? T[kind].docs;
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s).push(p);
  }
  return [...groups].map(([section, pages]) => ({ section, pages }));
}

/**
 * Builds the documentation. `site` gives what build.mjs owns: fill(html, lang, urls), write(url, html),
 * sitemap, the language prefixes, the repository's address (`repo`) and the dist folder.
 */
export function renderDocs(docs, site) {
  const errors = [];
  const all = [...docs.pages.fr, ...docs.pages.en, ...docs.pages.spec];
  const bySrc = new Map(all.map((p) => [p.src, p]));
  const repoRoot = path.dirname(docs.dir);
  const copies = new Map(); // dist url → source file, for images and files the pages link to
  const absLinks = []; // [page, href]: checked once every page is written

  // 1. Tokens, title, description and anchors of every page, before any link is checked.
  const lexer = new Marked();
  for (const p of all) {
    p.tokens = lexer.lexer(p.body);
    const h1 = p.tokens.findIndex((t) => t.type === "heading" && t.depth === 1);
    const plain = (tokens) => unesc(lexer.parseInline(tokens.map((t) => t.raw).join("")).replace(/<[^>]+>/g, ""));
    if (h1 !== -1) {
      p.title ??= p.meta.title ?? plain(p.tokens[h1].tokens);
      p.tokens.splice(h1, 1);
    }
    p.title ??= p.meta.title;
    if (!p.title) errors.push(`${p.file}: no title (a first « # Title » line, or « title: » in the front matter)`);
    const para = p.tokens.find((t) => t.type === "paragraph");
    p.description = p.meta.description ?? (para ? plain(para.tokens).replace(/\s+/g, " ").slice(0, 200).replace(/\s\S*$/, "…") : p.title);
    p.anchors = new Set();
    p.toc = [];
    const seen = new Map();
    lexer.walkTokens(p.tokens, (t) => {
      if (t.type !== "heading") return;
      const text = plain(t.tokens);
      let id = slugify(text);
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      if (n) id = `${id}-${n}`;
      t.id = id;
      p.anchors.add(id);
      if (t.depth === 2) p.toc.push({ id, text });
    });
  }
  for (const kind of [...LANGS, "spec"]) {
    const slugs = new Set();
    for (const p of docs.pages[kind]) {
      if (slugs.has(p.slug)) errors.push(`${p.file}: two pages would be ${p.url} (index.md and README.md?)`);
      slugs.add(p.slug);
    }
  }

  // 2. Links: rewritten to the site (or to the repository) and checked.
  // The public repository, or where it will be while it is private.
  const repoLink = (rel, isDir) => `${site.repo}/${isDir ? "tree" : "blob"}/main/${rel}`;
  function resolve(p, href) {
    if (/^(https?:|mailto:)/i.test(href)) return href;
    const [target, hash] = href.split("#", 2);
    const checkAnchor = (page) => {
      if (hash !== undefined && !page.anchors.has(decodeURIComponent(hash))) errors.push(`${p.file}: ${href}: no heading « #${hash} » in ${page.file}`);
    };
    if (!target) {
      checkAnchor(p);
      return href;
    }
    if (target.startsWith("/")) {
      absLinks.push([p, target]);
      return href;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      errors.push(`${p.file}: link not allowed: ${href}`);
      return "#";
    }
    const file = path.resolve(path.dirname(p.src), decodeURIComponent(target));
    const suffix = hash !== undefined ? `#${hash}` : "";
    const page = bySrc.get(file) ?? bySrc.get(path.join(file, "index.md")) ?? bySrc.get(path.join(file, "README.md"));
    if (page) {
      checkAnchor(page);
      return page.url + suffix;
    }
    if (!fs.existsSync(file)) {
      errors.push(`${p.file}: ${href}: no such file (${path.relative(repoRoot, file)})`);
      return "#";
    }
    const asset = docs.assets.find((a) => a.src === file);
    if (asset) return asset.url + suffix;
    const rel = path.relative(repoRoot, file).split(path.sep).join("/");
    if (rel.startsWith("..")) {
      errors.push(`${p.file}: ${href}: outside the repository`);
      return "#";
    }
    if (file.startsWith(docs.dir + path.sep) && fs.statSync(file).isFile()) {
      // An image or a file next to the pages: published next to them.
      const url = `/docs/files/${path.relative(docs.dir, file).split(path.sep).join("/")}`;
      copies.set(url, file);
      return url + suffix;
    }
    return repoLink(rel, fs.statSync(file).isDirectory()) + suffix;
  }
  for (const p of all) lexer.walkTokens(p.tokens, (t) => {
    if (t.type === "link" || t.type === "image") t.href = resolve(p, t.href);
  });

  // 3. HTML: anchors on headings, highlighted code, raw HTML as text.
  const md = new Marked({
    renderer: {
      html: ({ text }) => esc(text),
      heading({ tokens, depth, id }) {
        const inner = this.parser.parseInline(tokens);
        return `<h${depth} id="${id}"><a class="ancre" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>\n`;
      },
      code({ text, lang }) {
        const language = (lang || "").trim().split(/\s/)[0].toLowerCase();
        const known = language && hljs.getLanguage(language);
        const body = known ? hljs.highlight(text, { language, ignoreIllegals: true }).value : esc(text);
        return `<pre><code class="hljs${known ? ` language-${esc(language)}` : ""}">${body}</code></pre>\n`;
      },
      table(token) {
        return `<div class="table">${Renderer.prototype.table.call(this, token)}</div>\n`;
      },
    },
  });
  for (const p of all) p.html = inert(md.parser(p.tokens));

  if (errors.length) throw new Error(`docs: ${errors.length} problem(s):\n  ${errors.join("\n  ")}`);

  // 4. Pages.
  const translationOf = (p) => {
    if (p.kind === "spec") return null;
    const other = docs.pages[p.kind === "fr" ? "en" : "fr"];
    return other.find((o) => (p.meta.translation ? o.slug === p.meta.translation : o.meta.translation ? o.meta.translation === p.slug : o.slug === p.slug)) ?? null;
  };
  const navs = {};
  for (const lang of LANGS) {
    navs[lang] = sections(docs, lang);
    if (docs.pages.spec.length) navs[lang].push({ section: T[lang].spec, pages: sections(docs, "spec")[0].pages, spec: true });
  }
  const sidebar = (lang, current) =>
    `<nav class="docs-nav" aria-label="${T[lang].docs}">
<p class="docs-nav-titre"><a href="${site.prefix(lang)}/docs/"${current?.url === `${site.prefix(lang)}/docs/` ? ' aria-current="page"' : ""}>${T[lang].docs}</a></p>
${navs[lang]
  .map(
    (s) => `${s.section ? `<p class="docs-sec">${inert(esc(s.section))}</p>` : ""}<ul>${s.pages
      .filter((x) => !(x.slug === "index" && x.kind !== "spec"))
      .map((x) => `<li><a href="${x.url}"${x === current ? ' aria-current="page"' : ""}>${inert(esc(x.title))}</a></li>`)
      .join("")}</ul>`,
  )
  .join("\n")}
</nav>`;
  const flat = (lang) => navs[lang].flatMap((s) => s.pages);

  function page(p, lang, urls, body, { section, prev, next, edit } = {}) {
    const t = T[lang];
    const toc = p?.toc?.length >= 3 ? `<nav class="docs-toc" aria-label="${t.toc}"><p>${t.toc}</p><ul>${p.toc.map((h) => `<li><a href="#${h.id}">${inert(esc(h.text))}</a></li>`).join("")}</ul></nav>` : "";
    const title = p ? p.title : t.docs;
    const description = p ? p.description : t.indexDesc;
    const url = urls[lang];
    return site.fill(
      `<!DOCTYPE html>
<html lang="${lang}">
<head>
@head
<title>${inert(esc(title))} · Hameau</title>
<meta name="description" content="${inert(esc(description))}">
<meta property="og:type" content="article">
<meta property="og:url" content="${site.SITE}${url}">
<meta property="og:site_name" content="Hameau">
<meta property="og:title" content="${inert(esc(title))}">
<meta property="og:description" content="${inert(esc(description))}">
<meta property="og:image" content="${site.SITE}${site.og(lang)}">
@alternates
</head>
<body>
@top
<main class="docs"><div class="wrap docs-grille">
<article class="docs-page">
${section ? `<p class="eyebrow">${inert(esc(section))}</p>` : `<p class="eyebrow">${t.docs}</p>`}
<h1>${inert(esc(title))}</h1>
${toc}
<div class="prose">${body}</div>
${prev || next ? `<nav class="docs-suite">${prev ? `<a class="prec" href="${prev.url}"><small>${t.prev}</small>${inert(esc(prev.title))}</a>` : "<span></span>"}${next ? `<a class="suiv" href="${next.url}"><small>${t.next}</small>${inert(esc(next.title))}</a>` : ""}</nav>` : ""}
${edit ? `{{?code}}<p class="docs-edit"><a href="{{code}}/edit/main/docs/${edit}">${t.edit}</a></p>{{/code}}` : ""}
</article>
${sidebar(lang, p ?? { url })}
</div></main>
@footer
</body>
</html>`,
      lang,
      urls,
    );
  }

  for (const lang of LANGS) {
    const order = flat(lang);
    const indexPage = docs.pages[lang].find((p) => p.slug === "index");
    const otherIndex = docs.pages[lang === "fr" ? "en" : "fr"].length;
    const indexUrls = { [lang]: `${site.prefix(lang)}/docs/`, ...(otherIndex ? { [lang === "fr" ? "en" : "fr"]: `${site.prefix(lang === "fr" ? "en" : "fr")}/docs/` } : {}) };
    if (!docs.pages[lang].length && !docs.pages.spec.length) continue;
    // The index: index.md if there is one (it lists the pages itself), else the sidebar's sections with each
    // page's description.
    const listing = navs[lang]
      .map((s) => `${s.section ? `<h2 id="${slugify(s.section)}">${inert(esc(s.section))}</h2>` : ""}<ul class="docs-liste">${s.pages.filter((x) => x.slug !== "index" || x.kind === "spec").map((x) => `<li><a href="${x.url}">${inert(esc(x.title))}</a><span>${inert(esc(x.description))}</span></li>`).join("")}</ul>`)
      .join("\n");
    site.write(indexUrls[lang], page(indexPage ?? null, lang, indexUrls, indexPage ? indexPage.html : listing, { next: order.find((x) => x.slug !== "index"), edit: indexPage ? indexPage.file.replace(/index\.md$/, path.basename(indexPage.src)) : null }));
    site.sitemap.push({ url: indexUrls[lang] });
    for (const p of docs.pages[lang]) {
      if (p.slug === "index") continue;
      const tr = translationOf(p);
      const urls = { [lang]: p.url, ...(tr ? { [tr.lang]: tr.url } : {}) };
      const i = order.indexOf(p);
      const section = navs[lang].find((s) => s.pages.includes(p))?.section;
      site.write(p.url, page(p, lang, urls, p.html, { section, prev: i > 0 ? order[i - 1] : null, next: i >= 0 ? order[i + 1] : null, edit: p.file }));
      site.sitemap.push({ url: p.url });
    }
  }
  // The specs: one language (English unless `lang: fr`), the sidebar of that language.
  const specs = docs.pages.spec;
  if (specs.length) {
    const lang = specs[0].lang;
    const order = flat(lang);
    const specIndex = specs.find((p) => p.slug === "index");
    if (!specIndex) {
      const list = `<ul class="docs-liste">${sections(docs, "spec")[0].pages.map((x) => `<li><a href="${x.url}">${inert(esc(x.title))}</a><span>${inert(esc(x.description))}</span></li>`).join("")}</ul>`;
      site.write("/docs/spec/", page({ title: T[lang].spec, description: T[lang].spec, toc: [] }, lang, { [lang]: "/docs/spec/" }, list));
    }
    for (const p of specs) {
      const i = order.indexOf(p);
      site.write(p.url, page(p, p.lang, { [p.lang]: p.url }, p.html, { section: T[p.lang].spec, prev: i > 0 ? order[i - 1] : null, next: i >= 0 ? order[i + 1] : null, edit: p.file }));
      site.sitemap.push({ url: p.url });
    }
  }

  // 5. Files: the specs' other files, and what the pages link to.
  for (const a of docs.assets) copies.set(a.url, a.src);
  for (const [url, src] of copies) {
    const out = path.join(site.dist, url);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(src, out);
  }
  return { pages: all.length, files: copies.size, absLinks };
}

/** Links written as /… in the docs, checked once the whole site is in dist/. */
export function checkAbsoluteLinks(absLinks, dist) {
  const bad = absLinks.filter(([, href]) => {
    const p = decodeURIComponent(href.split("?")[0]);
    return ![path.join(dist, p), path.join(dist, `${p}.html`), path.join(dist, p, "index.html")].some((f) => fs.existsSync(f) && (fs.statSync(f).isFile() || fs.existsSync(path.join(f, "index.html"))));
  });
  if (bad.length) throw new Error(`docs: ${bad.length} link(s) to a page that is not on the site:\n  ${bad.map(([p, h]) => `${p.file}: ${h}`).join("\n  ")}`);
}
