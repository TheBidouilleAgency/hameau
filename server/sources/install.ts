// Installation of Hameau's hooks in ~/.claude/settings.json, and of the `hameau` command.
// Other tools' hooks and every other setting are kept as they are.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJsonCached, readTextCached, writeFileAtomic } from "../files.ts";
import { paths } from "../paths.ts";

export const HOOK_EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionRequest",
  "Notification",
  "PreCompact",
  "SubagentStop",
  "Stop",
  "StopFailure",
  "SessionEnd",
] as const;

const MARK = "hameau-hook.sh";

export const SETTINGS_FILE = process.env.CLAUDE_SETTINGS || path.join(os.homedir(), ".claude", "settings.json");

interface HookEntry {
  matcher?: string;
  /** `command` is absent from prompt and agent hooks. */
  hooks?: { type: string; command?: string; timeout?: number; async?: boolean }[];
}
type Settings = { hooks?: Record<string, HookEntry[]> } & Record<string, unknown>;

function readSettings(file: string): Settings {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Settings;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`${file} illisible : ${(e as Error).message}`);
  }
}

/** Asked at every refresh: settings.json is read again only when it changed (server/files.ts). */
export function hooksInstalled(file = SETTINGS_FILE): boolean {
  return readTextCached(file)?.includes(MARK) ?? false;
}

const isOurs = (h: unknown) => typeof (h as { command?: unknown } | null)?.command === "string" && (h as { command: string }).command.includes(MARK);

/** Removes Hameau's entries, keeping everything else (other tools' hooks included, even malformed). */
function strip(settings: Settings): Settings {
  const hooks = settings.hooks ?? {};
  for (const [event, entries] of Object.entries(hooks)) {
    if (!Array.isArray(entries)) continue; // not ours to fix
    const kept = entries
      .map((e) => (e && Array.isArray(e.hooks) ? { ...e, hooks: e.hooks.filter((h) => !isOurs(h)) } : e))
      .filter((e) => !e || !Array.isArray(e.hooks) || e.hooks.length);
    if (kept.length) hooks[event] = kept;
    else delete hooks[event];
  }
  return { ...settings, hooks };
}

/** The `hameau` command (declarations), next to the hook, and linked from ~/.local/bin if free. */
export const COMMAND = path.join(paths.bin(), "hameau");

function installCommand(source: string) {
  if (!fs.existsSync(source)) return;
  // Atomic: a hook firing mid-copy never runs half a script.
  writeFileAtomic(COMMAND, fs.readFileSync(source), { mode: 0o755, force: true });
  const link = path.join(os.homedir(), ".local", "bin", "hameau");
  // someone else's `hameau` already there: leave it, the command stays in ~/.config/hameau/bin
  if (fs.existsSync(link) || fs.lstatSync(link, { throwIfNoEntry: false })) return;
  try {
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(COMMAND, link);
  } catch {
    /* ~/.local/bin not writable */
  }
}

/** Where the hook script is copied: stable even when the app or the checkout moves. */
export const HOOK_SCRIPT = path.join(paths.hooks(), MARK);

/**
 * Copies the hook script to HOOK_SCRIPT and adds (or refreshes) Hameau's hooks pointing at it;
 * returns the backup file path.
 */
export function installHooks(source: string, file = SETTINGS_FILE): string {
  writeFileAtomic(HOOK_SCRIPT, fs.readFileSync(source), { mode: 0o755, force: true });
  installCommand(path.join(path.dirname(source), "hameau"));
  const script = HOOK_SCRIPT;
  const original = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "{}\n";
  const settings = strip(readSettings(file));
  settings.hooks ??= {};
  const command = `'${script.replace(/'/g, "'\\''")}'`;
  for (const event of HOOK_EVENTS) {
    const entries = (settings.hooks[event] ??= []);
    if (!Array.isArray(entries)) throw new Error(`${file} : hooks.${event} n'est pas une liste, corrige-le avant d'installer`);
    entries.push({ hooks: [{ type: "command", command, timeout: 5, async: true }] });
  }
  const backup = `${file}.hameau-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // The settings may hold secrets (env): the backup is readable by this user only.
  writeFileAtomic(backup, original, { mode: 0o600, force: true });
  writeAtomic(file, settings);
  return backup;
}

export function uninstallHooks(file = SETTINGS_FILE): boolean {
  if (!hooksInstalled(file)) return false;
  writeAtomic(file, strip(readSettings(file)));
  return true;
}

/** Keeps the file's permissions, and a symlinked settings file stays a symlink. */
function writeAtomic(file: string, data: unknown) {
  writeFileAtomic(file, JSON.stringify(data, null, 2) + "\n");
}

/** What a hook script or `hameau` command that talks to the daemon over its Unix socket contains. */
export const SOCKET_MARK = "--unix-socket";

/**
 * The daemon-managed copies of the hook script and of the `hameau` command are always rewritten from
 * this version's files when they differ (an older version, or a copy edited by someone): what runs on
 * every Claude Code event is exactly what ships. Only copies that exist are touched (installing is
 * the user's choice); ~/.claude/settings.json is never touched. Returns the files rewritten.
 */
export function refreshInstalledCopies(sourceDir: string, targets = { hook: HOOK_SCRIPT, command: COMMAND }): string[] {
  const done: string[] = [];
  for (const [target, name] of [
    [targets.hook, MARK],
    [targets.command, "hameau"],
  ] as const) {
    const source = path.join(sourceDir, name);
    let current: string;
    try {
      current = fs.readFileSync(target, "utf8");
    } catch {
      continue; // not installed: nothing to update
    }
    if (!fs.existsSync(source)) continue;
    const wanted = fs.readFileSync(source, "utf8");
    const mode = fs.statSync(target).mode & 0o777;
    if (current === wanted && mode === 0o755) continue;
    writeFileAtomic(target, wanted, { mode: 0o755, force: true });
    done.push(target);
  }
  return done;
}

/**
 * Hook scripts that ~/.claude/settings.json runs and that don't use the socket (an older version,
 * or a copy somewhere else than HOOK_SCRIPT): the settings say to reinstall the hooks. Read from the
 * user's own files, so no other account can turn the warning on or off.
 */
export function outdatedHookScripts(file = SETTINGS_FILE): string[] {
  // At every refresh too: parsed once per version of the file.
  const settings = readJsonCached(file);
  const hooks = (settings as Settings | null)?.hooks;
  if (!hooks || typeof hooks !== "object") return [];
  const scripts = new Set<string>();
  for (const entries of Object.values(hooks)) {
    if (!Array.isArray(entries)) continue;
    for (const e of entries) {
      for (const h of Array.isArray(e?.hooks) ? e.hooks : []) {
        if (!isOurs(h)) continue;
        // Our command is the quoted script path ('/a/b/hameau-hook.sh', quotes escaped as '\'').
        const cmd = (h as { command: string }).command.trim();
        scripts.add(cmd.startsWith("'") && cmd.endsWith("'") ? cmd.slice(1, -1).replace(/'\\''/g, "'") : cmd);
      }
    }
  }
  return [...scripts].filter((f) => {
    try {
      const text = readTextCached(f);
      return text !== null && !text.includes(SOCKET_MARK);
    } catch {
      return false; // a path we can't read is not ours to judge
    }
  });
}
