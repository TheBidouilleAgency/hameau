import { test } from "node:test";
import assert from "node:assert/strict";

const { statusOf } = await import("./sources/herdr.ts");

test("a status herdr may add later is shown as unknown, never passed on as is", () => {
  for (const s of ["idle", "working", "blocked", "done", "unknown"]) assert.equal(statusOf(s), s);
  // The village refuses fields it does not know: an unexpected value would get the whole building refused.
  assert.equal(statusOf("waiting_for_input"), "unknown");
  assert.equal(statusOf(undefined), "unknown");
  assert.equal(statusOf(3), "unknown");
});
