import assert from "node:assert/strict";
import { test } from "node:test";
import { followEvents, type EventSourceLike } from "./events.ts";

class FakeSource implements EventSourceLike {
  readyState = 0;
  onopen: ((e: Event) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  closed = false;
  private listeners: ((e: MessageEvent<string>) => void)[] = [];
  addEventListener(_type: "state", fn: (e: MessageEvent<string>) => void) {
    this.listeners.push(fn);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  emit(data: string) {
    for (const l of this.listeners) l({ data } as MessageEvent<string>);
  }
  fail(readyState: number) {
    this.readyState = readyState;
    this.onerror?.({} as Event);
  }
}

function setup() {
  const sources: FakeSource[] = [];
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const states: unknown[] = [];
  const links: boolean[] = [];
  const stop = followEvents<{ n: number }>({
    open: () => {
      const s = new FakeSource();
      sources.push(s);
      return s;
    },
    onState: (s) => states.push(s),
    onStreaming: (on) => links.push(on),
    timer: {
      set: (fn, ms) => {
        const t = { fn, ms, cleared: false };
        timers.push(t);
        return t;
      },
      clear: (t) => {
        if (t) (t as { cleared: boolean }).cleared = true;
      },
    },
  });
  return { sources, timers, states, links, stop };
}

test("passes the states on and says the link is up", () => {
  const { sources, states, links } = setup();
  sources[0]!.emit('{"n":1}');
  assert.deepEqual(states, [{ n: 1 }]);
  assert.deepEqual(links, [true]);
});

test("ignores a broken message", () => {
  const { sources, states } = setup();
  sources[0]!.emit("{not json");
  sources[0]!.emit('{"n":2}');
  assert.deepEqual(states, [{ n: 2 }]);
});

test("lets the browser retry a network error by itself", () => {
  const { sources, timers, links } = setup();
  sources[0]!.fail(0); // CONNECTING: the browser reconnects
  assert.deepEqual(links, [false]);
  assert.equal(timers.length, 0);
  assert.equal(sources.length, 1);
});

test("opens a new stream when the browser gave up, later each time", () => {
  const { sources, timers } = setup();
  sources[0]!.fail(2); // CLOSED: an HTTP error, no more retries from the browser
  assert.equal(timers[0]!.ms, 1000);
  timers[0]!.fn();
  assert.equal(sources.length, 2);
  sources[1]!.fail(2);
  assert.equal(timers[1]!.ms, 2000);
  timers[1]!.fn();
  sources[2]!.emit('{"n":3}'); // back: the next failure waits 1 s again
  sources[2]!.fail(2);
  assert.equal(timers[2]!.ms, 1000);
});

test("stopping closes the stream and cancels a pending retry", () => {
  const { sources, timers, stop } = setup();
  sources[0]!.fail(2);
  stop();
  assert.equal(timers[0]!.cleared, true);
  assert.equal(sources[0]!.closed, true);
});

// --- the fetch-based stream (the session goes in a header) ---------------------------------------

import { fetchEventSource } from "./events.ts";

function streamOf(chunks: string[], status = 200): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push((init?.headers ?? {}) as Record<string, string>);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
        c.close();
      },
    });
    return new Response(status === 200 ? body : "{}", { status });
  }) as typeof fetch;
}
const seen: Record<string, string>[] = [];
const tick = () => new Promise((r) => setTimeout(r, 10));

test("fetchEventSource: sends the session header, parses state events across chunks, ends CLOSED", async () => {
  const got: string[] = [];
  let opened = false;
  let errored = false;
  const es = fetchEventSource("/api/events", {
    headers: () => ({ "x-hameau-session": "s1" }),
    onUnauthorized: () => assert.fail("not a 401"),
    fetch: streamOf(['event: state\ndata: {"n":', '1}\n\n: ping\n\nevent: other\ndata: x\n\nevent: state\r\ndata: {"n":2}\r\n\r\n']),
  });
  es.addEventListener("state", (e) => got.push(e.data));
  es.onopen = () => (opened = true);
  es.onerror = () => (errored = true);
  await tick();
  assert.deepEqual(seen.at(-1), { "x-hameau-session": "s1" });
  assert.ok(opened);
  assert.deepEqual(got, ['{"n":1}', '{"n":2}']);
  assert.ok(errored, "the end of the stream is an error, so followEvents reconnects");
  assert.equal(es.readyState, 2);
});

test("fetchEventSource: a 401 locks the page", async () => {
  let locked = false;
  const es = fetchEventSource("/api/events", { headers: () => ({}), onUnauthorized: () => (locked = true), fetch: streamOf([], 401) });
  await tick();
  assert.ok(locked);
  assert.equal(es.readyState, 2);
});

test("fetchEventSource: closed on purpose, no error", async () => {
  let errored = false;
  const never = (async (_u: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
  const es = fetchEventSource("/api/events", { headers: () => ({}), onUnauthorized: () => {}, fetch: never });
  es.onerror = () => (errored = true);
  es.close();
  await tick();
  assert.ok(!errored);
});
