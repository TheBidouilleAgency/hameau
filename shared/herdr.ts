// Subset of herdr's socket API types (protocol 22), used only by the herdr source.
// Full schema: `herdr api schema --json`.

import type { AgentStatus } from "./protocol.ts";

export interface Workspace {
  workspace_id: string;
  number: number;
  label?: string | null;
  focused: boolean;
  pane_count: number;
  tab_count: number;
  active_tab_id?: string;
  agent_status?: AgentStatus;
}

export interface Tab {
  tab_id: string;
  workspace_id: string;
  number: number;
  label?: string | null;
  focused: boolean;
  pane_count: number;
  agent_status?: AgentStatus;
}

export interface Pane {
  pane_id: string;
  terminal_id: string;
  workspace_id: string;
  tab_id: string;
  focused: boolean;
  cwd?: string;
  foreground_cwd?: string;
  agent?: string | null;
  agent_status?: AgentStatus;
  name?: string | null;
  terminal_title?: string | null;
  terminal_title_stripped?: string | null;
  tokens?: { title?: string } | null;
  /** For Claude: kind "id" + value = session id (transcript file name). */
  agent_session?: { source?: string; agent?: string; kind?: string; value?: string } | null;
  revision?: number;
}

export interface Snapshot {
  version: string;
  protocol: number;
  focused_workspace_id?: string;
  focused_tab_id?: string;
  focused_pane_id?: string;
  workspaces: Workspace[];
  tabs: Tab[];
  panes: Pane[];
}
