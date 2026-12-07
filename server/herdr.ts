// Minimal client for herdr's unix-socket API (newline-delimited JSON).

import net from "node:net";
import os from "node:os";
import path from "node:path";

export const SOCKET =
  process.env.HERDR_SOCKET || path.join(os.homedir(), ".config", "herdr", "herdr.sock");

export class HerdrError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

let seq = 0;

/** One request per connection: write one JSON line, resolve with `result`. */
export function call<T = unknown>(method: string, params: object = {}, timeoutMs = 10_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = String(++seq);
    const sock = net.createConnection(SOCKET);
    let buf = "";
    let settled = false;
    const finish = (err: Error | null, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      if (err) reject(err);
      else resolve(value as T);
    };
    const timer = setTimeout(() => finish(new HerdrError(`herdr ${method}: timeout`)), timeoutMs);

    sock.setEncoding("utf8");
    sock.on("connect", () => sock.write(JSON.stringify({ id, method, params }) + "\n"));
    sock.on("data", (chunk: string) => {
      buf += chunk;
      const nl = buf.indexOf("\n");
      if (nl === -1) return;
      try {
        const msg = JSON.parse(buf.slice(0, nl));
        if (msg.error) finish(new HerdrError(msg.error.message ?? JSON.stringify(msg.error), msg.error.code));
        else finish(null, msg.result as T);
      } catch (e) {
        finish(e as Error);
      }
    });
    sock.on("error", (e) => finish(e));
    sock.on("close", () => finish(new HerdrError(`herdr ${method}: connection closed`)));
  });
}

/**
 * Long-lived `events.subscribe` connection. Calls `onEvent` for every event and
 * reconnects with exponential backoff. Returns a stop function.
 */
export function subscribe(types: string[], onEvent: (event: string) => void): () => void {
  let stopped = false;
  let sock: net.Socket | null = null;
  let delay = 1000;

  const connect = () => {
    if (stopped) return;
    const s = net.createConnection(SOCKET);
    sock = s;
    let buf = "";
    let retried = false;
    const retry = () => {
      if (retried || stopped) return;
      retried = true;
      s.destroy();
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 15_000);
    };

    s.setEncoding("utf8");
    s.on("connect", () => {
      delay = 1000;
      s.write(
        JSON.stringify({
          id: "sub",
          method: "events.subscribe",
          params: { subscriptions: types.map((type) => ({ type })) },
        }) + "\n",
      );
    });
    s.on("data", (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (typeof msg.event === "string") onEvent(msg.event);
        } catch {
          /* ignore malformed line */
        }
      }
    });
    s.on("error", retry);
    s.on("close", retry);
  };

  connect();
  return () => {
    stopped = true;
    sock?.destroy();
  };
}
