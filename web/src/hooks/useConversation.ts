import { useEffect, useState } from "react";
import type { ChatItem } from "../../../shared/protocol.ts";
import { fetchConversation } from "../lib.ts";

const POLL_MS = 1500;

export interface ConversationState {
  items: ChatItem[];
  loading: boolean;
  error: string | null;
}

/** Polls a transcript; the server answers `unchanged` cheaply when nothing was appended. */
export function useConversation(sessionId: string | null): ConversationState {
  const [state, setState] = useState<ConversationState>({ items: [], loading: true, error: null });

  useEffect(() => {
    setState({ items: [], loading: !!sessionId, error: null });
    if (!sessionId) return;
    let rev = -1;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const r = await fetchConversation(sessionId, rev);
        if (stopped) return;
        rev = r.rev;
        if (!r.unchanged && r.items) setState({ items: r.items, loading: false, error: null });
        else setState((s) => (s.loading || s.error ? { ...s, loading: false, error: null } : s));
      } catch (e) {
        if (!stopped) setState((s) => ({ ...s, loading: false, error: (e as Error).message }));
      } finally {
        if (!stopped) timer = setTimeout(tick, POLL_MS);
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [sessionId]);

  return state;
}
