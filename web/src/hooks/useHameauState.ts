import { useEffect, useState } from "react";
import type { HameauState } from "../../../shared/protocol.ts";
import { fetchEventSource, followEvents } from "../events.ts";
import { authHeaders, sessionRefused, useAuth } from "../auth.ts";

export interface LiveState {
  state: HameauState | null;
  /** SSE link to the Hameau server (distinct from server ↔ terminal host, which is state.connected). */
  streaming: boolean;
}

/** Subscribes to the server's SSE stream, reconnecting until the page closes; only with a session. */
export function useHameauState(): LiveState {
  const [state, setState] = useState<HameauState | null>(null);
  const [streaming, setStreaming] = useState(false);
  const { session } = useAuth();

  useEffect(() => {
    if (!session) {
      setStreaming(false);
      return;
    }
    return followEvents<HameauState>({
      // EventSource can't carry the session header: the same stream through fetch().
      open: () => fetchEventSource("/api/events", { headers: authHeaders, onUnauthorized: () => sessionRefused() }),
      onState: setState,
      onStreaming: setStreaming,
    });
  }, [session]);

  return { state, streaming };
}
