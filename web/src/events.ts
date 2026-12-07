// The daemon's live state over Server-Sent Events.

/** The part of EventSource used here (a fake one in tests). */
export interface EventSourceLike {
  readyState: number;
  onopen: ((e: Event) => void) | null;
  onerror: ((e: Event) => void) | null;
  addEventListener(type: "state", fn: (e: MessageEvent<string>) => void): void;
  close(): void;
}

const CLOSED = 2; // EventSource.CLOSED
const MAX_DELAY = 30_000;

interface Options<T> {
  open: () => EventSourceLike;
  onState: (state: T) => void;
  /** The link to the daemon is up (true) or down (false). */
  onStreaming: (on: boolean) => void;
  /** For tests. */
  timer?: { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void };
}

/**
 * Follows the `state` events. The browser retries by itself after a network error, but gives up
 * for good on an HTTP error (a proxy's 502, a server starting up): then a new stream is opened,
 * a little later each time (1 s, 2 s… up to 30 s). Returns the function that stops everything.
 */
export function followEvents<T>({ open, onState, onStreaming, timer }: Options<T>): () => void {
  const set = timer?.set ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clear = timer?.clear ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let es: EventSourceLike | null = null;
  let retry: unknown;
  let delay = 1000;
  let stopped = false;
  const connect = () => {
    const source = open();
    es = source;
    source.addEventListener("state", (e) => {
      let state: T;
      try {
        state = JSON.parse(e.data) as T;
      } catch {
        return; // a broken message: wait for the next one
      }
      delay = 1000;
      onState(state);
      onStreaming(true);
    });
    source.onopen = () => {
      delay = 1000;
      onStreaming(true);
    };
    source.onerror = () => {
      onStreaming(false);
      if (stopped || source.readyState !== CLOSED) return;
      source.close();
      retry = set(connect, delay);
      delay = Math.min(delay * 2, MAX_DELAY);
    };
  };
  connect();
  return () => {
    stopped = true;
    clear(retry);
    es?.close();
  };
}

/**
 * EventSource can't send headers, and the daemon wants the session in one (web/src/auth.ts): the
 * same stream, read with fetch(). Behaves like an EventSource for followEvents: it ends CLOSED on any
 * error so a new one is opened later; a 401 also calls `onUnauthorized` (back to the lock screen).
 */
export function fetchEventSource(url: string, opts: { headers: () => Record<string, string>; onUnauthorized: () => void; fetch?: typeof fetch }): EventSourceLike {
  const doFetch = opts.fetch ?? fetch;
  const ctrl = new AbortController();
  const listeners: ((e: MessageEvent<string>) => void)[] = [];
  const es: EventSourceLike = {
    readyState: 0,
    onopen: null,
    onerror: null,
    addEventListener: (_type, fn) => void listeners.push(fn),
    close: () => {
      es.readyState = CLOSED;
      ctrl.abort();
    },
  };
  void (async () => {
    try {
      const res = await doFetch(url, { headers: opts.headers(), signal: ctrl.signal, cache: "no-store" });
      if (res.status === 401) opts.onUnauthorized();
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      es.readyState = 1;
      es.onopen?.(new Event("open"));
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value.replace(/\r\n/g, "\n");
        let end: number;
        while ((end = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, end);
          buf = buf.slice(end + 2);
          let event = "message";
          const data: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
          }
          if (event === "state" && data.length) for (const fn of listeners) fn({ data: data.join("\n") } as MessageEvent<string>);
        }
      }
      throw new Error("stream ended");
    } catch {
      if (ctrl.signal.aborted) return; // closed on purpose
      es.readyState = CLOSED;
      es.onerror?.(new Event("error"));
    }
  })();
  return es;
}
