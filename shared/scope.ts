// Publication scope: which folders' agents may leave the machine towards a given destination.
// Pure and dependency-free, so other products (Plica) can reuse it as is.
//
// Rules:
// - a scope lists folders to include and folders to exclude; a folder covers its subfolders;
// - an agent is in scope when its working folder is under an included folder and under no
//   excluded one (the deepest rule wins, so you can exclude ~/dev/acme/secret inside ~/dev/acme);
// - no include, or no known working folder: not in scope. Nothing leaves by default.
// Paths may start with "~/" (the home folder); comparison is on whole path segments, so
// ~/dev/acme does not cover ~/dev/acme-perso.

export interface Scope {
  include: string[];
  exclude: string[];
}

export const EMPTY_SCOPE: Scope = { include: [], exclude: [] };
/** The whole home folder. */
export const HOME_SCOPE: Scope = { include: ["~"], exclude: [] };

/** "~/dev/x/" -> "/Users/me/dev/x"; keeps other absolute paths; trims trailing slashes. */
export function expandPath(p: string, home: string): string {
  let out = p.trim();
  if (out === "~") out = home;
  else if (out.startsWith("~/")) out = home.replace(/\/+$/, "") + out.slice(1);
  out = out.replace(/\/+/g, "/");
  return out.length > 1 ? out.replace(/\/+$/, "") : out;
}

/** "/Users/me/dev/x" -> "~/dev/x", for display and storage. */
export function tildePath(p: string, home: string): string {
  const h = home.replace(/\/+$/, "");
  const e = expandPath(p, home);
  if (e === h) return "~";
  return e.startsWith(h + "/") ? "~" + e.slice(h.length) : e;
}

/** Depth of `folder` if `path` is that folder or below it, else -1. */
function covers(folder: string, path: string): number {
  if (folder === "/") return 0;
  if (path === folder || path.startsWith(folder + "/")) return folder.split("/").length;
  return -1;
}

export function inScope(cwd: string | null | undefined, scope: Scope, home: string): boolean {
  if (!cwd || !scope.include.length) return false;
  const path = expandPath(cwd, home);
  if (!path.startsWith("/")) return false;
  const best = (folders: string[]) => Math.max(-1, ...folders.map((f) => covers(expandPath(f, home), path)));
  const inc = best(scope.include);
  if (inc < 0) return false;
  return best(scope.exclude) < inc;
}

/** Cleans user input: trimmed, "~"-relative where possible, absolute only, no duplicates. */
export function normalizeScope(scope: Partial<Scope> | null | undefined, home: string): Scope {
  const clean = (xs: unknown) =>
    [...new Set((Array.isArray(xs) ? xs : []).filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => tildePath(x, home)))]
      .filter((x) => x === "~" || x.startsWith("~/") || x.startsWith("/"))
      .slice(0, 50);
  return { include: clean(scope?.include), exclude: clean(scope?.exclude) };
}

/** One line for the UI: "~/dev/acme, ~/dev/kpis (sauf ~/dev/acme/rh)". */
export function describeScope(scope: Scope): string {
  if (!scope.include.length) return "aucun dossier : rien n'est publié";
  const inc = scope.include.includes("~") ? "tout ton dossier personnel" : scope.include.join(", ");
  return scope.exclude.length ? `${inc} (sauf ${scope.exclude.join(", ")})` : inc;
}

/**
 * Folders worth suggesting from agents' working folders: each one's project root, guessed as
 * the folder right under the deepest common "container" (~/dev, ~/code, ~/src…).
 * Simple heuristic: keep the first two segments under home (~/dev/acme), or one for home itself.
 */
export function suggestFolders(cwds: (string | null | undefined)[], home: string): string[] {
  const out = new Set<string>();
  for (const c of cwds) {
    if (!c) continue;
    const t = tildePath(c, home);
    if (!t.startsWith("~/")) continue;
    const parts = t.split("/").slice(1, 3);
    out.add("~/" + parts.join("/"));
  }
  return [...out].sort();
}
