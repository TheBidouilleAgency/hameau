import { test } from "node:test";
import assert from "node:assert/strict";

// Hooks arriving out of order (review A2): each event is sent by its own curl in the background.
const { ingestHook, hookSessions } = await import("./sources/hooks.ts");

let n = 0;
const fresh = () => `0000a2${String(++n).padStart(2, "0")}-0000-4000-8000-000000000000`;
const status = (id: string) => hookSessions(T).find((s) => s.sessionId === id)!.status;
const ns = (ms: number) => `${BigInt(ms) * 1_000_000n}`;
const T = Date.now() - 10_000;

test("with the script's clock: the last tool's PostToolUse arriving after the Stop is stale", () => {
  const id = fresh();
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, { at: ns(T) }, T);
  ingestHook({ session_id: id, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" } }, { at: ns(T + 10) }, T + 10);
  ingestHook({ session_id: id, hook_event_name: "Stop" }, { at: ns(T + 30) }, T + 40);
  assert.equal(ingestHook({ session_id: id, hook_event_name: "PostToolUse", tool_name: "Bash" }, { at: ns(T + 20) }, T + 45), false);
  assert.equal(status(id), "done");
  // Much later too: the clock says when it happened, not when it arrived.
  ingestHook({ session_id: id, hook_event_name: "PostToolUse", tool_name: "Bash" }, { at: ns(T + 20) }, T + 60_000);
  assert.equal(status(id), "done");
  // The next turn is applied as usual.
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, { at: ns(T + 70_000) }, T + 70_000);
  assert.equal(status(id), "working");
});

test("with the script's clock: a Stop overtaken by the next prompt does not end the new turn", () => {
  const id = fresh();
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, { at: ns(T) }, T);
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, { at: ns(T + 200) }, T + 210);
  ingestHook({ session_id: id, hook_event_name: "Stop" }, { at: ns(T + 100) }, T + 220);
  assert.equal(status(id), "working");
});

test("with the script's clock: events within a turn keep their effect whatever their order", () => {
  const id = fresh();
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, { at: ns(T) }, T);
  // B asks for permission while A runs; A's PostToolUse overtakes B's request.
  ingestHook({ session_id: id, hook_event_name: "PostToolUse", tool_name: "Read", tool_use_id: "a" }, { at: ns(T + 30) }, T + 31);
  ingestHook({ session_id: id, hook_event_name: "PermissionRequest", tool_name: "Bash", tool_use_id: "b" }, { at: ns(T + 20) }, T + 32);
  assert.equal(status(id), "blocked", "the permission still waits for a human");
});

test("without a precise clock (older script, `date` without %N): a PostToolUse right after the Stop is ignored", () => {
  const id = fresh();
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, {}, T);
  ingestHook({ session_id: id, hook_event_name: "PreToolUse", tool_name: "Bash" }, { at: "1796000000N" }, T + 10);
  ingestHook({ session_id: id, hook_event_name: "Stop" }, {}, T + 40);
  assert.equal(ingestHook({ session_id: id, hook_event_name: "PostToolUse", tool_name: "Bash" }, {}, T + 500), false);
  assert.equal(status(id), "done");
  // A tool that starts after the Stop (a Stop hook made Claude go on): its events count again.
  ingestHook({ session_id: id, hook_event_name: "PreToolUse", tool_name: "Bash" }, {}, T + 600);
  ingestHook({ session_id: id, hook_event_name: "PostToolUse", tool_name: "Bash" }, {}, T + 700);
  assert.equal(status(id), "working");
});

test("without a clock: past 2 s, a PostToolUse after a Stop is applied as before", () => {
  const id = fresh();
  ingestHook({ session_id: id, hook_event_name: "UserPromptSubmit" }, {}, T);
  ingestHook({ session_id: id, hook_event_name: "Stop" }, {}, T + 40);
  ingestHook({ session_id: id, hook_event_name: "PostToolUse", tool_name: "Bash" }, {}, T + 3000);
  assert.equal(status(id), "working");
});
