import assert from "node:assert/strict";
import { test } from "node:test";
import { contextLevel, contextPct } from "./contacts.ts";

test("context gauge: a percentage, clamped, null when the size is unknown", () => {
  assert.equal(contextPct({ used: 50_000, max: 200_000 }), 25);
  assert.equal(contextPct({ used: 250_000, max: 200_000 }), 100);
  assert.equal(contextPct({ used: 0, max: 0 }), null); // was NaN: "ctx NaN %"
  assert.equal(contextPct({ used: 10, max: 0 }), null); // was Infinity
  assert.equal(contextPct(null), null);
});

test("context gauge: colour bands", () => {
  assert.equal(contextLevel(59), "low");
  assert.equal(contextLevel(60), "mid");
  assert.equal(contextLevel(85), "high");
});

test("read-only reason: an unknown code falls back to the daemon's text instead of crashing", async () => {
  const { readOnlyReason } = await import("./contacts.ts");
  const agent = (readOnlyCode: string | undefined, readOnly: string | null) => ({ readOnlyCode, readOnly }) as Parameters<typeof readOnlyReason>[0];
  assert.equal(readOnlyReason(agent("someFutureCode", "Pas de terminal")), "Pas de terminal");
  assert.ok(readOnlyReason(agent(undefined, null)).length > 0);
});
