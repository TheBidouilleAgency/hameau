// herdr as a terminal host: its agent panes become Hameau agents, and its socket API types into
// them, reads them, and starts new Claude Code sessions.

import { call, subscribe } from "../herdr.ts";
import type { Pane, Snapshot, Tab, Workspace } from "../../shared/herdr.ts";
import type { AgentStatus, ReadFormat, ReadResponse } from "../../shared/protocol.ts";
import type { HireOptions, Host, RawAgent } from "./types.ts";

const EVENT_TYPES = [
  "workspace.created", "workspace.updated", "workspace.metadata_updated",
  "workspace.renamed", "workspace.moved", "workspace.reordered",
  "workspace.closed", "workspace.focused",
  "worktree.created", "worktree.opened", "worktree.removed",
  "tab.created", "tab.closed", "tab.focused", "tab.renamed", "tab.moved",
  "pane.created", "pane.closed", "pane.updated", "pane.focused",
  "pane.moved", "pane.exited", "pane.agent_detected", "layout.updated",
];

/** Workspace where hired agents get their tabs. */
const HIRE_SPACE = process.env.HAMEAU_HIRE_SPACE || "Hameau";
const PREFIX = "herdr:";

interface PaneLayout {
  layout?: { panes?: { pane_id: string; rect: { width: number; height: number } }[] };
}

const paneOf = (id: string): string => {
  if (!id.startsWith(PREFIX)) throw new Error(`agent inconnu de herdr : ${id}`);
  return id.slice(PREFIX.length);
};

function sessionIdOf(p: Pane): string | null {
  const s = p.agent_session;
  return s?.kind === "id" && s.value ? s.value : null;
}

const STATUSES: readonly AgentStatus[] = ["idle", "working", "blocked", "done", "unknown"];

/** herdr's status as one Hameau knows: a value a newer herdr adds becomes "unknown" (it is published). */
export function statusOf(v: unknown): AgentStatus {
  return STATUSES.includes(v as AgentStatus) ? (v as AgentStatus) : "unknown";
}

function titleOf(p: Pane): string {
  return p.tokens?.title || p.terminal_title_stripped || p.agent || p.pane_id;
}

function toRaw(p: Pane, ws: Map<string, Workspace>, tabs: Map<string, Tab>): RawAgent {
  const w = ws.get(p.workspace_id);
  const t = tabs.get(p.tab_id);
  return {
    id: PREFIX + p.pane_id,
    source: "herdr",
    sessionId: sessionIdOf(p),
    label: p.name ?? null,
    title: titleOf(p),
    subtitle: p.terminal_title_stripped || titleOf(p),
    status: statusOf(p.agent_status),
    cwd: p.foreground_cwd || p.cwd || null,
    group: { key: p.workspace_id, label: w?.label || p.workspace_id, order: w?.number ?? 0 },
    place: `${w?.label || p.workspace_id} › ${t?.label || `tab ${t?.number ?? "?"}`}`,
    caps: { prompt: true, keys: true, terminal: true, focus: true },
    activeAt: null,
  };
}

export function herdrHost(): Host {
  let version: string | null = null;
  let lastSnapshot: Snapshot | null = null;

  return {
    kind: "herdr",
    version: () => version,

    async list() {
      const [r, named] = await Promise.all([
        call<{ snapshot: Snapshot }>("session.snapshot"),
        // The snapshot leaves out agent names (`herdr agent rename`); agent.list has them.
        call<{ agents?: Pane[] }>("agent.list").catch(() => ({ agents: [] as Pane[] })),
      ]);
      const names = new Map((named.agents ?? []).filter((a) => a.name).map((a) => [a.pane_id, a.name]));
      const snap = r.snapshot;
      version = snap.version;
      lastSnapshot = snap;
      const ws = new Map(snap.workspaces.map((w) => [w.workspace_id, w]));
      const tabs = new Map(snap.tabs.map((t) => [t.tab_id, t]));
      return snap.panes
        .filter((p) => p.agent)
        .map((p) => toRaw(p.name || !names.has(p.pane_id) ? p : { ...p, name: names.get(p.pane_id) }, ws, tabs));
    },

    prompt: (id, text) => call("agent.prompt", { target: paneOf(id), text }),
    keys: (id, keys) => call("pane.send_keys", { pane_id: paneOf(id), keys }),
    focus: (id) => call("pane.focus", { pane_id: paneOf(id) }),

    async read(id: string, format: ReadFormat, lines: number): Promise<ReadResponse> {
      const pane_id = paneOf(id);
      const ansi = format === "ansi";
      const [r, layout] = await Promise.all([
        call<{ read?: { text?: string } }>("pane.read", { pane_id, source: "recent", lines, format: ansi ? "ansi" : "text", strip_ansi: !ansi }),
        // Real terminal size, so the browser renders with the same column count.
        call<PaneLayout>("pane.layout", { pane_id }).catch(() => null),
      ]);
      const rect = layout?.layout?.panes?.find((p) => p.pane_id === pane_id)?.rect;
      return { text: r.read?.text ?? "", cols: rect?.width ?? null, rows: rect?.height ?? null };
    },

    async screen(id) {
      const r = await call<{ read?: { text?: string } }>("pane.read", { pane_id: paneOf(id), source: "visible", strip_ansi: true });
      return r.read?.text ?? "";
    },

    async hire(opts: HireOptions) {
      // One "Hameau" space for every hired agent, one tab each.
      const snap = lastSnapshot ?? (await call<{ snapshot: Snapshot }>("session.snapshot")).snapshot;
      const label = opts.name || "claude";
      let space = snap.workspaces.find((w) => w.label === HIRE_SPACE)?.workspace_id;
      let pane: Pane | undefined;
      if (!space) {
        // A new space comes with its first terminal: the first hire uses it.
        const created = await call<{ workspace?: Workspace; tab?: Tab; root_pane?: Pane }>("workspace.create", {
          label: HIRE_SPACE,
          cwd: opts.cwd,
          env: opts.env,
          focus: false,
        });
        space = created.workspace?.workspace_id;
        if (!space) throw new Error("herdr n'a pas créé l'espace Hameau");
        pane = created.root_pane;
        if (pane && created.tab) await call("tab.rename", { tab_id: created.tab.tab_id, label }).catch(() => {});
      }
      if (!pane) {
        const tab = await call<{ tab?: Tab; root_pane?: Pane }>("tab.create", { workspace_id: space, cwd: opts.cwd, env: opts.env, label, focus: false });
        pane = tab.root_pane;
        if (!pane && tab.tab) {
          const panes = await call<{ panes?: Pane[] }>("pane.list", { workspace_id: space });
          pane = panes.panes?.find((p) => p.tab_id === tab.tab!.tab_id);
        }
      }
      if (!pane) throw new Error("herdr n'a pas créé l'onglet");
      // The shell must be at its prompt; agent.start waits until Claude Code is ready for input.
      await call("agent.start", { name: label, kind: "claude", pane_id: pane.pane_id, timeout_ms: 60_000 }, 70_000);
      if (opts.prompt) await call("agent.prompt", { target: pane.pane_id, text: opts.prompt });
      return PREFIX + pane.pane_id;
    },

    watch(onChange) {
      subscribe(EVENT_TYPES, () => onChange());
    },
  };
}
