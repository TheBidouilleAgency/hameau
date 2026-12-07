// The hamlet: several buildings on one island (a team server's viewer can show a village this way). A building (one machine,
// drawn by world.ts and engine.ts exactly as in the Bureau) keeps its own layout; here they are only
// placed, side by side, in rows that climb like terraces towards the back:
//
//   z <-- back                                                                 front -->
//   row 1 (y = 2·R) | lane (y = R) | row 0 (y = R)              | plaza (y = 0)
//
// Each row stands one basement higher (R = 4.2 m) than what lies in front of it, so a building's
// basement, open on its front like a cut-away model, opens at the foot of the terrace: on the plaza
// for the first row, on the lane behind the row in front for the others. The plaza, in front of
// everything, has Paulette's stand in the middle; stairs come down from every building's garden.
//
// The order is drawn from the buildings' opaque ids: the same village looks the same at every visit,
// and a machine that joins or leaves does not shuffle the others. Pure geometry, no three.js scene.

import * as THREE from "three";
import { LEVEL_Y, hash, mulberry, type Rect, type World } from "./world.ts";

/** One terrace: a basement's depth, so that a basement opens level with the ground in front. */
export const RAISE = -LEVEL_Y.B;
export const PLAZA_D = 16;
const LANE = 9;
const GAP = 4;
const SIDE = 5;
const BACK = 4;
/** Stairs between two levels: 14 steps of 30 cm, 40 cm deep. */
export const STAIR_RUN = 5.6;
const PATH_W = 2.0;

/** What the layout needs from a building's world (local coordinates). */
export interface SiteShape {
  id: string;
  island: Rect;
  /** The basement's pit, and the cut in front of it (open on the island's edge). */
  pit: Rect;
  notch: Rect | null;
  /** The garden path that ends near the island's front (x, width), and where it ends (z). */
  pathX: number;
  pathZ: number;
}

export function siteShape(id: string, w: World): SiteShape {
  const b = w.basement;
  return { id, island: w.island, pit: { x: b.x, z: b.z, w: b.w, d: b.d }, notch: w.notch, pathX: w.W + 0.6, pathZ: w.gate.z + 0.8 };
}

export interface PlacedSite {
  id: string;
  row: number;
  /** Where the building's own coordinates start (its group's position). */
  offset: THREE.Vector3;
  /** Its island in the hamlet's coordinates (its ground is at offset.y). */
  island: Rect;
}

/** A block of ground: grass on top (unless `bare`), earth down to the island's floor. */
export interface Ground extends Rect {
  top: number;
  bare?: boolean;
}
/** Stairs climbing towards -z: from (x, y0) at z + run up to (x, y1) at z. */
export interface Stair {
  x: number;
  z: number;
  w: number;
  y0: number;
  y1: number;
}
export interface Path extends Rect {
  y: number;
}

export interface HamletLayout {
  key: string;
  sites: PlacedSite[];
  /** The whole island (x, z). */
  island: Rect;
  /** Height of the ground of each row, front to back. */
  rows: number[];
  plaza: Rect;
  /** Paulette's stand: where she sits, facing the viewer. */
  stand: THREE.Vector3;
  ground: Ground[];
  stairs: Stair[];
  paths: Path[];
  /** Lanterns along the paths (y: their ground). */
  lanterns: THREE.Vector3[];
  trees: { pos: THREE.Vector3; s: number; kind: number }[];
  /** The plaza's big tree (a fir: lit in December). */
  bigTree: THREE.Vector3;
  benches: { pos: THREE.Vector3; rot: number }[];
}

/** How many rows: one up to three buildings, then two, then rows of three. */
export function rowsFor(n: number): number {
  return n <= 3 ? 1 : n <= 6 ? 2 : Math.ceil(n / 3);
}

/** The buildings in their order on the island: by a hash of their id, ties by id. */
export function siteOrder(ids: string[]): string[] {
  return [...ids].sort((a, b) => hash(`hameau:${a}`) - hash(`hameau:${b}`) || a.localeCompare(b));
}

/** A rectangle minus holes, as rectangles (a grid on the holes' edges, merged along x). */
export function subtract(r: Rect, holes: Rect[]): Rect[] {
  const cut = holes.map((h) => clip(h, r)).filter((h): h is Rect => !!h);
  if (!cut.length) return [r];
  const xs = [...new Set([r.x, r.x + r.w, ...cut.flatMap((h) => [h.x, h.x + h.w])])].sort((a, b) => a - b);
  const zs = [...new Set([r.z, r.z + r.d, ...cut.flatMap((h) => [h.z, h.z + h.d])])].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    let run: Rect | null = null;
    for (let i = 0; i < xs.length - 1; i++) {
      const cx = (xs[i]! + xs[i + 1]!) / 2;
      const cz = (zs[j]! + zs[j + 1]!) / 2;
      const inHole = cut.some((h) => cx > h.x && cx < h.x + h.w && cz > h.z && cz < h.z + h.d);
      if (inHole) {
        if (run) out.push(run);
        run = null;
      } else if (run) run.w = xs[i + 1]! - run.x;
      else run = { x: xs[i]!, z: zs[j]!, w: xs[i + 1]! - xs[i]!, d: zs[j + 1]! - zs[j]! };
    }
    if (run) out.push(run);
  }
  return out.filter((q) => q.w > 0.01 && q.d > 0.01);
}

function clip(h: Rect, r: Rect): Rect | null {
  const x0 = Math.max(h.x, r.x);
  const z0 = Math.max(h.z, r.z);
  const x1 = Math.min(h.x + h.w, r.x + r.w);
  const z1 = Math.min(h.z + h.d, r.z + r.d);
  return x1 - x0 > 0.01 && z1 - z0 > 0.01 ? { x: x0, z: z0, w: x1 - x0, d: z1 - z0 } : null;
}

const shift = (r: Rect, dx: number, dz: number): Rect => ({ x: r.x + dx, z: r.z + dz, w: r.w, d: r.d });

export function layoutHamlet(shapes: SiteShape[]): HamletLayout {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const order = siteOrder(shapes.map((s) => s.id)).map((id) => byId.get(id)!);
  const nRows = rowsFor(order.length);
  const cols = Math.ceil(order.length / nRows);
  const rowsOf: SiteShape[][] = [];
  for (let k = 0; k < order.length; k += cols) rowsOf.push(order.slice(k, k + cols));

  const rowW = rowsOf.map((r) => r.reduce((s, x) => s + x.island.w, 0) + GAP * (r.length - 1));
  const half = Math.max(...rowW) / 2;
  const X0 = -half - SIDE;
  const X1 = half + SIDE;
  const W = X1 - X0;

  const sites: PlacedSite[] = [];
  const rows: number[] = [];
  const ground: Ground[] = [];
  const stairs: Stair[] = [];
  const paths: Path[] = [];
  const lanterns: THREE.Vector3[] = [];
  const front: number[] = []; // z of each row's front edge
  const back: number[] = [];
  let zf = -PLAZA_D;
  rowsOf.forEach((row, r) => {
    const y = (r + 1) * RAISE;
    const below = r * RAISE;
    rows.push(y);
    const depth = Math.max(...row.map((s) => s.island.d));
    front.push(zf);
    back.push(zf - depth);
    const holes: { rect: Rect; floor: number; pit: boolean }[] = [];
    let x = -rowW[r]! / 2;
    for (const s of row) {
      const isl: Rect = { x, z: zf - s.island.d, w: s.island.w, d: s.island.d };
      const dx = isl.x - s.island.x;
      const dz = isl.z - s.island.z;
      sites.push({ id: s.id, row: r, offset: new THREE.Vector3(dx, y, dz), island: isl });
      holes.push({ rect: shift(s.pit, dx, dz), floor: below - 0.3, pit: true });
      if (s.notch) holes.push({ rect: shift(s.notch, dx, dz), floor: below, pit: false });
      // the garden path goes on to the edge, then stairs down to the level in front
      const px = s.pathX + dx;
      if (s.pathZ + dz < zf) paths.push({ x: px, z: s.pathZ + dz, w: PATH_W, d: zf - (s.pathZ + dz), y });
      stairs.push({ x: px, z: zf, w: PATH_W, y0: below, y1: y });
      x += s.island.w + GAP;
    }
    // the row's ground, but for the basements (and the cut in front of each)
    for (const q of subtract({ x: X0, z: zf - depth, w: W, d: depth }, holes.map((h) => h.rect))) ground.push({ ...q, top: y });
    for (const h of holes) ground.push({ ...h.rect, top: h.floor, bare: h.pit });
    zf = zf - depth - (r < rowsOf.length - 1 ? LANE : BACK);
  });
  const Z0 = zf;
  // the plaza, the lanes between rows (at the level of the row in front), the strip at the back
  ground.push({ x: X0, z: -PLAZA_D, w: W, d: PLAZA_D, top: 0 });
  for (let r = 0; r < rows.length; r++) {
    const z1 = back[r]!;
    const z0 = r < rows.length - 1 ? front[r + 1]! : Z0;
    ground.push({ x: X0, z: z0, w: W, d: z1 - z0, top: rows[r]! });
  }

  // the plaza's path, at the foot of the first row's stairs, from one end to the other
  const lane0 = -PLAZA_D + STAIR_RUN;
  paths.push({ x: X0 + 1.5, z: lane0, w: W - 3, d: 1.8, y: 0 });
  // lanes: a path along each, and on both sides of the island a path down to the level in front
  for (let r = 0; r < rows.length - 1; r++) {
    const y = rows[r]!;
    const below = r ? rows[r - 1]! : 0;
    const lz = front[r + 1]! + STAIR_RUN;
    paths.push({ x: X0 + 1.5, z: lz, w: W - 3, d: 1.8, y });
    for (const sx of [X0 + 1.5, X1 - 1.5 - PATH_W]) {
      paths.push({ x: sx, z: lz, w: PATH_W, d: front[r]! - lz, y });
      stairs.push({ x: sx, z: front[r]!, w: PATH_W, y0: below, y1: y });
    }
    for (let lx = X0 + 8; lx < X1 - 4; lx += 16) lanterns.push(new THREE.Vector3(lx, y, lz + 2.4));
  }
  for (let lx = X0 + 6; lx < X1 - 4; lx += 14) lanterns.push(new THREE.Vector3(lx, 0, lane0 + 2.4));

  // Paulette's stand: in the middle of the plaza, clear of the stairs' feet
  const feet = stairs.filter((s) => s.y0 === 0).map((s) => s.x + s.w / 2);
  let sx = 0;
  for (let k = 0; k < 40 && feet.some((f) => Math.abs(f - sx) < 5.5); k++) sx = (k % 2 ? 1 : -1) * Math.ceil((k + 1) / 2) * 1.5;
  const stand = new THREE.Vector3(sx, 0, lane0 + 1.8 + 2.6);
  const bigTree = new THREE.Vector3(sx + 7, 0, stand.z + 1.2);
  // no lantern on a staircase's foot, on the stand or under the big tree
  const busy = (p: THREE.Vector3) =>
    stairs.some((st) => st.y0 === p.y && p.x > st.x - 1.2 && p.x < st.x + st.w + 1.2 && p.z < st.z + STAIR_RUN + 3) ||
    (p.y === 0 && (Math.abs(p.x - stand.x) < 4.5 || Math.abs(p.x - bigTree.x) < 4.5));
  for (let k = lanterns.length - 1; k >= 0; k--) if (busy(lanterns[k]!)) lanterns.splice(k, 1);
  const benches = [
    { pos: new THREE.Vector3(bigTree.x - 3.2, 0, bigTree.z + 1.2), rot: -Math.PI / 2.4 },
    { pos: new THREE.Vector3(bigTree.x + 3.2, 0, bigTree.z + 1.2), rot: Math.PI / 2.4 },
    { pos: new THREE.Vector3(sx - 6.5, 0, stand.z + 2.2), rot: 0 },
  ];

  // trees: along the back, on the free sides, and a few on the plaza's ends
  const key = JSON.stringify([sites.map((s) => [s.id, s.row, s.offset.toArray().map((v) => +v.toFixed(2)), s.island.w, s.island.d]), order.map((s) => [s.pit, s.notch]), W]);
  const rnd = mulberry(hash(key));
  const trees: HamletLayout["trees"] = [];
  const tree = (x: number, y: number, z: number) => trees.push({ pos: new THREE.Vector3(x, y, z), s: 0.85 + rnd() * 0.6, kind: Math.floor(rnd() * 3) });
  for (let tx = X0 + 2; tx < X1 - 2; tx += 5 + rnd() * 2.5) tree(tx, rows.at(-1)!, Z0 + 1.4 + rnd() * 1.4);
  rowsOf.forEach((_, r) => {
    const left = sites.filter((s) => s.row === r).reduce((m, s) => Math.min(m, s.island.x), Infinity);
    const right = sites.filter((s) => s.row === r).reduce((m, s) => Math.max(m, s.island.x + s.island.w), -Infinity);
    // the sides' paths run along the outer edge (1.5 m in, 2 m wide): trees between them and the buildings
    const inner = 1.5 + PATH_W + 0.4;
    for (let tz = back[r]! + 3; tz < front[r]! - 2; tz += 5 + rnd() * 2) {
      if (left - X0 - inner > 0.6) tree(X0 + inner + rnd() * (left - X0 - inner - 0.6), rows[r]!, tz);
      if (X1 - right - inner > 0.6) tree(X1 - inner - rnd() * (X1 - right - inner - 0.6), rows[r]!, tz);
    }
  });
  for (const tx of [X0 + 3, X1 - 3]) tree(tx, 0, -2.5 - rnd() * 2);

  return {
    key,
    sites,
    island: { x: X0, z: Z0, w: W, d: -Z0 },
    rows,
    plaza: { x: X0, z: -PLAZA_D, w: W, d: PLAZA_D },
    stand,
    ground,
    stairs,
    paths,
    lanterns,
    trees,
    bigTree,
    benches,
  };
}

/** The building whose island holds (x, z), hamlet coordinates. */
export function siteAt(l: HamletLayout, x: number, z: number): PlacedSite | null {
  return l.sites.find((s) => x >= s.island.x && x <= s.island.x + s.island.w && z >= s.island.z && z <= s.island.z + s.island.d) ?? null;
}
