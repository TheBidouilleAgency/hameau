// HTTP plumbing shared by the routes: JSON answers, bounded bodies, query parsing, and the errors
// the router turns into status codes. No state here, so every piece can be tested alone.

import type http from "node:http";
import { CodedError } from "./errors.ts";
import { isRecord } from "./files.ts";

/** An input the daemon refuses: answered 400 with its message (and code, if any). */
export class BadRequest extends CodedError {}

/** A body over its route's limit: answered 413 (see readBody). */
export class TooLarge extends CodedError {}

/** Raised when the gate itself fails (token file unreadable): answered 500, never a crash. */
export class AuthFailure extends Error {}

/** Every API answer: never cached, never sniffed. No CORS header anywhere, on purpose. */
export function json(res: http.ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers });
  res.end(JSON.stringify(body));
}

/** The default body limit of a JSON route. */
export const JSON_LIMIT = 256 * 1024;

export function readBody(req: http.IncomingMessage, limit = JSON_LIMIT): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let over = false;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        const mb = Math.round(limit / 1024 / 1024) || 1;
        // Stop keeping it, but read the rest away (up to 4x the limit) so the 413 reaches the client
        // instead of a reset connection; past that, cut.
        if (!over) {
          over = true;
          chunks.length = 0;
          reject(new TooLarge(`trop volumineux (max ${mb} Mo)`, "tooLarge", { mb }));
        }
        if (size > limit * 4 + 1024 * 1024) req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** A JSON object from text (empty text: `{}`); anything else is a BadRequest. */
export function parseJsonObject(text: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text || "{}");
  } catch {
    throw new BadRequest("invalid JSON");
  }
  if (!isRecord(parsed)) throw new BadRequest("invalid JSON");
  return parsed;
}

export async function readJson(req: http.IncomingMessage, limit?: number): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = (await readBody(req, limit)).toString("utf8");
  } catch (e) {
    // A body cut short (client gone) reads as invalid JSON, as it always has; too large stays 413.
    if (e instanceof TooLarge) throw e;
    throw new BadRequest("invalid JSON");
  }
  return parseJsonObject(text);
}

/**
 * State-changing routes that read JSON only take `application/json`: a cross-site "simple" request
 * (form, text/plain) can't have that type without a preflight, which is always refused.
 */
export const isJson = (req: http.IncomingMessage) => /^application\/json\s*(;|$)/i.test(String(req.headers["content-type"] ?? ""));

/** `?limit=` and `?lines=`: a whole number in [1, max], else the default. */
export function bounded(raw: string | null, def: number, max: number): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : def;
}

export function decodePath(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    throw new BadRequest("adresse mal encodée", "badPath");
  }
}

/** A required string parameter. */
export function str(v: unknown, name: string): string {
  if (typeof v !== "string" || !v) throw new BadRequest(`missing string parameter: ${name}`);
  return v;
}

/** One value of a header that may be repeated. */
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
