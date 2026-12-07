import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAZA_D, RAISE, STAIR_RUN, layoutHamlet, rowsFor, siteAt, siteOrder, subtract, type SiteShape } from "./hamlet.ts";
import type { Rect } from "./world.ts";

/** A building shaped like world.ts's (island from x = -7, basement at the front left, notch before it). */
function shape(id: string, w = 49, d = 48): SiteShape {
  const front = d - 17; // the island runs from z = -17 to its front
  const pit: Rect = { x: 0, z: 11, w: 16, d: 12 };
  return {
    id,
    island: { x: -7, z: -17, w, d },
    pit,
    notch: { x: -7, z: pit.z + pit.d, w: 7 + pit.w, d: front - (pit.z + pit.d) },
    pathX: 30.6,
    pathZ: front - 6,
  };
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.z < b.z + b.d - 1e-6 && b.z < a.z + a.d - 1e-6;
const area = (r: Rect) => r.w * r.d;
const inside = (a: Rect, b: Rect) => a.x >= b.x - 1e-6 && a.z >= b.z - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.z + a.d <= b.z + b.d + 1e-6;

test("rows: one up to three buildings, two up to six, then rows of three", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 9, 10].map(rowsFor), [1, 1, 1, 2, 2, 2, 3, 3, 4]);
  const l = layoutHamlet(["a", "b", "c", "d", "e", "f"].map((id) => shape(id)));
  assert.deepEqual(l.rows, [RAISE, 2 * RAISE]);
  assert.equal(l.sites.filter((s) => s.row === 0).length, 3);
  assert.equal(l.sites.filter((s) => s.row === 1).length, 3);
});

test("two to six buildings: never one over another, all on the island, each row a terrace higher", () => {
  for (let n = 2; n <= 6; n++) {
    const l = layoutHamlet(Array.from({ length: n }, (_, k) => shape(`m${k}`, 45 + k * 4, 44 + (k % 3) * 3)));
    assert.equal(l.sites.length, n);
    for (const a of l.sites) {
      assert.ok(inside(a.island, l.island), `${a.id} inside`);
      assert.equal(a.offset.y, (a.row + 1) * RAISE);
      // its own coordinates land on its place
      assert.ok(Math.abs(a.offset.x + -7 - a.island.x) < 1e-6);
      for (const b of l.sites) if (a !== b) assert.ok(!overlap(a.island, b.island), `${a.id} / ${b.id} (n = ${n})`);
    }
    // the plaza is in front of every building
    for (const s of l.sites) assert.ok(s.island.z + s.island.d <= -PLAZA_D + 1e-6);
    assert.ok(siteAt(l, l.sites[0]!.island.x + 1, l.sites[0]!.island.z + 1) === l.sites[0]);
    assert.equal(siteAt(l, 0, -1), null); // the plaza
  }
});

test("the same village, the same hamlet: the order comes from the ids, not from the list", () => {
  const ids = ["k3", "a1", "zz", "m9", "b2"];
  const one = layoutHamlet(ids.map((id) => shape(id)));
  const two = layoutHamlet([...ids].reverse().map((id) => shape(id)));
  assert.equal(one.key, two.key);
  assert.deepEqual(
    one.sites.map((s) => [s.id, s.offset.toArray()]),
    two.sites.map((s) => [s.id, s.offset.toArray()]),
  );
  assert.deepEqual(siteOrder(ids), siteOrder([...ids].reverse()));
});

test("a machine that joins does not shuffle the others", () => {
  const before = siteOrder(["a", "b", "c", "d"]);
  const after = siteOrder(["a", "b", "c", "d", "e"]);
  assert.deepEqual(
    after.filter((id) => id !== "e"),
    before,
  );
});

test("the ground has a hole for each basement and the cut in front of it, floored one level down", () => {
  const l = layoutHamlet(["a", "b", "c", "d"].map((id) => shape(id)));
  for (const s of l.sites) {
    const pit: Rect = { x: s.offset.x, z: s.offset.z + 11, w: 16, d: 12 };
    const below = s.row * RAISE;
    // nothing at the building's own level over its basement
    for (const g of l.ground) if (g.top === s.offset.y) assert.ok(!overlap(g, pit), `${s.id}: ground over its basement`);
    // the basement's floor is one level down, flush with the ground in front (the plaza or a lane)
    const under = l.ground.filter((g) => overlap(g, pit));
    assert.ok(under.length && under.every((g) => g.bare && Math.abs(g.top - (below - 0.3)) < 1e-6), s.id);
    const cut = l.ground.filter((g) => !g.bare && overlap(g, { x: s.offset.x - 7, z: pit.z + pit.d, w: 23, d: 1 }));
    assert.ok(cut.length && cut.every((g) => Math.abs(g.top - below) < 1e-6), `${s.id}: its cut`);
  }
});

test("every building has stairs down to the level in front, inside the plaza or a lane", () => {
  const l = layoutHamlet(["a", "b", "c", "d", "e", "f"].map((id) => shape(id)));
  for (const s of l.sites) {
    const st = l.stairs.find((x) => x.y1 === s.offset.y && x.x > s.island.x && x.x < s.island.x + s.island.w);
    assert.ok(st, s.id);
    assert.equal(st.y0, s.row * RAISE);
    // its foot is on ground at that level, and no building stands there
    const foot: Rect = { x: st.x, z: st.z, w: st.w, d: STAIR_RUN };
    assert.ok(l.ground.some((g) => !g.bare && g.top === st.y0 && inside(foot, g)), `${s.id}: foot`);
    for (const o of l.sites) assert.ok(!overlap(o.island, foot), `${s.id}: stairs over ${o.id}`);
  }
  // the second row's lane reaches the plaza by both sides
  assert.equal(l.stairs.filter((x) => x.y1 === RAISE && x.y0 === 0).length, 3 + 2);
});

test("subtract: the pieces cover the rectangle but the holes, without overlapping", () => {
  const r: Rect = { x: 0, z: 0, w: 20, d: 10 };
  const holes: Rect[] = [
    { x: 2, z: 2, w: 4, d: 4 },
    { x: 10, z: 5, w: 15, d: 10 }, // runs out of the rectangle
  ];
  const parts = subtract(r, holes);
  const cut = 16 + 10 * 5;
  assert.ok(Math.abs(parts.reduce((s, p) => s + area(p), 0) - (area(r) - cut)) < 1e-6);
  for (const p of parts) {
    assert.ok(inside(p, r));
    for (const h of holes) assert.ok(!overlap(p, h));
    for (const q of parts) if (p !== q) assert.ok(!overlap(p, q));
  }
  assert.deepEqual(subtract(r, []), [r]);
});

test("Paulette's stand stays clear of the stairs coming down onto the plaza", () => {
  for (let n = 2; n <= 6; n++) {
    const l = layoutHamlet(Array.from({ length: n }, (_, k) => shape(`s${k}`)));
    for (const st of l.stairs.filter((x) => x.y0 === 0)) assert.ok(Math.abs(st.x + st.w / 2 - l.stand.x) >= 5.5, `n = ${n}`);
    assert.ok(l.stand.z < 0 && l.stand.z > -PLAZA_D);
  }
});
