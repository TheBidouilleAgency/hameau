// The live state stream (/api/events, Server-Sent Events): one per open interface. The state is
// pushed whole at each change; a tab that stops reading is cut rather than buffered forever.

import type http from "node:http";

/** A tab that stopped reading its stream (suspended, frozen) would pile states up in memory. */
export const SSE_BACKLOG = 4 * 1024 * 1024;
const PING_MS = 25_000;

export class EventStreams {
  private clients = new Set<http.ServerResponse>();

  get size(): number {
    return this.clients.size;
  }

  /** Opens a stream on `res` and sends `first` right away (the current state). */
  open(req: http.IncomingMessage, res: http.ServerResponse, first: unknown) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-content-type-options": "nosniff" });
    res.write(`event: state\ndata: ${JSON.stringify(first)}\n\n`);
    this.clients.add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), PING_MS);
    req.on("close", () => {
      clearInterval(ping);
      this.clients.delete(res);
    });
  }

  broadcast(event: string, data: unknown) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.clients) {
      if (res.writableLength > SSE_BACKLOG) {
        this.clients.delete(res);
        res.destroy(); // the page reconnects when it wakes up
      } else res.write(payload);
    }
  }

  /** Ends every stream (a rotated token): they reconnect and must prove themselves again. */
  closeAll() {
    for (const res of this.clients) res.destroy();
    this.clients.clear();
  }
}
