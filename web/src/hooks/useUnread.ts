import { useEffect, useState } from "react";
import type { Contact } from "../contacts.ts";

const KEY = "hameau:seen";

function load(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

/**
 * Unread = the agent's last message is newer than what you last saw in that conversation.
 * Conversations seen for the first time start as read, so opening the app isn't a wall of badges.
 */
export function useUnread(contacts: Contact[], openId: string | null): Set<string> {
  const [seen, setSeen] = useState<Record<string, string>>(load);

  useEffect(() => {
    let changed = false;
    const next = { ...seen };
    for (const c of contacts) {
      const last = c.meta?.last?.ts;
      if (!last) continue;
      if (!(c.id in next) || (c.id === openId && next[c.id]! < last)) {
        next[c.id] = last;
        changed = true;
      }
    }
    if (!changed) return;
    setSeen(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  }, [contacts, openId, seen]);

  const unread = new Set<string>();
  for (const c of contacts) {
    const last = c.meta?.last;
    if (c.id !== openId && last?.kind === "assistant" && seen[c.id] && last.ts > seen[c.id]!) unread.add(c.id);
  }
  return unread;
}
