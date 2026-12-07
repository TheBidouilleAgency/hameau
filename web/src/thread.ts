// Turns transcript items into a messaging thread: only bubbles are shown, and the
// commands/events that led to each agent message are attached to it as its "activity".

import type { ChatItem, ToolCall } from "../../shared/protocol.ts";
import { t, type Key } from "./i18n.ts";

export type Step = { kind: "tool"; tool: ToolCall } | { kind: "event"; text: string };

export type Bubble =
  | { kind: "user"; id: string; ts: string; text: string; images?: number }
  | { kind: "assistant"; id: string; ts: string; text: string; steps: Step[] }
  | { kind: "notice"; id: string; ts: string; text: string; code?: "compacted" };

export interface Thread {
  bubbles: Bubble[];
  /** Work done after the last bubble: what the agent is doing right now. */
  tail: Step[];
}

/** What the right panel shows for a selected message. */
export interface Activity {
  id: string; // bubble id, or "tail"
  ts: string | null;
  live: boolean;
  steps: Step[];
}

export const TAIL_ID = "tail";

export function buildThread(items: ChatItem[]): Thread {
  const bubbles: Bubble[] = [];
  let steps: Step[] = [];
  for (const it of items) {
    switch (it.kind) {
      case "tools":
        steps.push(...it.tools.map((tool): Step => ({ kind: "tool", tool })));
        break;
      case "event":
        steps.push({ kind: "event", text: it.text });
        break;
      case "assistant":
        bubbles.push({ ...it, steps });
        steps = [];
        break;
      case "notice":
        bubbles.push(it);
        break;
      case "user":
        // Work between a user message and the next reply belongs to that reply.
        bubbles.push(it);
        break;
    }
  }
  return { bubbles, tail: steps };
}

export function activityOf(thread: Thread, id: string | null): Activity | null {
  if (!id) return null;
  if (id === TAIL_ID) return { id, ts: null, live: true, steps: thread.tail };
  const b = thread.bubbles.find((x) => x.id === id);
  return b?.kind === "assistant" ? { id, ts: b.ts, live: false, steps: b.steps } : null;
}

const TOOL_KEY: Record<string, Key> = {
  Bash: "tool.bash",
  Read: "tool.read",
  Edit: "tool.edit",
  Write: "tool.write",
  NotebookEdit: "tool.edit",
  Grep: "tool.search",
  Glob: "tool.search",
  Agent: "tool.agent",
  Task: "tool.agent",
  WebFetch: "tool.webfetch",
  WebSearch: "tool.websearch",
};

/** "5 commandes · 2 lectures" */
export function stepsSummary(steps: Step[]): string {
  const counts = new Map<Key, number>();
  for (const s of steps) {
    if (s.kind !== "tool") continue;
    const key = TOOL_KEY[s.tool.name] ?? (s.tool.name.startsWith("mcp__") ? "tool.mcp" : "tool.other");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([k, n]) => t(k, { n })).join(" · ");
}

export const toolCount = (steps: Step[]) => steps.filter((s) => s.kind === "tool").length;
