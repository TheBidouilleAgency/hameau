// The git branch of a working folder, read from the files (no `git` process): walk up to the
// `.git` entry, read HEAD. A worktree has a `.git` file ("gitdir: <path>") instead of a folder.
// Cached by HEAD's modification time, so a refresh costs a few stat calls. A detached HEAD or no
// repository means no branch. The branch name stays in this module: callers only get the ticket key.

import fs from "node:fs";
import path from "node:path";
import { ticketKeysOf } from "../shared/ticket.ts";

const cache = new Map<string, { mtimeMs: number; branch: string | null }>();

/** The directory holding HEAD for a folder inside a repository, or null. */
function gitDirOf(cwd: string): string | null {
  let dir = path.resolve(cwd);
  for (let i = 0; i < 64; i++) {
    const dotgit = path.join(dir, ".git");
    let st: fs.Stats | null = null;
    try {
      st = fs.statSync(dotgit);
    } catch {
      /* not here */
    }
    if (st?.isDirectory()) return dotgit;
    if (st?.isFile()) {
      try {
        const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotgit, "utf8"));
        if (m) return path.resolve(dir, m[1]!);
      } catch {
        /* unreadable */
      }
      return null;
    }
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

/** Current branch name of the repository around `cwd`; null when detached or not in a repository. */
export function branchOf(cwd: string | null | undefined): string | null {
  if (!cwd) return null;
  const gitDir = gitDirOf(cwd);
  if (!gitDir) return null;
  const head = path.join(gitDir, "HEAD");
  try {
    const { mtimeMs } = fs.statSync(head);
    const hit = cache.get(head);
    if (hit && hit.mtimeMs === mtimeMs) return hit.branch;
    const m = /^ref:\s*refs\/heads\/(.+?)\s*$/.exec(fs.readFileSync(head, "utf8"));
    const branch = m ? m[1]! : null;
    cache.set(head, { mtimeMs, branch });
    return branch;
  } catch {
    return null;
  }
}

/** Every ticket key the branch a folder is on may stand for (first = the plain first match). */
export function ticketsOf(cwd: string | null | undefined): string[] {
  return ticketKeysOf(branchOf(cwd));
}
