// Layout of the Hameau "factory": a campus on a floating island.
//
//   z <-- back                                                front -->
//   L1 (upper level, y=3.2): HQ (orchestrators) | piloted teams | terrace
//   G0 (ground, y=0):        break room | open space (free sessions) | lobby -> door
//   B  (basement, y=-4.2):   one room per session with subagents (in front, left)
//   OUT (garden, y=0):       in front, right: paths, trees, benches, fountain
//   T<b>:<f> (team buildings, right of the garden): a hall (f=0), then one floor per orchestrator,
//                            stepped back like the main building so every floor shows from above
//
// x grows to the right, z towards the viewer. Everything here is pure geometry: no three.js scene.

import * as THREE from "three";
import type { Contact } from "../contacts.ts";

/** A floor of a team building: "T<building>:<floor>", floor 0 being its hall. */
export type TeamLevel = `T${number}:${number}`;
export type Level = "B" | "G0" | "L1" | "OUT" | TeamLevel;
type FixedLevel = Exclude<Level, TeamLevel>;
export const LEVEL_Y: Record<FixedLevel, number> = { B: -4.2, G0: 0, L1: 3.2, OUT: 0 };
export const FLOOR_H = 3.2;
export const isTeamLevel = (l: Level): l is TeamLevel => l[0] === "T";
export const teamLevel = (b: number, f: number): TeamLevel => `T${b}:${f}`;
export function parseTeamLevel(l: TeamLevel): { b: number; f: number } {
  const [b, f] = l.slice(1).split(":").map(Number);
  return { b: b!, f: f! };
}
/** Floor height of any level. */
export function levelY(l: Level): number {
  return isTeamLevel(l) ? parseTeamLevel(l).f * FLOOR_H : LEVEL_Y[l];
}

export type Clip = "Idle_Loop" | "Idle_Talking_Loop" | "Walk_Loop" | "Sitting_Idle_Loop" | "Sitting_Talking_Loop";

export interface Spot {
  pos: THREE.Vector3;
  level: Level;
  via?: THREE.Vector3[];
  rot: number; // y rotation; 0 faces +z (the viewer)
  anim: Clip;
}

export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export type DeskLevel = "G0" | "L1" | TeamLevel;

export interface DeskSlot {
  pos: THREE.Vector3;
  level: DeskLevel;
  agentId: string | null;
  /** +1: sits on the +z side, facing -z; -1: sits on the -z side, facing +z (face to face). */
  facing: 1 | -1;
  /** x of the aisle beside the island: the way in and out. */
  aisleX: number;
  island: number;
  islandCenter: THREE.Vector3;
}

export interface DeskInfo {
  pos: THREE.Vector3;
  level: DeskLevel;
  facing: 1 | -1;
  aisleX: number | null;
}


export type IdleKind = "break" | "coffee" | "garden" | "fountain" | "terrace" | "hq" | "lounge";
export interface IdleSpot extends Spot {
  kind: IdleKind;
  /** "hq" spots belong to the orchestrators of one team (null: the main building's HQ). */
  team?: string | null;
}

/** A floor of a team building: one wing per orchestrator (two when the building would grow too tall). */
export interface TeamFloor {
  level: TeamLevel;
  y: number;
  /** The floor spans z from zBack to zFront (the open, railed edge); its corridor runs along the front. */
  zFront: number;
  zBack: number;
  corridorZ: number;
  wings: { orchId: string; x: number; w: number; cols: number }[];
}

/** One building per team: a hall with the team's board, then one floor per orchestrator. */
export interface TeamBuilding {
  team: string;
  index: number;
  x: number;
  w: number;
  zFront: number;
  zBack: number;
  hall: Rect;
  hallCorridorZ: number;
  floors: TeamFloor[];
  /** Stairs on the left side, each run climbing towards -z onto the next floor. */
  stairX: number;
  doorX: number;
  doorIn: THREE.Vector3;
  doorOut: THREE.Vector3;
  board: THREE.Vector3;
}

export interface BasementGeo {
  x: number;
  z: number;
  w: number;
  d: number;
  rows: number;
  perRow: number;
  stairX: number;
}

export interface World {
  key: string;
  W: number;
  D0: number;
  D1: number;
  cz0: number; // ground corridor (z)
  cz1: number; // upper corridor (z)
  promZ: number; // outdoor promenade along the front of the building
  breakRoom: Rect;
  lobby: Rect;
  hq: Rect;
  terrace: Rect;
  /** The sliding door of the terrace's bay window (x), on its corridor side. */
  terraceDoorX: number;
  garden: Rect;
  island: Rect;
  /** The island's notch in front of the basement (nothing there: the basement opens on the edge). */
  notch: Rect | null;
  /** The main building has an upper floor (HQ, piloted floor or overflow, lounge, terrace). */
  hasUpper: boolean;
  /** Upstairs, what's left between the desks and the terrace: armchairs and a games table. */
  lounge: Rect | null;
  loungeArmchairs: THREE.Vector3[];
  loungeCoffee: THREE.Vector3[];
  loungeTables: THREE.Vector3[];
  /** Desks of the open space (ground) and of the piloted floor (upper): taken or free. */
  deskSlots: DeskSlot[];
  openSpace: Rect;
  pilotArea: Rect;
  /** Island columns per floor. */
  deskCols: { G0: number; L1: number };
  /** Desk centers (desk = the table), per agent. */
  desks: Map<string, DeskInfo>;
  stairUpX: number; // ground -> upper, along -z, from z=STAIR_UP to z=0
  doorIn: THREE.Vector3; // inside the lobby, on the corridor
  doorOut: THREE.Vector3; // outside the lobby door
  gate: THREE.Vector3; // where interns arrive and leave
  idle: IdleSpot[];
  /** Board and its standing spot, in the HQ. */
  board: THREE.Vector3;
  basement: BasementGeo;
  benches: { pos: THREE.Vector3; level: Level }[];
  couches: THREE.Vector3[];
  tables: THREE.Vector3[];
  trees: { pos: THREE.Vector3; s: number; kind: number }[];
  fountain: THREE.Vector3;
  lampPosts: THREE.Vector3[];
  pathTiles: Rect[];
  teams: TeamBuilding[];
}

export const HUB_TONE = "#cb4b16";

export const DESK_X = 2.8;
export const DESK_Z = 2.8;
export const STAIR_UP = 5.0; // run of the stairs to the upper level
export const STAIRS_DOWN = 5.2;
// team buildings
const TEAM_HALL_D = 6.5; // depth of the hall
const TEAM_FLOOR_D = 6.2; // depth of each floor (the step back)
export const TEAM_STAIR_RUN = 4.5;
const TEAM_STAIR_W = 2.4; // stairs strip on the left
const TEAM_ORCH_W = 3.4; // the orchestrator's desk, at the left of its wing

// basement rooms
export const BROOM_W = 5.4;
export const BROOM_D = 4.4;
export const BROOM_COLS = 3;
export const BROOM_MAX = 6;
const B_GAP = 1.0;
const B_AISLE = 1.8;

export function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}

/** Agents with nothing to do wander (break room, garden, terrace). Orchestrators stay in the HQ. */
export const isIdle = (c: Contact) => c.status === "idle" || c.status === "done";


/** Depth of the basement's break corner (lockers, vending machine, ping-pong), in front of the islands. */
const B_BREAK = 4.8;
/** The interns' open space: `rows` rows of 6-desk islands, then the break corner. It follows the
 * number of interns, so it grows and shrinks. */
export function basementGeo(x: number, z: number, w: number, rows: number): BasementGeo {
  const stairX = x + w - 1.3;
  const usable = stairX - 1.6 - (x + 0.6);
  const perRow = Math.max(1, Math.floor((usable + B_GAP) / (BROOM_W + B_GAP)));
  const d = Math.max(STAIRS_DOWN + 2.4, 0.8 + rows * (BROOM_D + B_AISLE) + B_BREAK);
  return { x, z, w, d, rows, perRow, stairX };
}
export const bRowZ = (b: BasementGeo, row: number) => b.z + 0.8 + row * (BROOM_D + B_AISLE);
export const bAisleZ = (b: BasementGeo, row: number) => bRowZ(b, row) + BROOM_D + B_AISLE / 2;
export function bRoomPos(b: BasementGeo, slot: number) {
  return { x: b.x + 0.6 + (slot % b.perRow) * (BROOM_W + B_GAP), z: bRowZ(b, Math.floor(slot / b.perRow)) };
}
/** Basement room: one island of 6 desks, 3 side by side, face to face. */
export function bDesk(room: { x: number; z: number }, k: number) {
  const facing = k < BROOM_COLS ? 1 : -1;
  return { pos: new THREE.Vector3(room.x + BROOM_W / 2 + ((k % BROOM_COLS) - 1) * 1.25, LEVEL_Y.B, room.z + BROOM_D / 2 + facing * 0.42), facing } as const;
}
export function bSeat(room: { x: number; z: number }, k: number) {
  const d = bDesk(room, k);
  return d.pos.clone().add(new THREE.Vector3(0, 0, d.facing * 0.7));
}
/** The way to a basement seat, from the aisle: through the room's door, around the island. */
export function bSeatVia(room: { x: number; z: number }, k: number): THREE.Vector3[] {
  const yb = LEVEL_Y.B;
  const seat = bSeat(room, k);
  const door = new THREE.Vector3(room.x + BROOM_W / 2, yb, room.z + BROOM_D + 0.3);
  const front = room.z + BROOM_D - 0.35;
  if (k < BROOM_COLS) return [door, new THREE.Vector3(seat.x, yb, front)];
  return [door, new THREE.Vector3(room.x + 0.4, yb, front), new THREE.Vector3(room.x + 0.4, yb, seat.z)];
}

export function buildWorld(contacts: Contact[], basementRows = 1): World {
  const sorted = [...contacts].sort((a, b) => a.id.localeCompare(b.id));

  // Teams with an orchestrator get their own building; everyone else stays in the main one.
  const orchsOf = new Map<string, Contact[]>();
  for (const c of sorted) if (c.pinned && c.team) orchsOf.set(c.team, [...(orchsOf.get(c.team) ?? []), c]);
  const inTeam = (c: Contact) => !!c.team && orchsOf.has(c.team);
  // Who goes where: orchestrators in the HQ, piloted/observed sessions upstairs, the rest downstairs.
  const hubAgents = sorted.filter((c) => c.pinned && !inTeam(c));
  // Same-group sessions sit together: order by group, then id.
  const bySpace = (a: Contact, b: Contact) =>
    a.group.order - b.group.order || a.group.key.localeCompare(b.group.key) || a.id.localeCompare(b.id);
  const free = sorted.filter((c) => !c.pinned && !inTeam(c) && c.control === "free").sort(bySpace);
  const piloted = sorted.filter((c) => !c.pinned && !inTeam(c) && c.control !== "free").sort(bySpace);

  // --- widths. The upper floor only exists when it's used: the HQ and piloted floor outside teams,
  // the overflow of the open space (16 desks downstairs, then upstairs), or a lounge once there are
  // people around. The building widens only when both levels are full.
  const BR_W = 9;
  const LOBBY_W = 7.5;
  const stairUpX = BR_W + 1.6;
  const osX0 = BR_W + 3.6;
  // Desks in islands of 4: two side by side, face to face with two others. Two rows of islands.
  const ISL = 3.9; // island pitch along x (3 m of desks + an aisle)
  const PER_ISLAND = 4;
  const SEATS = PER_ISLAND * 2; // per column of islands
  const TER_W = 7;
  const LOUNGE_MIN = 6.5;
  const HQ_W = hubAgents.length ? Math.max(8, hubAgents.length * 3.2 + 4.5) : 0;
  const mX0 = HQ_W ? HQ_W + 1.8 : 1.2;
  const crowd = sorted.filter((c) => !inTeam(c)).length >= 6;
  let W = 30;
  let colsG = 2;
  let colsU = 0;
  let groundFree: Contact[] = free;
  let upAgents: Contact[] = [];
  for (;;) {
    const gCols = Math.max(2, Math.floor((W - LOBBY_W - 1.6 - osX0 - 0.6) / ISL));
    const uCols = Math.max(0, Math.floor((W - TER_W - 1.8 - mX0 - 0.6) / ISL));
    const nG = Math.min(free.length, gCols * SEATS);
    const up = piloted.length + free.length - nG;
    if (up <= uCols * SEATS) {
      colsG = gCols;
      groundFree = free.slice(0, nG);
      upAgents = [...piloted, ...free.slice(nG)];
      // upstairs islands for those who sit there, with a spare desk; the rest of the floor is the lounge
      colsU = up ? Math.min(uCols, Math.ceil((up + 1) / SEATS)) : 0;
      break;
    }
    W += ISL;
  }
  const hasUpper = hubAgents.length > 0 || upAgents.length > 0 || crowd;

  // --- depths
  const D0 = 11;
  const cz0 = D0 - 1.6;
  const D1 = 10;
  const cz1 = -1.3;

  const breakRoom: Rect = { x: 0, z: 0.6, w: BR_W, d: cz0 - 1.4 - 0.6 };
  const lobby: Rect = { x: W - LOBBY_W, z: 0.6, w: LOBBY_W, d: cz0 - 1.2 - 0.6 };
  const hq: Rect = { x: 0, z: -D1 + 0.6, w: HQ_W, d: D1 - 0.6 - 2.6 }; // w 0: no HQ
  const terrace: Rect = { x: W - TER_W, z: -D1 + 0.6, w: TER_W, d: D1 - 0.6 - 2.4 };
  const openSpace: Rect = { x: osX0, z: 0.6, w: colsG * ISL + 0.6, d: cz0 - 1.4 - 0.6 };
  const pilotArea: Rect = { x: mX0, z: -D1 + 0.6, w: colsU ? colsU * ISL + 0.6 : 0, d: D1 - 0.6 - 2.4 };
  // the lounge: what is left of the upper floor, between the desks and the terrace
  const lx = colsU ? pilotArea.x + pilotArea.w + 1.2 : mX0;
  const lounge: Rect | null = hasUpper && W - TER_W - 0.6 - lx >= LOUNGE_MIN ? { x: lx, z: -D1 + 0.6, w: W - TER_W - 0.6 - lx, d: D1 - 0.6 - 2.4 } : null;

  // --- desks
  const deskSlots: DeskSlot[] = [];
  const desks = new Map<string, DeskInfo>();
  let islandIdx = 0;
  const lay = (area: Rect, level: DeskLevel, cols: number, rowsZ: number[], agents: Contact[]) => {
    let k = 0;
    // fill island by island (column by column), so same-space sessions share an island
    for (let ic = 0; ic < cols; ic++) {
      for (const zc of rowsZ) {
        const center = new THREE.Vector3(area.x + 0.3 + ic * ISL + ISL / 2, levelY(level), zc);
        for (let s = 0; s < PER_ISLAND; s++) {
          const facing: 1 | -1 = s < 2 ? 1 : -1;
          const dx = s % 2 ? 0.75 : -0.75;
          const pos = new THREE.Vector3(center.x + dx, center.y, zc + facing * 0.42);
          const aisleX = center.x + (dx < 0 ? -1.95 : 1.95);
          const a = agents[k++];
          deskSlots.push({ pos, level, agentId: a?.id ?? null, facing, aisleX, island: islandIdx, islandCenter: center });
          if (a) desks.set(a.id, { pos, level, facing, aisleX });
        }
        islandIdx++;
      }
    }
  };
  lay(openSpace, "G0", colsG, [2.6, 6.6], groundFree);
  lay(pilotArea, "L1", colsU, [-7.8, -4.2], upAgents);
  hubAgents.forEach((a, i) => {
    desks.set(a.id, { pos: new THREE.Vector3(hq.x + 2.2 + i * 3.2, LEVEL_Y.L1, hq.z + 2.2), level: "L1", facing: 1, aisleX: null });
  });
  const board = new THREE.Vector3(hq.x + hq.w - 1.8, LEVEL_Y.L1, hq.z + 0.45);

  // --- basement (front, left) and garden (front, right)
  const Wb = Math.max(16, Math.min(W * 0.48, 26));
  const basement = basementGeo(0, D0, Wb, basementRows);
  const gardenX = Wb + 1.2;
  const Dg = Math.max(basement.d, 14);
  const garden: Rect = { x: gardenX, z: D0, w: W + 9 - gardenX, d: Dg };
  const promZ = D0 + 1.3;
  const doorIn = new THREE.Vector3(W - 0.8, 0, cz0);
  const doorOut = new THREE.Vector3(W + 1.6, 0, cz0);
  const gate = new THREE.Vector3(W + 7.5, 0, D0 + Dg - 1.2);
  // --- team buildings, right of the garden, their doors on the promenade
  const promZ0 = D0 + 1.3;
  const teams: TeamBuilding[] = [];
  let cursor = W + 12;
  [...orchsOf.keys()].sort().forEach((team, index) => {
    const orchs = orchsOf.get(team)!;
    const byOrch = new Map(orchs.map((o) => [o.id, [] as Contact[]]));
    for (const m of sorted.filter((c) => !c.pinned && c.team === team).sort(bySpace)) {
      (byOrch.get(m.managerId ?? "") ?? byOrch.get(orchs[0]!.id)!).push(m);
    }
    // up to 3 floors; past that, two (or more) orchestrators share a floor
    const perFloor = orchs.length <= 3 ? 1 : Math.ceil(orchs.length / 3);
    const floorOrchs: Contact[][] = [];
    for (let k = 0; k < orchs.length; k += perFloor) floorOrchs.push(orchs.slice(k, k + perFloor));
    const colsOf = (o: Contact) => Math.max(1, Math.ceil(byOrch.get(o.id)!.length / PER_ISLAND));
    const wingW = (cols: number) => TEAM_ORCH_W + cols * ISL + 0.4;
    const bw = Math.max(13, TEAM_STAIR_W + Math.max(...floorOrchs.map((fo) => fo.reduce((s, o) => s + wingW(colsOf(o)), 0))) + 0.6);
    const bx = cursor;
    const floors: TeamFloor[] = floorOrchs.map((fo, k) => {
      const level = teamLevel(index, k + 1);
      const y = (k + 1) * FLOOR_H;
      const zFront = D0 - TEAM_HALL_D - k * TEAM_FLOOR_D;
      const zBack = zFront - TEAM_FLOOR_D;
      // spare room goes to the last wing: always furnished, like the main floors
      const spare = Math.floor((bw - 0.6 - TEAM_STAIR_W - fo.reduce((s, o) => s + wingW(colsOf(o)), 0)) / ISL);
      let x = bx + TEAM_STAIR_W;
      const wings = fo.map((o, i) => {
        const cols = colsOf(o) + (i === fo.length - 1 ? Math.max(0, spare) : 0);
        const wing = { orchId: o.id, x, w: wingW(cols), cols };
        x += wing.w;
        return wing;
      });
      return { level, y, zFront, zBack, corridorZ: zFront - 0.9, wings };
    });
    const zBack = floors.at(-1)!.zBack;
    const hall: Rect = { x: bx, z: D0 - TEAM_HALL_D, w: bw, d: TEAM_HALL_D };
    const doorX = bx + bw - 1.8;
    const building: TeamBuilding = {
      team,
      index,
      x: bx,
      w: bw,
      zFront: D0,
      zBack,
      hall,
      hallCorridorZ: D0 - 1.3,
      floors,
      stairX: bx + 1.1,
      doorX,
      doorIn: new THREE.Vector3(doorX, 0, D0 - 1.3),
      doorOut: new THREE.Vector3(doorX, 0, promZ0),
      board: new THREE.Vector3(bx + bw / 2 + 0.6, 0, hall.z + 0.45),
    };
    teams.push(building);
    // desks: the orchestrator at the left of its wing, its sessions in a row of islands
    for (const f of floors) {
      for (const wing of f.wings) {
        desks.set(wing.orchId, { pos: new THREE.Vector3(wing.x + 1.7, f.y, f.zBack + 1.5), level: f.level, facing: 1, aisleX: null });
        lay({ x: wing.x + TEAM_ORCH_W - 0.3, z: f.zBack, w: wing.cols * ISL + 0.6, d: TEAM_FLOOR_D }, f.level, wing.cols, [f.zBack + 2.5], byOrch.get(wing.orchId)!);
      }
    }
    cursor += bw + 3.5;
  });
  const teamsRight = teams.length ? cursor - 3.5 + 4 : W + 12;
  const backZ = Math.min(hasUpper ? -D1 : 0, ...teams.map((t) => t.zBack));
  const island: Rect = { x: -7, z: backZ - 7, w: Math.max(W + 12, teamsRight) + 7, d: -backZ + 7 + D0 + Dg + 6 };
  // The basement opens on the island's edge, like a cut-away model: its front has no wall, so the
  // camera sees inside instead of a 4 m deep pit. As it follows the interns, the island is notched
  // in front of it (left part), and the garden keeps the full depth (right part).
  const notch: Rect | null =
    basement.z + basement.d < island.z + island.d - 0.01
      ? { x: island.x, z: basement.z + basement.d, w: basement.x + basement.w - island.x, d: island.z + island.d - (basement.z + basement.d) }
      : null;

  // garden furniture: a fountain, benches around, trees, lamp posts, path tiles
  const fountain = new THREE.Vector3(gardenX + garden.w * 0.42, 0, D0 + Dg * 0.55);
  const benches: World["benches"] = [];
  const idle: IdleSpot[] = [];
  const seat = (pos: THREE.Vector3, level: Level, kind: IdleKind, rot = 0, anim: Clip = "Sitting_Idle_Loop") =>
    idle.push({ pos, level, rot, anim, kind });

  // benches face the fountain from the four sides
  const bench = (bx: number, bz: number, rot: number) => {
    const pos = new THREE.Vector3(bx, 0, bz);
    benches.push({ pos, level: "OUT" });
    const off = new THREE.Vector3(Math.cos(rot) * 0.45, 0, -Math.sin(rot) * 0.45);
    seat(pos.clone().add(off), "OUT", "garden", rot);
    seat(pos.clone().sub(off), "OUT", "garden", rot);
  };
  bench(fountain.x, fountain.z - 3.4, 0); // north of the fountain, facing the viewer
  bench(fountain.x - 3.6, fountain.z + 0.2, Math.PI / 2);
  bench(fountain.x + 3.6, fountain.z + 0.2, -Math.PI / 2);
  bench(gardenX + garden.w - 3, D0 + Dg - 3.5, Math.PI * 0.75);
  // chatting around the fountain
  for (const a of [0.6, 2.2, 3.9]) {
    seat(fountain.clone().add(new THREE.Vector3(Math.cos(a) * 2.1, 0, Math.sin(a) * 2.1)), "OUT", "fountain", Math.atan2(-Math.cos(a), -Math.sin(a)), "Idle_Talking_Loop");
  }

  // break room: couches facing the viewer, a table with four chairs, the coffee corner
  const couches: THREE.Vector3[] = [];
  const tables: THREE.Vector3[] = [];
  // kitchen along the back; dining table on the left; couches on the right, facing the viewer
  for (let i = 0; i < 2; i++) {
    const cpos = new THREE.Vector3(breakRoom.x + 4.6 + i * 2.6, 0, breakRoom.z + 3.0);
    couches.push(cpos);
    seat(cpos.clone().add(new THREE.Vector3(-0.5, 0, 0.35)), "G0", "break", 0);
    seat(cpos.clone().add(new THREE.Vector3(0.5, 0, 0.35)), "G0", "break", 0);
  }
  const table = new THREE.Vector3(breakRoom.x + 1.9, 0, breakRoom.z + breakRoom.d - 2.0);
  tables.push(table);
  for (const [dx, dz, rot] of [[-0.95, 0, Math.PI / 2], [0.95, 0, -Math.PI / 2], [0, 0.95, Math.PI]] as const) {
    seat(table.clone().add(new THREE.Vector3(dx, 0, dz)), "G0", "break", rot);
  }
  seat(new THREE.Vector3(breakRoom.x + 1.6, 0, breakRoom.z + 1.4), "G0", "coffee", Math.PI, "Idle_Talking_Loop");
  seat(new THREE.Vector3(breakRoom.x + 2.6, 0, breakRoom.z + 1.6), "G0", "coffee", Math.PI * 1.15, "Idle_Loop");

  // terrace benches (upper level)
  for (let i = 0; i < (hasUpper ? 2 : 0); i++) {
    const pos = new THREE.Vector3(terrace.x + 2 + i * 3, LEVEL_Y.L1, terrace.z + 1.4);
    benches.push({ pos, level: "L1" });
    seat(pos.clone().add(new THREE.Vector3(-0.45, 0, 0)), "L1", "terrace", 0);
    seat(pos.clone().add(new THREE.Vector3(0.45, 0, 0)), "L1", "terrace", 0);
  }
  // orchestrators, when idle, alternate between their desk and the whiteboard
  if (hubAgents.length) {
    seat(board.clone().add(new THREE.Vector3(-0.2, 0, 1.3)), "L1", "hq", Math.PI, "Idle_Talking_Loop");
    seat(board.clone().add(new THREE.Vector3(-1.4, 0, 1.6)), "L1", "hq", Math.PI * 0.85, "Idle_Loop");
  }
  // the lounge, in corners of about 6.5 m along its width: two armchairs and a coffee table,
  // then a games table with three chairs, and so on
  const loungeArmchairs: THREE.Vector3[] = [];
  const loungeCoffee: THREE.Vector3[] = [];
  const loungeTables: THREE.Vector3[] = [];
  if (lounge) {
    const n = Math.max(1, Math.floor(lounge.w / 6.5));
    const step = lounge.w / n;
    for (let k = 0; k < n; k++) {
      const gx = lounge.x + step * (k + 0.5);
      if (k % 2 === 0) {
        for (const dx of [-0.85, 0.85]) {
          const p = new THREE.Vector3(gx + dx, LEVEL_Y.L1, lounge.z + 1.2);
          loungeArmchairs.push(p);
          seat(p.clone().add(new THREE.Vector3(0, 0, 0.25)), "L1", "lounge", 0);
        }
        loungeCoffee.push(new THREE.Vector3(gx, LEVEL_Y.L1, lounge.z + 2.5));
      } else {
        const t = new THREE.Vector3(gx, LEVEL_Y.L1, lounge.z + lounge.d - 2.2);
        loungeTables.push(t);
        for (const [dx, dz, rot] of [[-0.95, 0, Math.PI / 2], [0.95, 0, -Math.PI / 2], [0, 0.95, Math.PI]] as const) {
          seat(t.clone().add(new THREE.Vector3(dx, 0, dz)), "L1", "lounge", rot);
        }
      }
    }
  }
  for (const t of teams) {
    const hallLevel = teamLevel(t.index, 0);
    idle.push({ pos: t.board.clone().add(new THREE.Vector3(-0.2, 0, 1.3)), level: hallLevel, rot: Math.PI, anim: "Idle_Talking_Loop", kind: "hq", team: t.team });
    idle.push({ pos: t.board.clone().add(new THREE.Vector3(-1.4, 0, 1.6)), level: hallLevel, rot: Math.PI * 0.85, anim: "Idle_Loop", kind: "hq", team: t.team });
  }

  const trees: World["trees"] = [];
  const rnd = mulberry(hash(`${W}x${D0}`));
  const tree = (tx: number, tz: number) => trees.push({ pos: new THREE.Vector3(tx, 0, tz), s: 0.8 + rnd() * 0.6, kind: Math.floor(rnd() * 3) });
  // a row behind the building, some on the left side, a grove in the garden
  for (let tx = -4; tx < island.x + island.w - 3; tx += 4.5 + rnd() * 2) tree(tx, backZ - 3.5 - rnd() * 2);
  for (const t of teams) for (let tz = t.zBack + 2; tz < D0 - 1; tz += 5 + rnd() * 2) tree(t.x + t.w + 1.6 + rnd() * 0.6, tz);
  for (let tz = backZ; tz < basement.z + basement.d - 1; tz += 5 + rnd() * 2) tree(-4.5 - rnd(), tz);
  for (let k = 0; k < 6; k++) {
    const tx = gardenX + 1.5 + rnd() * (garden.w - 3);
    const tz = D0 + 3 + rnd() * (Dg - 5);
    if (Math.hypot(tx - fountain.x, tz - fountain.z) > 5.5 && Math.abs(tz - gate.z) > 1.6) tree(tx, tz);
  }
  for (let tz = -D1; tz < D0; tz += 6) tree(W + 4 + rnd() * 3, tz);

  const lampPosts = [
    new THREE.Vector3(W + 1.2, 0, D0 + 0.4),
    new THREE.Vector3(fountain.x - 4.5, 0, fountain.z - 3.2),
    new THREE.Vector3(fountain.x + 4.5, 0, fountain.z + 3.2),
    new THREE.Vector3(gate.x - 1.2, 0, gate.z - 1.2),
  ];

  // paths: door -> promenade -> fountain; promenade -> gate
  const pathTiles: Rect[] = [
    { x: W + 0.6, z: cz0 - 1.0, w: 2.0, d: promZ - cz0 + 1.8 },
    { x: W + 0.15, z: cz0 - 1.0, w: 0.6, d: 2.0 }, // up to the doorstep
    { x: gardenX, z: promZ - 0.8, w: W + 1.6 - gardenX + 1.0, d: 1.6 },
    { x: W + 0.6, z: promZ, w: 2.0, d: gate.z - promZ + 0.8 },
    { x: W + 0.6, z: gate.z - 0.8, w: gate.x - W + 0.4, d: 1.6 },
    { x: fountain.x - 0.8, z: promZ, w: 1.6, d: fountain.z - promZ - 2.4 },
  ];
  if (teams.length) {
    const last = teams.at(-1)!;
    pathTiles.push({ x: W + 2.6, z: promZ - 0.8, w: last.doorX + 1.0 - (W + 2.6), d: 1.6 });
    for (const t of teams) pathTiles.push({ x: t.doorX - 0.8, z: D0, w: 1.6, d: 0.6 });
  }

  const key = JSON.stringify([
    deskSlots.map((d) => d.agentId ?? "-"),
    hubAgents.map((a) => a.id),
    hasUpper,
    !!lounge,
    teams.map((t) => [t.team, t.floors.map((f) => f.wings.map((wg) => `${wg.orchId}/${wg.cols}`))]),
    basementRows,
  ]);
  return {
    key,
    W,
    D0,
    D1,
    cz0,
    cz1,
    promZ,
    breakRoom,
    lobby,
    hq,
    terrace,
    terraceDoorX: terrace.x + terrace.w / 2,
    garden,
    island,
    notch,
    hasUpper,
    lounge,
    loungeArmchairs,
    loungeCoffee,
    loungeTables,
    deskSlots,
    openSpace,
    pilotArea,
    deskCols: { G0: colsG, L1: colsU },
    desks,
    stairUpX,
    doorIn,
    doorOut,
    gate,
    idle,
    board,
    basement,
    benches,
    couches,
    tables,
    trees,
    fountain,
    lampPosts,
    pathTiles,
    teams,
  };
}

/** Deterministic pseudo-random numbers, so trees don't move between rebuilds. */
export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- routing ---------------------------------------------------------------------------------

export interface Place {
  pos: THREE.Vector3;
  level: Level;
  /** Points between the level's corridor and the place (an aisle, a door), in that order. */
  via?: THREE.Vector3[];
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * A walking path between two places: out to the level's corridor, along it, through stairs or
 * the lobby door when changing level, then in. Paths may go up and down (stairs).
 */
export function route(w: World, from: Place, to: Place, basementAisle?: number): THREE.Vector3[] {
  // team buildings: inside one, walk its floors; between buildings, out by the doors and the promenade
  const bOf = (p: Place) => (isTeamLevel(p.level) ? w.teams[parseTeamLevel(p.level).b] : undefined);
  const fromB = bOf(from);
  const toB = bOf(to);
  const dedupe = (pts: THREE.Vector3[]) => pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 0.05);
  if (fromB && fromB === toB) return dedupe(teamRoute(fromB, from, to));
  if (fromB || toB) {
    const pts: THREE.Vector3[] = [];
    let start = from;
    if (fromB) {
      pts.push(...teamRoute(fromB, from, { pos: fromB.doorIn, level: teamLevel(fromB.index, 0) }), fromB.doorOut.clone());
      start = { pos: fromB.doorOut, level: "OUT" };
    }
    if (toB) {
      pts.push(...route(w, start, { pos: toB.doorOut, level: "OUT" }, basementAisle), toB.doorIn.clone());
      pts.push(...teamRoute(toB, { pos: toB.doorIn, level: teamLevel(toB.index, 0) }, to));
    } else pts.push(...route(w, start, to, basementAisle));
    return dedupe(pts);
  }
  const y1 = LEVEL_Y.L1;
  const yb = LEVEL_Y.B;
  const b = w.basement;
  const corridor = (l: Level) => (l === "G0" ? w.cz0 : l === "L1" ? w.cz1 : l === "OUT" ? w.promZ : (basementAisle ?? b.z + STAIRS_DOWN + 0.6));
  const yOf = (l: Level) => levelY(l);



  const pts: THREE.Vector3[] = [];
  // the terrace is behind a bay window: in and out through its door
  const te = w.terrace;
  const onTerrace = (p: Place) => p.level === "L1" && p.pos.x > te.x && p.pos.z < te.z + te.d;
  const doorX = te.x + te.w / 2;
  const doorPts = () => [v(doorX, y1, te.z + te.d - 0.6), v(doorX, y1, w.cz1)];
  if (onTerrace(from) && onTerrace(to)) return [to.pos.clone()];
  // same place, nearby, same side of the glass: straight
  if (from.level === to.level && onTerrace(from) === onTerrace(to) && from.pos.distanceTo(to.pos) < 2.6) return [to.pos.clone()];
  // from the portal, follow the garden path
  const atGate = (p: Place) => p.level === "OUT" && p.pos.distanceTo(w.gate) < 0.5;
  if (atGate(from)) pts.push(v(w.doorOut.x, 0, w.gate.z), v(w.doorOut.x, 0, w.promZ));
  else if (onTerrace(from)) pts.push(...doorPts());
  else if (from.via?.length) {
    pts.push(...[...from.via].reverse(), v(from.via[0]!.x, yOf(from.level), corridor(from.level)));
  }
  // out to my corridor
  else pts.push(v(from.pos.x, yOf(from.level), corridor(from.level)));

  // levels to cross, all through the ground floor
  const chain: Level[] = [from.level];
  if (from.level !== "G0" && to.level !== from.level) chain.push("G0");
  if (to.level !== chain.at(-1)) chain.push(to.level);
  for (let i = 0; i < chain.length - 1; i++) {
    const a = chain[i]!;
    const c = chain[i + 1]!;
    const pair = `${a}>${c}`;
    switch (pair) {
      case "G0>L1":
        pts.push(v(w.stairUpX, 0, w.cz0), v(w.stairUpX, 0, STAIR_UP + 0.4), v(w.stairUpX, y1, -0.4), v(w.stairUpX, y1, w.cz1));
        break;
      case "L1>G0":
        pts.push(v(w.stairUpX, y1, w.cz1), v(w.stairUpX, y1, -0.4), v(w.stairUpX, 0, STAIR_UP + 0.4), v(w.stairUpX, 0, w.cz0));
        break;
      case "G0>OUT":
        pts.push(w.doorIn.clone(), w.doorOut.clone(), v(w.doorOut.x, 0, w.promZ));
        break;
      case "OUT>G0":
        pts.push(v(w.doorOut.x, 0, w.promZ), w.doorOut.clone(), w.doorIn.clone());
        break;
      case "G0>B":
        pts.push(v(b.stairX, 0, w.cz0), v(b.stairX, 0, b.z - 0.3), v(b.stairX, yb, b.z + STAIRS_DOWN + 0.3), v(b.stairX, yb, corridor("B")));
        break;
      case "B>G0":
        pts.push(v(b.stairX, yb, corridor("B")), v(b.stairX, yb, b.z + STAIRS_DOWN + 0.3), v(b.stairX, 0, b.z - 0.3), v(b.stairX, 0, w.cz0));
        break;
    }
  }
  // along the target's corridor, then in
  if (atGate(to)) {
    pts.push(v(w.doorOut.x, 0, w.promZ), v(w.doorOut.x, 0, w.gate.z), to.pos.clone());
    return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 0.05);
  }
  if (onTerrace(to)) {
    pts.push(...doorPts().reverse(), to.pos.clone());
    return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 0.05);
  }
  if (to.via?.length) pts.push(v(to.via[0]!.x, yOf(to.level), corridor(to.level)), ...to.via.map((p) => p.clone()));
  else {
    pts.push(v(to.pos.x, yOf(to.level), corridor(to.level)));
    if (to.level === "B") pts.push(v(to.pos.x + 0.8, yb, corridor("B")), v(to.pos.x + 0.8, yb, to.pos.z + 0.35));
  }
  pts.push(to.pos.clone());
  // drop consecutive duplicates
  return pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]!) > 0.05);
}

/**
 * Inside a team building: out to the floor's corridor (by the aisle if any), along it to the
 * stairs on the left, up or down floor by floor, then along the target's corridor and in.
 */
function teamRoute(b: TeamBuilding, from: Place, to: Place): THREE.Vector3[] {
  const fa = parseTeamLevel(from.level as TeamLevel).f;
  const fb = parseTeamLevel(to.level as TeamLevel).f;
  const y = (f: number) => f * FLOOR_H;
  const corridor = (f: number) => (f === 0 ? b.hallCorridorZ : b.floors[f - 1]!.corridorZ);
  if (fa === fb && from.pos.distanceTo(to.pos) < 2.6) return [to.pos.clone()];
  const pts: THREE.Vector3[] = [];
  if (from.via?.length) pts.push(...[...from.via].reverse(), v(from.via[0]!.x, y(fa), corridor(fa)));
  else pts.push(v(from.pos.x, y(fa), corridor(fa)));
  if (fa !== fb) {
    pts.push(v(b.stairX, y(fa), corridor(fa)));
    const zFront = (f: number) => b.floors[f - 1]!.zFront;
    if (fb > fa) {
      for (let f = fa + 1; f <= fb; f++) {
        pts.push(v(b.stairX, y(f - 1), zFront(f) + TEAM_STAIR_RUN + 0.4), v(b.stairX, y(f), zFront(f) - 0.4), v(b.stairX, y(f), corridor(f)));
      }
    } else {
      for (let f = fa; f > fb; f--) {
        pts.push(v(b.stairX, y(f), zFront(f) - 0.4), v(b.stairX, y(f - 1), zFront(f) + TEAM_STAIR_RUN + 0.4), v(b.stairX, y(f - 1), corridor(f - 1)));
      }
    }
  }
  if (to.via?.length) pts.push(v(to.via[0]!.x, y(fb), corridor(fb)), ...to.via.map((p) => p.clone()));
  else pts.push(v(to.pos.x, y(fb), corridor(fb)));
  pts.push(to.pos.clone());
  return pts;
}

// --- sky -------------------------------------------------------------------------------------

/** Hour of the day, 0..24. `?hour=21.5` pins it, `?timelapse=1` runs a day in two minutes. */
const T0 = performance.now();
export function currentHour(): number {
  const q = new URLSearchParams(location.search);
  const now = new Date();
  let h = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const pinned = q.get("hour");
  if (pinned !== null && pinned !== "" && !Number.isNaN(Number(pinned))) h = Number(pinned);
  if (q.get("timelapse")) h = (h + (performance.now() - T0) / 5000) % 24;
  return h;
}

const KEYS: [number, string, string][] = [
  [0, "#070b1e", "#17203f"],
  [5, "#0e1430", "#2d2f52"],
  [6.3, "#2f3f78", "#e9967a"],
  [7.5, "#4f86cf", "#f6d2a8"],
  [9, "#3f8ae0", "#bfe2f7"],
  [13, "#2f82df", "#cfe9fb"],
  [17, "#4a8ad6", "#e3eef5"],
  [18.6, "#4e6aa8", "#f6b97c"],
  [19.6, "#2b3568", "#ee7f58"],
  [20.6, "#141b40", "#4a3767"],
  [22, "#070b1e", "#17203f"],
  [24, "#070b1e", "#17203f"],
];

/** The weather outside. `real`: from the weather service (not made up for the season). */
export interface Weather {
  kind: "clear" | "cloudy" | "rain" | "storm" | "snow" | "fog";
  /** Cloud cover, 0..1. */
  cloud: number;
  temp: number | null;
  label: string;
  real: boolean;
}

/** Real sunrise and sunset (hours, local), from the weather service; the model's day runs 7 h → 19 h 30. */
let sunTimes: { rise: number; set: number } | null = null;
export function setSunTimes(t: { rise: number; set: number } | null) {
  sunTimes = t && t.set - t.rise > 4 ? t : null;
}
/** Real hour -> the hour of the model's day, so that its dawn and dusk land on the real ones. */
function solarHour(h: number): number {
  if (!sunTimes || new URLSearchParams(location.search).has("hour")) return h;
  const { rise, set } = sunTimes;
  if (h < rise) return (h / rise) * 7;
  if (h < set) return 7 + ((h - rise) / (set - rise)) * 12.5;
  return 19.5 + ((h - set) / (24 - set)) * 4.5;
}

export interface SkyState {
  hour: number;
  /** The hour as the sky sees it (follows the real sunrise and sunset). */
  solar: number;
  /** 0 night .. 1 full day. */
  day: number;
  /** 0..1, warm light at dawn and dusk. */
  golden: number;
  top: string;
  bottom: string;
  /** Sun/moon positions in the sky, 0..1 across and up, or null when below the horizon. */
  sun: { x: number; y: number } | null;
  moon: { x: number; y: number } | null;
  stars: number;
  label: string;
}

export function skyAt(hour: number): SkyState {
  const real = ((hour % 24) + 24) % 24;
  const h = solarHour(real);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]![0] <= h) i++;
  const [h0, t0, b0] = KEYS[i]!;
  const [h1, t1, b1] = KEYS[i + 1]!;
  const t = (h - h0) / Math.max(0.001, h1 - h0);
  const mix = (a: string, b: string) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
  const smooth = (a: number, b: number, x: number) => {
    const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
  };
  const day = Math.min(smooth(6, 8.5, h), 1 - smooth(18.3, 20.6, h));
  const golden = day > 0 && day < 1 ? 1 - Math.abs(day - 0.5) * 2 : 0;
  // sun from 6h (left) to 20h30 (right); moon from 20h to 6h
  const sunF = (h - 6) / 14.5;
  const sun = sunF >= 0 && sunF <= 1 ? { x: 0.08 + sunF * 0.84, y: Math.sin(sunF * Math.PI) } : null;
  const moonH = h >= 20 ? h - 20 : h + 4;
  const moonF = moonH / 10;
  const moon = moonF >= 0 && moonF <= 1 && day < 0.6 ? { x: 0.1 + moonF * 0.8, y: Math.sin(moonF * Math.PI) * 0.85 } : null;
  const label =
    h < 5 ? "nuit" : h < 7.5 ? "aube" : real < 11.5 ? "matin" : real < 13.5 ? "midi" : h < 17.5 ? "après-midi" : h < 20 ? "fin de journée" : h < 22 ? "soirée" : "nuit";
  return { hour: real, solar: h, day, golden, top: mix(t0, t1), bottom: mix(b0, b1), sun, moon, stars: 1 - smooth(0.05, 0.4, day), label };
}
