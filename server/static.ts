// The interface's own files (dist/, built by Vite): open to anyone on the loopback, since nothing
// personal is in them, but served under a strict CSP and never framed.

import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodePath, json } from "./http.ts";
import { storedLang } from "./lang.ts";
import { isLang, type Lang } from "../shared/protocol.ts";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * The interface's CSP: nothing but its own files. The built index.html has no inline script. The 3D
 * viewer decodes its models with WebAssembly (meshopt: 'wasm-unsafe-eval') and three.js may load
 * embedded textures from blob: URLs (img, fetch, workers); the weather comes from open-meteo. Same
 * sources as the village's VIEWER_CSP for the same code.
 */
export const INTERFACE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data: https://api.open-meteo.com",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** The interface's own files: strict CSP, never framed by another page, no referrer sent anywhere. */
const STATIC_HEADERS = {
  "x-frame-options": "DENY",
  "content-security-policy": INTERFACE_CSP,
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

/** The attribute of `<html>` that carries the language chosen on this machine (web/src/i18n.ts reads it). */
export const LANG_ATTRIBUTE = "data-hameau-lang";

/**
 * The Bureau's page with the language chosen on this machine written on its `<html>` tag
 * (`lang` and `data-hameau-lang`), so the page starts in that language at its first paint, in every
 * window, whatever its own storage holds. An attribute, not a script: the CSP allows no inline
 * script. No choice yet (or no `<html>` tag): the page as built.
 */
export function injectLang(html: string, lang: Lang | undefined): string {
  if (!isLang(lang)) return html;
  return html.replace(/<html\b([^>]*)>/i, (_tag, attrs: string) => {
    const rest = attrs.replace(/\s+(?:lang|data-hameau-lang)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    return `<html lang="${lang}" ${LANG_ATTRIBUTE}="${lang}"${rest}>`;
  });
}

/**
 * `opts` is for the tests (another dist folder, a given choice); the daemon passes none and the page
 * gets the stored choice (server/lang.ts), read again each time the page is served.
 */
export function serveStatic(res: http.ServerResponse, pathname: string, opts: { dist?: string; lang?: () => Lang | undefined } = {}) {
  const dist = opts.dist ?? DIST;
  const rel = pathname === "/" ? "index.html" : decodePath(pathname.slice(1));
  const file = path.join(dist, path.normalize(rel));
  if (!file.startsWith(dist + path.sep)) return json(res, 404, { error: "not found" });
  fs.readFile(file, (err, data) => {
    if (err) {
      if (!fs.existsSync(dist)) {
        res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
        return res.end("dist/ introuvable : lance `npm run build`, ou `npm run dev` (http://127.0.0.1:5173).");
      }
      return json(res, 404, { error: "not found" });
    }
    const immutable = rel.startsWith("assets/");
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      ...STATIC_HEADERS,
    });
    // Only the Bureau's own page: any other page is served as built.
    const bureau = file === path.join(dist, "index.html");
    res.end(bureau ? injectLang(data.toString("utf8"), (opts.lang ?? storedLang)()) : data);
  });
}
