import assert from "node:assert/strict";
import { test } from "node:test";
import { KEEP_OVER_BUBBLES, declutter, giveWay, type TagBox } from "./declutter.ts";

const tag = (key: string, x: number, y: number, priority = 0, w = 60, h = 16): TagBox => ({ key, x, y, w, h, priority });

test("tags far apart all stay visible", () => {
  const r = declutter([tag("a", 0, 100), tag("b", 200, 100), tag("c", 0, 300)]);
  assert.deepEqual([...r.shown.keys()].sort(), ["a", "b", "c"]);
  assert.equal(r.hidden.size, 0);
});

test("eight interns piled on the same spot: one tag, counting the seven others", () => {
  const pile = Array.from({ length: 8 }, (_, k) => tag(`i${k}`, 400 + k * 3, 300 + k * 2));
  const r = declutter(pile);
  assert.equal(r.shown.size, 1);
  assert.equal([...r.shown.values()][0]!.length, 7);
  assert.equal(r.hidden.size, 7);
});

test("no two visible tags overlap, whatever the crowd", () => {
  const crowd = Array.from({ length: 30 }, (_, k) => tag(`i${k}`, 300 + ((k * 37) % 140), 200 + ((k * 23) % 90), k % 3));
  const r = declutter(crowd);
  const shown = crowd.filter((t) => r.shown.has(t.key));
  for (const a of shown)
    for (const b of shown) {
      if (a === b) continue;
      const apart = Math.abs(a.x - b.x) * 2 >= a.w + b.w || a.y <= b.y - b.h || b.y <= a.y - a.h;
      assert.ok(apart, `${a.key} and ${b.key} overlap`);
    }
  assert.equal(r.shown.size + r.hidden.size, crowd.length);
});

test("the hovered agent's interns win the place", () => {
  const r = declutter([tag("other", 100, 100), tag("hot", 104, 102, 3)]);
  assert.ok(r.shown.has("hot"));
  assert.equal(r.hidden.get("other"), "hot");
});

test("a tag visible last time keeps its place against an equal one", () => {
  const a = tag("a", 100, 100);
  const b = tag("b", 110, 104);
  assert.ok(declutter([a, b]).shown.has("b")); // lower on screen first
  assert.ok(declutter([a, b], new Set(["a"])).shown.has("a"));
});

test("a speech bubble hides the tags it covers, and their +N goes to the nearest visible tag", () => {
  const boxes = [tag("a", 100, 100), tag("a2", 104, 102), tag("far", 400, 100), tag("near", 200, 100)];
  const before = declutter(boxes, new Set(["a"]));
  assert.deepEqual(before.shown.get("a"), ["a2"]);
  const after = giveWay(before, boxes, (t) => t.key === "a");
  assert.ok(!after.shown.has("a"));
  assert.deepEqual(after.shown.get("near"), ["a", "a2"]);
  assert.equal(after.hidden.get("a2"), "near");
  assert.equal(after.hidden.get("a"), "near");
});

test("a speech bubble never hides a tag that matters (hovered, waiting for you)", () => {
  const boxes = [tag("blocked", 100, 100, KEEP_OVER_BUBBLES), tag("other", 300, 100)];
  const r = giveWay(declutter(boxes), boxes, () => true);
  assert.ok(r.shown.has("blocked"));
  assert.ok(!r.shown.has("other"));
});

test("covered with nothing else visible: simply hidden", () => {
  const boxes = [tag("only", 100, 100)];
  const r = giveWay(declutter(boxes), boxes, () => true);
  assert.equal(r.shown.size, 0);
  assert.equal(r.hidden.get("only"), "");
});
