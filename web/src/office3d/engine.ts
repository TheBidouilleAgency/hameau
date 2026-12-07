// The 3D "Bureau": a little agent factory on a floating island, rendered with three.js.
// Layout and routing live in world.ts; this file builds the scene and animates it.
//
// - Orchestrators work in the HQ, upstairs; the sessions they pilot sit on the same level.
// - Free sessions work in the ground-floor open space.
// - Idle sessions wander: break room, coffee corner, garden, terrace.
// - Subagents ("interns") come through the garden gate and the lobby, and work in the basement,
//   one room per session, opened and closed as they come and go.
// - The sky, the sun and the lights follow the real time of day.
// Assets (CC0): KayKit Furniture Bits, Quaternius Universal Animation Library (web/public/office).

import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { AgentStatus, BoardRow, Subagent } from "../../../shared/protocol.ts";
import type { Contact } from "../contacts.ts";
import { STATUS_PHRASE, contextLevel, contextPct, internRole } from "../contacts.ts";
import { t as tr, tFixed } from "../i18n.ts";
import { declutter, giveWay, type TagBox } from "./declutter.ts";
import { disposeTree, resourcesOf } from "./dispose.ts";
import {
  BROOM_COLS,
  BROOM_D,
  BROOM_MAX,
  BROOM_W,
  HUB_TONE,
  FLOOR_H,
  LEVEL_Y,
  STAIRS_DOWN,
  STAIR_UP,
  TEAM_STAIR_RUN,
  bAisleZ,
  bDesk,
  bRoomPos,
  bSeat,
  bSeatVia,
  buildWorld,
  currentHour,
  hash,
  isIdle,
  levelY,
  route,
  skyAt,
  type Weather,
  type SkyState,
  type Clip,
  type IdleSpot,
  type Level,
  type Rect,
  type Spot,
  type TeamBuilding,
  type World,
} from "./world.ts";
import { STAIR_RUN, layoutHamlet, siteShape, type HamletLayout } from "./hamlet.ts";

// --- assets ----------------------------------------------------------------------------------

const BASE = "/office/";
/** The main building's name until setBrand() is called. */
const DEFAULT_BRAND = tr("brand.default");

/**
 * Asset packs: a pack swaps the look without touching the logic. Every character file honours the
 * same contract: a skinned mesh with M_Main (tinted with the agent's colour) and M_Joints (tinted
 * with the "joints" colour; any other material keeps its own colour), a bone named "Head" and the
 * clips of `Clip`. Pick one with `?pack=<id>`.
 */
interface Pack {
  character: string;
  /** Furniture files: `${furniture}${name}${ext}`, same names, sizes and origins as KayKit's. */
  furniture: string;
  ext: string;
  /** Garden and portal pieces (`${props}${name}.glb`); without them, engine.ts builds its own. */
  props?: string;
  /** Height of the top of the head, for name tags and bubbles (m). */
  head: number;
  /** Hat: height above the Head bone, and size. */
  hatY: number;
  hatScale: number;
  /** Walk clip speed: shorter legs take quicker steps at the same pace. */
  walkRate: number;
}
const PACKS: Record<string, Pack> = {
  cosy: { character: "packs/cosy/villager.glb", furniture: "packs/cosy/furniture/", ext: ".glb", props: "packs/cosy/props/", head: 1.82, hatY: 0.43, hatScale: 1.9, walkRate: 1.36 },
  classic: { character: "mannequin.glb", furniture: "furniture/", ext: ".gltf", head: 1.95, hatY: 0.2, hatScale: 1, walkRate: 1 },
};
const PACK_KEY = "hameau.pack";
/** The pack in use: `?pack=<id>`, else the one chosen in the settings, else "cosy". */
export const packId: string = [new URLSearchParams(location.search).get("pack"), localStorage.getItem(PACK_KEY)].find((id) => id && id in PACKS) ?? "cosy";
const PACK = PACKS[packId]!;
/** Packs offered in the settings, with a label. */
export const PACK_CHOICES: { id: string; label: string }[] = [
  { id: "cosy", label: "Hameau (villageois)" },
  { id: "classic", label: "Classique (mannequins)" },
];
/** Remembers the pack and reloads: assets are loaded once per page. */
export function choosePack(id: string) {
  if (!(id in PACKS)) return;
  localStorage.setItem(PACK_KEY, id);
  location.reload();
}

/**
 * The wardrobe: a pack may ship optional pieces (meshes named Hair_*, Beard_*, Hat_*, Glasses_*),
 * all hidden but those of the agent, plus M_Hair, M_Skin and M_Frame tinted per agent. A look is
 * drawn from a seed (the agent's name key), so everyone keeps the same face in every browser.
 * `null` = nothing.
 */
const BEARDS = [null, null, null, null, null, "Beard_full", "Beard_mustache", "Beard_short", "Beard_stubble"] as const;
const HATS = [null, null, null, null, null, null, null, null, "Hat_beret", "Hat_straw", "Hat_cap", "Hat_beanie"] as const;
const GLASSES = [null, null, null, null, null, "Glasses_round", "Glasses_rect", "Glasses_cateye"] as const;
const HAIR_COLORS = ["#2b1d14", "#4a3020", "#6b4a2f", "#9a5b2e", "#c98a3c", "#e3c27a", "#8f8a85"];
const SKINS = ["#f7dcc4", "#f1c9a5", "#e2ad84", "#c68a62", "#9c6644", "#6f4630"];
const FRAMES = ["#1d1d1f", "#5a3d2b", "#c9a45a", "#7a2e3a", "#2f4858"];
const PIECE = /^(Hair|Beard|Hat|Glasses|Sash|Scarf|Apron)_[a-z]+$/;

interface Look {
  pieces: Set<string>;
  hair: string;
  skin: string;
  frame?: string;
  /** Overrides the agent's colour on the smock. */
  main?: string;
  /** A fixed look (CAST): roles add to it but never change the face. */
  cast?: boolean;
  /** From the first name: a woman's hair stays visible (no snug hats, no top hat). */
  gender?: Gender;
}

/**
 * Roles dress on top of the look: the orchestrator is the mayor (sash, and a top hat unless he
 * has a fixed look), interns are apprentices (apron, half of them a cap worn backwards).
 */
type Role = "agent" | "mayor" | "apprentice";
function dress(look: Look, role: Role, seed: string): Set<string> {
  const pieces = new Set(look.pieces);
  const dropHats = () => {
    for (const p of pieces) if (p.startsWith("Hat_")) pieces.delete(p);
  };
  if (role === "mayor") {
    dropHats();
    pieces.add("Sash_mayor");
    if (!look.cast && look.gender !== "f") pieces.add("Hat_tophat");
  } else if (role === "apprentice") {
    pieces.add("Apron_work");
    const bulky = pieces.has("Hair_bun") || pieces.has("Hair_curly");
    if (!look.cast && !bulky && look.gender !== "f" && hash(`${seed}:cap`) % 2 === 0) {
      dropHats();
      pieces.add("Hat_capback");
    }
  }
  return pieces;
}
const castLook = (pieces: string[], hair: string, skin: string, frame?: string, main?: string): Look => ({ pieces: new Set(pieces), hair, skin, frame, main, cast: true });
/**
 * Fixed looks, by first name (the cast). Any agent named so (drawn or renamed with ✎)
 * wears it.
 */
const CAST: Record<string, Look> = {
  Paulette: castLook(["Hair_bun", "Scarf_silk"], "#6b4a2f", "#f1c9a5"),
  Charlotte: castLook(["Hair_tied", "Glasses_cateye"], "#8a7a68", "#e9b994", "#111111", "#3b4148"),
  Enzo: castLook(["Beard_short", "Glasses_rect"], "#5a3a24", "#f1c9a5", "#1f3b2c", "#efe3c8"),
  Victor: castLook(["Hair_mop", "Glasses_round"], "#3a2618", "#f4d2b6", "#c9a45a", "#6b6e73"),
  Jeff: castLook(["Hair_messy", "Beard_stubble", "Glasses_rect"], "#a9a49c", "#eab89a", "#151515", "#4b4c50"),
};
/**
 * The look follows the first name: feminine, masculine, or neutral when in doubt. A table for the
 * names Hameau gives (server/roster.ts) and the cast; for any other name (renamed with ✎, or from a
 * village where names are free), a guess from its ending.
 */
type Gender = "f" | "m" | "n";
const GENDER: Record<string, Gender> = {
  alice: "f", basile: "m", camille: "n", diane: "f", elise: "f", felix: "m", gaspard: "m", hugo: "m", ines: "f", jules: "m",
  lea: "f", margaux: "f", nina: "f", oscar: "m", paul: "m", rose: "f", simon: "m", theo: "m", victor: "m", zoe: "f",
  agathe: "f", bastien: "m", chloe: "f", emile: "m", josephine: "f", louise: "f", mathis: "m", noemie: "f", raphael: "m", sacha: "n",
  anouk: "f", baptiste: "m", clara: "f", gabin: "m", jeanne: "f", lucien: "m", mael: "m", olivia: "f", romane: "f", timothee: "m",
  charlotte: "f", enzo: "m", jeff: "m", paulette: "f",
};
/** Masculine names with a feminine-looking ending. */
const MASC_E = new Set(["baptiste", "basile", "emile", "timothee", "antoine", "maxime", "guillaume", "etienne", "philippe", "alexandre", "andre", "rene", "stephane", "jerome", "pierre", "george", "georges", "jacques", "luca", "nicola", "joshua", "noa", "elie", "jeremie", "aime", "come", "ange", "auguste", "theophile", "achille", "hercule", "jose", "rafaele"]);
/** Feminine names with a masculine-looking ending. */
const FEM_C = new Set(["manon", "marion", "ninon", "alison", "lou", "ines", "agnes", "gwen", "carmen", "ruth", "esther", "judith", "edith", "beatrix", "maud"]);
export function genderOf(first: string): Gender {
  const k = first.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[\s-]/)[0] ?? "";
  if (!k) return "n";
  const known = GENDER[k];
  if (known) return known;
  if (MASC_E.has(k)) return "m";
  if (FEM_C.has(k)) return "f";
  if (/(a|ine|ette|elle|ie|enne|anne|ise|ee)$/.test(k) || (k.endsWith("e") && k.length > 3)) return "f";
  if (/(o|ien|ard|ert|ic|us|ent|on|in|is|el|aud|ois|y|as|an|ur|rc|am)$/.test(k)) return "m";
  return "n";
}
const HAIRS_BY: Record<Gender, readonly (string | null)[]> = {
  f: ["Hair_bun", "Hair_ponytail", "Hair_bob", "Hair_tied", "Hair_curly", "Hair_bob", "Hair_ponytail"],
  m: ["Hair_short", "Hair_mop", "Hair_messy", "Hair_curly", "Hair_short", null],
  n: ["Hair_short", "Hair_curly", "Hair_mop", "Hair_bob"],
};

function lookOf(seed: string, first = ""): Look {
  const cast = CAST[first] ?? CAST[seed];
  if (cast) return cast;
  const pick = <T,>(list: readonly T[], salt: string) => list[hash(`${seed}:${salt}`) % list.length]!;
  const gender = genderOf(first);
  const hair = pick(HAIRS_BY[gender], "hair");
  let hat: (typeof HATS)[number] = pick(HATS, "hat");
  // a bun or curls don't fit under a snug hat; a woman's hair stays visible: beret or straw hat only
  if ((hair === "Hair_bun" || hair === "Hair_curly") && hat !== "Hat_straw") hat = null;
  if (gender === "f" && (hat === "Hat_cap" || hat === "Hat_beanie")) hat = null;
  // beards for men only; a bald head gets one more often
  const beard = gender !== "m" ? null : hair === null ? pick(["Beard_full", "Beard_mustache", null] as const, "beard") : pick(BEARDS, "beard");
  // cat-eye frames for women; round or rectangular for everyone
  const glasses = pick(GLASSES, "glasses");
  const frames = glasses === "Glasses_cateye" && gender === "m" ? "Glasses_round" : glasses;
  return {
    pieces: new Set([hair, beard, hat, frames].filter((p): p is NonNullable<typeof p> => p !== null)),
    hair: pick(HAIR_COLORS, "haircolor"),
    skin: pick(SKINS, "skin"),
    frame: pick(FRAMES, "frame"),
    gender,
  };
}

const FURNITURE = [
  "table_medium",
  "table_medium_long",
  "table_low",
  "chair_A",
  "couch_pillows",
  "armchair_pillows",
  "cactus_medium_A",
  "cactus_small_B",
  "lamp_standing",
  "shelf_B_large_decorated",
  "rug_oval_A",
  "rug_rectangle_stripes_A",
  "rug_rectangle_A",
] as const;
type FurnitureName = (typeof FURNITURE)[number];

/** Fixed parts of the garden and the portal: the animated parts (water, swirl, light) stay in code. */
const PROPS = ["tree_oak", "tree_apple", "tree_pine", "bench", "lamppost", "fountain", "traverse"] as const;
type PropName = (typeof PROPS)[number];

interface Assets {
  furniture: Record<FurnitureName, THREE.Object3D>;
  mannequin: GLTF;
  props: Record<PropName, THREE.Object3D> | null;
}

let assetsPromise: Promise<Assets> | null = null;
function loadAssets(): Promise<Assets> {
  assetsPromise ??= (async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // packs are meshopt-compressed
    const [mannequin, ...models] = await Promise.all([
      loader.loadAsync(`${BASE}${PACK.character}`),
      ...FURNITURE.map((n) => loader.loadAsync(`${BASE}${PACK.furniture}${n}${PACK.ext}`)),
      ...(PACK.props ? PROPS.map((n) => loader.loadAsync(`${BASE}${PACK.props}${n}.glb`)) : []),
    ]);
    const shadows = (s: THREE.Object3D) =>
      s.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
      });
    const props = PACK.props
      ? (Object.fromEntries(PROPS.map((n, i) => [n, models[FURNITURE.length + i]!.scene])) as unknown as Record<PropName, THREE.Object3D>)
      : null;
    if (props) Object.values(props).forEach(shadows);
    const furniture = Object.fromEntries(
      FURNITURE.map((n, i) => {
        const s = models[i]!.scene;
        s.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
        });
        return [n, s];
      }),
    ) as unknown as Record<FurnitureName, THREE.Object3D>;
    // the models are shared by every engine and every rebuild: never disposed with the scene
    for (const s of [mannequin!.scene, ...Object.values(furniture), ...(props ? Object.values(props) : [])]) {
      for (const r of resourcesOf(s)) sharedRes.add(r);
    }
    return { furniture, mannequin: mannequin!, props };
  })();
  return assetsPromise;
}

// --- palette ---------------------------------------------------------------------------------

const PEOPLE = ["#eee8d5", "#93a1a1", "#e9c46a", "#8ecae6", "#f4a261", "#c3b1e1", "#a8dadc", "#f6bd60"];
const SCREEN: Record<AgentStatus, string> = {
  working: "#f2c14e",
  blocked: "#ff5a52",
  done: "#b5d334",
  idle: "#2c4a52",
  unknown: "#8a8fe0",
};
const toneOf = (c: Contact) => (c.pinned ? HUB_TONE : PEOPLE[hash(c.nameKey) % PEOPLE.length]!);

const WALK_SPEED = 2.4; // m/s
const TIMELAPSE = new URLSearchParams(location.search).has("timelapse");
const HEAD = PACK.head;

// --- objects ---------------------------------------------------------------------------------

interface Walker {
  id: string;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<Clip, THREE.AnimationAction>;
  current: Clip | null;
  target: Spot;
  path: THREE.Vector3[];
  /** Turned towards the camera during a dialogue. */
  face: number | null;
  bubbleEl: HTMLDivElement;
  /** Animation time not played yet (a building of a hamlet seen from afar plays one frame in three). */
  mixDt?: number;
}

interface AgentObj extends Walker {
  level: Level;
  tagEl: HTMLDivElement;
  tag: CSS2DObject;
  /** First names of the agents whose tags hide behind this one (see `declutterTags`). */
  crowd: string[];
  hit: THREE.Mesh;
  ring: THREE.Mesh;
  contact: Contact;
  /** Current idle spot, and when to move on. */
  idleSpot: IdleSpot | null;
  idleUntil: number;
  /** A short trip that overrides the usual spot: a stretch after a compaction, a visit to a piloted session. */
  errand: { spot: Spot; dur: number; until: number | null } | null;
  /** Last compaction seen, last visit made (orchestrators), when it started working. */
  lastCompact: string | null;
  tourAt: number;
  workingSince: number | null;
  missionStatus: string | null;
  prevStatus: AgentStatus | null;
}

interface InternObj extends Walker {
  parentId: string;
  sub: Subagent;
  /** Its desk in the basement's open space: global index, island (slot) and seat in the island. */
  desk: number;
  slot: number;
  seat: number;
  /** A mat in its agent's colour on the desk: who it works for. */
  mat: THREE.Mesh;
  tagEl: HTMLDivElement;
  tag: CSS2DObject;
  /** First names of the interns whose tags hide behind this one (see `declutterTags`). */
  crowd: string[];
  hit: THREE.Mesh;
  laptop: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; key: string } | undefined;
  leaving: boolean;
  /** 0..1 while coming out of the portal; set when stepping into it on the way out. */
  appear: number;
  vanish: number | null;
  /** On the way out: first to the agent who sent it, report in hand, then to the portal. */
  phase: "work" | "report" | "out";
  reportUntil: number | null;
  paper: THREE.Mesh;
}

interface Screen {
  mat: THREE.MeshStandardMaterial;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  key: string;
  /** The coffee in the mug: what's left of the context window. */
  coffee: THREE.Mesh;
}

/** Something worth a line in the lobby's register (and maybe a sound). */
export interface OfficeEvent {
  kind: "arrive" | "leave" | "report" | "done" | "blocked" | "compact" | "visit";
  id: string;
  text: string;
  at: number;
  /** The same line as a translation key and its variables (web/src/i18n.ts), for the register. */
  key?: string;
  vars?: Record<string, string | number>;
}

/** The icon of what an agent is doing, from its last tool ("Read · src/a.ts", "rédige"...). */
export function toolIcon(doing: string | null | undefined): string {
  if (!doing) return "";
  const [tool = "", rest = ""] = doing.split(" · ");
  if (doing === "rédige") return "💬";
  if (/^(Read|NotebookRead)$/.test(tool)) return "📖";
  if (/^(Grep|Glob|LS)$/.test(tool)) return "🔍";
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return "✏️";
  if (/^Web(Fetch|Search)$/.test(tool)) return "🌐";
  if (/^(Agent|Task)$/.test(tool)) return "🧑‍🎓";
  if (/^Todo/.test(tool)) return "📋";
  if (/^Skill$/.test(tool)) return "🧠";
  if (/^mcp__/.test(tool)) return "🔌";
  if (tool === "Bash") {
    if (/\b(test|tests|vitest|jest|pytest|spec|playwright|e2e)\b/i.test(rest)) return "🧪";
    if (/\b(git|commit|push|merge|rebase|glab|gh)\b/i.test(rest)) return "📦";
    if (/\b(npm|pnpm|yarn|build|install|tsc|lint)\b/i.test(rest)) return "🔧";
    return "⌨️";
  }
  return "⚙️";
}

function missionStatusOf(c: Contact): string | null {
  return c.mission?.fields.find(([k]) => /statut|status|état/i.test(k))?.[1] ?? null;
}

/** December (and up to Epiphany): the office dresses up. `?season=xmas|none` forces it. */
let seasonCache: { at: number; v: "xmas" | null } | null = null;
export function season(): "xmas" | null {
  if (seasonCache && performance.now() - seasonCache.at < 60_000) return seasonCache.v;
  seasonCache = { at: performance.now(), v: seasonNow() };
  return seasonCache.v;
}
function seasonNow(): "xmas" | null {
  const forced = new URLSearchParams(location.search).get("season");
  if (forced) return forced === "xmas" ? "xmas" : null;
  const d = new Date();
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6) ? "xmas" : null;
}

export interface OfficeCallbacks {
  onPick: (id: string) => void;
  onError: (msg: string) => void;
  /** Agents or interns were added or removed: bubble hosts changed. */
  onScene?: () => void;
  /** An intern came through the portal. */
  onArrival?: (first: string) => void;
  /** An intern is on the way out (passing the lobby). */
  onDeparture?: (first: string) => void;
  /** For the register and the sounds. */
  onEvent?: (e: OfficeEvent) => void;
  /** The online village (several buildings): the camera came close to a building, or back to all. */
  onApproach?: (siteId: string | null) => void;
}

/** A building of the online village (one machine), for `setVillage`. */
export interface VillageSite {
  id: string;
  /** The name on its signs. */
  brand: string;
  contacts: Contact[];
  /** Its sign above the island, seen from afar (already in the reader's language). */
  title: string;
  line: string;
  /** Who waits for an answer there, said apart (in red), or "". */
  alert: string;
  /** Accessible name of the sign's button (« S'approcher de … »). */
  enter: string;
}

export type { BoardRow };

export interface Talker {
  id: string;
  el: HTMLDivElement;
  kind: "chief" | "worker" | "intern" | "host";
  first: string;
  status: AgentStatus | "intern";
  where: Level;
}

/** Wraps text on a canvas, at most `max` lines. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = w;
      if (lines.length === max) break;
    } else line = next;
  }
  if (lines.length < max && line) lines.push(line);
  if (lines.length === max && words.join(" ").length > lines.join(" ").length) lines[max - 1] = `${lines[max - 1]!.replace(/.{0,2}$/, "")}…`;
  return lines;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

const stepDelta = new THREE.Vector3();

function turnTowards(o: THREE.Object3D, angle: number, k: number) {
  let d = angle - o.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  o.rotation.y += d * Math.min(1, k);
}

/** Resources reused across rebuilds and engines (models, caches below): kept when a part of the scene is disposed. */
const sharedRes = new WeakSet<object>();

// Materials are shared by their parameters: hundreds of identical ones cost a lot of CPU per frame
// (each switch re-sends the lights). The few that get changed later are made apart (`own`).
const matCache = new Map<string, THREE.Material>();
function shared<T extends THREE.Material>(kind: string, params: object, make: () => T): T {
  if (Object.values(params).some((v) => v !== null && typeof v === "object")) return make();
  const key = `${kind}|${JSON.stringify(params)}`;
  let m = matCache.get(key) as T | undefined;
  if (!m) {
    m = make();
    matCache.set(key, m);
    sharedRes.add(m);
  }
  return m;
}
const mat = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  shared("std", { color, ...opts }, () => new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...opts }));
/** A material of its own, for one that changes later (grass, water, bulbs). */
const own = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...opts });

/** Polished surfaces (floors, counters): a clear coat that catches the light and the room. */
// (A plain standard material, glossier, with more of the environment: a real clear coat costs
// a second specular pass per light.)
const gloss = (color: string, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}) => {
  const { clearcoat = 0.6, clearcoatRoughness: _cr, roughness = 0.45, ...rest } = opts;
  void _cr;
  const params = { color, ...rest, roughness: roughness * (1 - clearcoat * 0.35), envMapIntensity: 0.8 + clearcoat * 0.5 };
  return shared("gloss", params, () => new THREE.MeshStandardMaterial(params));
};

/** A model's material in another tint, shared by every copy (so the copies merge, see mergeStatic). */
const tintCache = new Map<string, THREE.MeshStandardMaterial>();
function tinted(src: THREE.MeshStandardMaterial, tint: THREE.Color): THREE.MeshStandardMaterial {
  const key = `${src.uuid}|${tint.getHexString()}`;
  let m = tintCache.get(key);
  if (!m) {
    m = src.clone();
    m.color.multiply(tint);
    tintCache.set(key, m);
    sharedRes.add(m);
  }
  return m;
}

/** Boxes with softly rounded edges (less "voxel"), shared by size. Very thin ones stay sharp. */
const boxCache = new Map<string, THREE.BufferGeometry>();
function roundBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
  let g = boxCache.get(key);
  if (!g) {
    const min = Math.min(Math.abs(w), Math.abs(h), Math.abs(d));
    const r = Math.min(0.07, min * 0.32);
    // small boxes: one bevel step is enough (the normals are smoothed anyway)
    g = r < 0.012 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(Math.abs(w), Math.abs(h), Math.abs(d), min < 0.3 ? 1 : 2, r);
    boxCache.set(key, g);
    sharedRes.add(g);
  }
  return g;
}

// --- engine ----------------------------------------------------------------------------------

/** The hamlet's pool of lights for the building approached (see assignPool). */
const POOL = 16;
/** Lights for the buildings seen from afar: one each for up to six buildings. Every light costs every
 * pixel at night: 16 + 6 + the plaza's 2 keep the night as light as the Bureau's (measured). */
const FAR_SLOTS = 6;

/** Room over the hamlet's back row for the buildings' signs (they hang 11 m up, see buildHamlet). */
const SIGN_ROOM = 20;

/** The direction the camera looks from (the isometric view). */
const VIEW = new THREE.Vector3(1, 1.05, 1).normalize();

export class OfficeEngine {
  private container: HTMLElement;
  private cb: OfficeCallbacks;
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  /** What this engine draws in: the scene itself, or, for a building of a hamlet, its group in the hamlet's scene. */
  private scene: THREE.Object3D = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 600);
  private controls: OrbitControls;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private timer = new THREE.Timer(); // THREE.Clock is deprecated (a warning in the console)
  private raf = 0;
  private assets: Assets | null = null;
  private world: World | null = null;
  private stage = new THREE.Group();
  private agents = new Map<string, AgentObj>();
  private interns = new Map<string, InternObj>();
  /** The basement's desks, island by island (6 each): who sits there. */
  private bSeats: (string | null)[] = [];
  /** When the basement may shrink (empty rows for a while), or null. */
  private shrinkAt: number | null = null;
  private basementTimer: { at: number; id: ReturnType<typeof setTimeout> } | null = null;
  private screens = new Map<string, Screen>();
  private lamps: THREE.PointLight[] = [];
  /** Lights always on (the portal's, the Christmas tree's), but in a building of a hamlet seen from afar. */
  private otherLights: THREE.PointLight[] = [];
  /** A building of a hamlet seen from afar: the only lamps it lights at night (see buildStage). */
  private farLamps: THREE.PointLight[] = [];
  /** The ceiling lights among the lamps (a hamlet lights those first, see assignPool). */
  private ceiling = new Set<THREE.PointLight>();
  /** Someone works or waits in it (a building of a hamlet: its lights from afar). */
  private busy = false;
  private lampBulbs: THREE.MeshStandardMaterial[] = [];
  private grassMats: THREE.MeshStandardMaterial[] = [];
  private water: THREE.MeshStandardMaterial | null = null;
  private brand = DEFAULT_BRAND;
  private brandSigns: ((t: string, st?: string) => void)[] = [];
  /** Whiteboards of missions: the main HQ's (team null) and one per team building. */
  private boards: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; team: string | null }[] = [];
  private boardRows: BoardRow[] = [];
  private contacts: Contact[] = [];
  private selected: string | null = null;
  private hover: string | null = null;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private down: { x: number; y: number } | null = null;
  private resizeObserver: ResizeObserver;
  private fitted = false;
  private moved = false;
  private disposed = false;
  private lastSky = -Infinity;
  private lastShadow = -Infinity;
  private internsReady = false;
  private basementRows = 1;
  private tween: {
    t: number;
    dur: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromZoom: number;
    toZoom: number;
    done?: () => void;
  } | null = null;
  private dialogue: { id: string; saved: { pos: THREE.Vector3; target: THREE.Vector3; zoom: number; half: number; focus: string | null } } | null = null;
  private links = new Map<string, THREE.Line>();
  private curve = new THREE.QuadraticBezierCurve3();

  // --- HAM-33: the online village's hamlet ---------------------------------------------------
  // With several buildings, this engine draws the island, the plaza and Paulette, and one child
  // engine per building draws that building exactly as the Bureau does, in its own group, with this
  // engine's renderer, camera and sky. A child has `parent`; the hamlet's engine has `hamlet`.
  private parent: OfficeEngine | null = null;
  private siteId = "";
  /** Its point lights are on (the building approached; the Bureau's always). */
  private lit = true;
  private sites = new Map<string, OfficeEngine>();
  /** The hamlet's lights for the building approached: always as many, moved onto its lamps. */
  private pool: { light: THREE.PointLight; src: THREE.PointLight | null }[] = [];
  /** One light per building, seen from afar: FAR_SLOTS of them whatever the number of buildings. */
  private farPool: { light: THREE.PointLight; src: THREE.PointLight | null }[] = [];
  private hamlet: {
    layout: HamletLayout | null;
    list: VillageSite[];
    focus: string | null;
    /** The frame of the whole island and of each building: centre and half height (camera.top at zoom 1). */
    all: { target: THREE.Vector3; half: number } | null;
    labels: Map<string, CSS2DObject>;
    boxes: THREE.Mesh[];
    lastZoom: number;
  } | null = null;
  private get top(): OfficeEngine {
    return this.parent ?? this;
  }
  /** The engines that hold agents: the buildings of the hamlet, or this one. */
  private siteList(): OfficeEngine[] {
    return this.hamlet ? [...this.sites.values()] : [this];
  }

  constructor(container: HTMLElement, cb: OfficeCallbacks, parent?: OfficeEngine) {
    this.container = container;
    this.cb = cb;
    if (parent) {
      // a building of a hamlet: everything shared comes from the hamlet's engine
      this.parent = parent;
      this.renderer = parent.renderer;
      this.labels = parent.labels;
      this.camera = parent.camera;
      this.controls = parent.controls;
      this.sun = parent.sun;
      this.hemi = parent.hemi;
      this.resizeObserver = parent.resizeObserver;
      this.scene = new THREE.Group();
      this.scene.add(this.stage);
      // placed by the hamlet (layoutSites), otherwise still: see mergeStatic
      this.scene.matrixAutoUpdate = false;
      this.stage.matrixAutoUpdate = false;
      parent.scene.add(this.scene);
      loadAssets()
        .then((a) => {
          if (this.disposed) return;
          this.assets = a;
          this.sync();
        })
        .catch(() => {}); // the hamlet's engine says it
      return;
    }
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // shadows move slowly (people walking, the sun): no need to redraw them every frame
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "o3-labels";
    container.appendChild(this.labels.domElement);

    this.camera.position.set(40, 40, 40);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.minPolarAngle = 0.35;
    this.controls.maxPolarAngle = 1.3;
    this.controls.minZoom = 0.35;
    this.controls.maxZoom = 6;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("start", () => (this.moved = true));

    this.hemi = new THREE.HemisphereLight("#fdf6e3", "#2d5a2a", 1.2);
    this.sun = new THREE.DirectionalLight("#fff3d6", 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.stage);
    // The scene and the stage never move: three.js would otherwise recompute every matrix under them
    // every frame. What moves (people, the portal, the lights' target) updates itself (mergeStatic).
    this.scene.matrixAutoUpdate = false;
    this.stage.matrixAutoUpdate = false;
    // a soft studio environment: reflections on floors, glass, screens and polished furniture
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    (this.scene as THREE.Scene).environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerleave", this.onLeave);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    loadAssets()
      .then((a) => {
        if (this.disposed) return;
        this.assets = a;
        this.sync();
      })
      .catch((e) => cb.onError(tr("scene.modelsMissing", { error: (e as Error).message })));
    this.loop();
  }

  // --- public API ------------------------------------------------------------------------------

  setData(contacts: Contact[], selected: string | null) {
    if (this.hamlet) this.leaveHamlet();
    this.contacts = contacts;
    this.selected = selected;
    this.sync();
  }

  /**
   * HAM-33, the online village: one building per machine. A single one is drawn alone, exactly as
   * the Bureau draws it (setData). Several stand side by side on one island (hamlet.ts), each drawn
   * by its own engine, around a plaza with Paulette and `name` on her stand. From afar, a sign over
   * each building; zooming in on one, or clicking it, comes close to it (onApproach); zooming out of
   * it goes back to all of them.
   */
  setVillage(list: VillageSite[], name: string) {
    if (list.length <= 1) {
      if (list[0]) this.setBrand(list[0].brand);
      this.setData(list[0]?.contacts ?? [], null);
      return;
    }
    if (!this.hamlet) this.enterHamlet();
    const h = this.hamlet!;
    h.list = list;
    this.setBrand(name);
    const ids = new Set(list.map((s) => s.id));
    let changed = false;
    for (const [id, e] of this.sites) {
      if (ids.has(id)) continue;
      e.dispose();
      this.sites.delete(id);
      changed = true;
    }
    if (h.focus && !ids.has(h.focus)) this.setFocus(null);
    for (const s of list) {
      let e = this.sites.get(s.id);
      if (!e) {
        e = new OfficeEngine(this.container, this.cb, this);
        e.siteId = s.id;
        e.lit = false;
        this.sites.set(s.id, e);
        changed = true;
      }
      e.setBrand(s.brand);
      // the same list as before (another building published): nothing to do for this one
      if (e.contacts === s.contacts && e.world) continue;
      e.contacts = s.contacts;
      e.sync();
    }
    this.layoutSites();
    this.paintSiteLabels();
    if (changed) this.cb.onScene?.();
  }

  /** The building the camera is close to (online village with several buildings), or null. */
  approached(): string | null {
    return this.hamlet?.focus ?? null;
  }

  /**
   * Glides close to a building of the hamlet (its cut-away view, as in the Bureau), or back to all of
   * them (null). `glide` false: at once (another village was just entered).
   */
  approach(id: string | null, glide = true) {
    const h = this.hamlet;
    if (!h?.layout || !h.all) return;
    if (id !== null && !this.sites.has(id)) id = null;
    if (this.dialogue) this.exitDialogue();
    const f = id ? this.siteFrame(id) : h.all;
    if (!f) return;
    this.setFocus(id);
    this.moved = false;
    if (!glide) {
      this.tween = null; // (a dialogue's way back included: what it would restore is the camera)
      this.controls.enabled = true;
      this.recenter();
      return;
    }
    // (a dialogue was open: its own way back, replaced here, would have given the controls back)
    this.startTween(f.target.clone().addScaledVector(VIEW, 90), f.target.clone(), this.camera.top / f.half, 0.8, () => {
      this.setBase(f.half);
      h.lastZoom = this.camera.zoom;
      this.controls.enabled = true;
    });
  }

  /**
   * The name on the main building's signs (above the reception desk, "accueil" under it, and over
   * the garden door), 1 to 40 characters: the text shrinks to fit. Kept across rebuilds.
   */
  setBrand(text: string) {
    const t = text.trim().slice(0, 40) || DEFAULT_BRAND;
    if (t === this.brand) return;
    this.brand = t;
    this.brandSigns[0]?.(t, tr("scene.reception"));
    this.brandSigns[1]?.(t, "");
  }

  setBoard(rows: BoardRow[]) {
    this.boardRows = rows;
    this.drawBoard();
  }

  bubbleHost(id: string): HTMLDivElement | null {
    return this.findAgent(id)?.a.bubbleEl ?? null;
  }

  /** Everyone who can say something: agents and interns, with where they are. */
  talkers(): Talker[] {
    const out: Talker[] = [];
    for (const e of this.siteList()) {
      for (const a of e.agents.values()) {
        out.push({ id: a.id, el: a.bubbleEl, kind: a.contact.pinned ? "chief" : "worker", first: a.contact.first, status: a.contact.status, where: a.target.level });
      }
      for (const i of e.interns.values()) {
        if (!i.leaving) out.push({ id: i.id, el: i.bubbleEl, kind: "intern", first: i.sub.first, status: "intern", where: "B" });
      }
    }
    if (this.host) out.push({ id: "host", el: this.host.bubbleEl, kind: "host", first: "Paulette", status: "idle", where: "G0" });
    return out;
  }

  /** Frames the whole island (online village: the building approached, or every building). */
  recenter() {
    const h = this.hamlet;
    if (h) {
      if (!h.layout) return;
      this.moved = false;
      h.all = this.framing(h.layout.island, 0, h.layout.rows.at(-1)!, SIGN_ROOM);
      const f = (h.focus && this.siteFrame(h.focus)) || h.all;
      this.applyFraming(f);
      h.lastZoom = this.camera.zoom;
      return;
    }
    const w = this.world;
    if (!w) return;
    this.moved = false;
    this.applyFraming(this.framing(w.island, 0, 0));
  }

  /**
   * The view that holds a rectangle of ground seen from the usual angle: its centre and half height.
   * `yFront`, `yBack`: the ground's height at its front and back edges (rows climb in a hamlet).
   */
  private framing(i: Rect, yFront: number, yBack: number, headroom = 8): { target: THREE.Vector3; half: number } {
    const center = new THREE.Vector3(i.x + i.w / 2, 0, i.z + i.d / 2);
    const cam = new THREE.Camera();
    cam.position.copy(center).addScaledVector(VIEW, 90);
    cam.lookAt(center);
    cam.updateMatrixWorld();
    const view = cam.matrixWorldInverse;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y, z] of [
      [i.x, yBack, i.z], [i.x + i.w, yBack, i.z], [i.x, yFront, i.z + i.d], [i.x + i.w, yFront, i.z + i.d],
      [i.x, yFront - 7, i.z + i.d], [i.x + i.w, yFront - 7, i.z + i.d], [i.x, yBack + headroom, i.z],
    ] as const) {
      const p = new THREE.Vector3(x, y, z).applyMatrix4(view);
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    const { clientWidth: cw, clientHeight: ch } = this.container;
    const aspect = cw / Math.max(1, ch);
    const half = Math.max((x1 - x0) / aspect, y1 - y0) * 0.52;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion).multiplyScalar((y0 + y1) / 2);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion).multiplyScalar((x0 + x1) / 2);
    return { target: center.add(up).add(right), half };
  }

  private applyFraming(f: { target: THREE.Vector3; half: number }) {
    this.controls.target.copy(f.target);
    this.camera.position.copy(f.target).addScaledVector(VIEW, 90);
    this.camera.zoom = 1;
    this.camera.lookAt(f.target);
    this.setFrustum(f.half);
    this.controls.update();
  }

  private setFrustum(half: number) {
    const { clientWidth: cw, clientHeight: ch } = this.container;
    const aspect = cw / Math.max(1, ch);
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.updateProjectionMatrix();
  }

  /** Changes the frame's size at zoom 1 without changing what is seen (the zoom makes up for it). */
  private setBase(half: number) {
    this.camera.zoom *= half / (this.camera.top || half);
    this.setFrustum(half);
  }

  zoomBy(f: number) {
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * f, this.controls.minZoom, this.controls.maxZoom);
    this.camera.updateProjectionMatrix();
  }

  /** Zoomed out as far as it goes (the online village then goes back to its map of villages). */
  atMinZoom(): boolean {
    return this.camera.zoom <= this.controls.minZoom * 1.02;
  }

  /** Stops drawing while something else covers the view (the online village's map); resumes as it was. */
  pause(on: boolean) {
    if (on === this.paused || this.disposed) return;
    this.paused = on;
    cancelAnimationFrame(this.raf);
    if (!on) this.loop();
  }
  private paused = false;

  /** An agent and the engine that draws it (the building it lives in, in a hamlet). */
  private findAgent(id: string): { e: OfficeEngine; a: AgentObj } | null {
    for (const e of this.siteList()) {
      const a = e.agents.get(id);
      if (a) return { e, a };
    }
    return null;
  }

  /** Glides the camera to an agent, without changing the angle. */
  focusOn(id: string) {
    const f = this.findAgent(id);
    if (!f) return;
    if (this.hamlet && f.e.siteId !== this.hamlet.focus) this.nearSite(f.e.siteId);
    this.moved = true;
    const to = f.a.root.getWorldPosition(new THREE.Vector3());
    to.y += 1;
    const delta = to.clone().sub(this.controls.target);
    this.startTween(this.camera.position.clone().add(delta), to, Math.max(this.camera.zoom, 2.2), 0.9);
  }

  /** Flies to an agent and lights its name for a few seconds (the "/" search). */
  peek(id: string) {
    this.focusOn(id);
    this.setHover(id);
    clearTimeout(this.peekTimer);
    this.peekTimer = setTimeout(() => this.hover === id && this.setHover(null), 3500);
  }
  private peekTimer: ReturnType<typeof setTimeout> | undefined;

  /** Delayed callbacks (greetings, applause), cancelled with the engine. */
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private later(fn: () => void, ms: number) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  /** RPG-style dialogue: the camera comes down in front of the agent, who turns to face it. */
  enterDialogue(id: string) {
    const f = this.findAgent(id);
    if (!f || this.dialogue?.id === id) return;
    const a = f.a;
    if (!this.dialogue) this.dialogue = { id, saved: { pos: this.camera.position.clone(), target: this.controls.target.clone(), zoom: this.camera.zoom, half: this.camera.top, focus: this.hamlet?.focus ?? null } };
    else this.dialogue.id = id;
    // in a hamlet, the agent's building becomes the one approached (its frame: the Bureau's zooms)
    if (this.hamlet && f.e.siteId !== this.hamlet.focus) this.nearSite(f.e.siteId);
    for (const e of this.siteList()) for (const o of e.agents.values()) o.face = null;
    this.moved = true;
    this.controls.enabled = false;
    const dir = this.camera.position.clone().sub(this.controls.target);
    const az = Math.atan2(dir.x, dir.z);
    const polar = 1.28; // radians from the vertical: almost a front view
    const zoom = 5;
    const head = a.root.getWorldPosition(new THREE.Vector3());
    head.y += 1.25;
    const front = new THREE.Vector3(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az));
    // the dialogue box covers the bottom of the view: put the agent in its upper half
    const up = new THREE.Vector3(0, 1, 0).sub(front.clone().multiplyScalar(front.y)).normalize();
    const target = head.clone().addScaledVector(up, -((this.camera.top - this.camera.bottom) / zoom) * 0.2);
    this.startTween(target.clone().addScaledVector(front, 80), target, zoom, 1.0);
    a.face = az;
    this.container.dataset.dialogue = "1";
    this.refreshTags();
  }

  exitDialogue() {
    const d = this.dialogue;
    if (!d) return;
    this.dialogue = null;
    for (const e of this.siteList()) for (const o of e.agents.values()) o.face = null;
    // back to where the camera was, in the frame it had (a hamlet: from afar, or near another building)
    const s = d.saved;
    this.startTween(s.pos, s.target, s.zoom * (this.camera.top / s.half), 0.8, () => {
      this.controls.enabled = true;
      if (this.hamlet && s.focus !== this.hamlet.focus) {
        this.setFocus(s.focus);
        this.setBase(s.half);
        this.hamlet.lastZoom = this.camera.zoom;
      }
    });
    delete this.container.dataset.dialogue;
    this.refreshTags();
  }

  setTv(on: boolean) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.3;
    if (on) {
      this.exitDialogue();
      this.recenter();
    }
  }

  dispose() {
    if (this.basementTimer) clearTimeout(this.basementTimer.id);
    this.basementTimer = null;
    this.disposed = true;
    clearTimeout(this.peekTimer);
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    if (this.parent) {
      // a building of a hamlet: only what it drew (the renderer and the camera are the hamlet's)
      this.scene.removeFromParent();
      this.scene.traverse((o) => {
        if (o instanceof CSS2DObject) o.element.remove();
      });
      disposeTree(this.scene, this.keep);
      return;
    }
    for (const e of this.sites.values()) e.dispose();
    this.sites.clear();
    cancelAnimationFrame(this.raf);
    this.timer.dispose();
    this.resizeObserver.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.onDown);
    el.removeEventListener("pointerup", this.onUp);
    el.removeEventListener("pointermove", this.onMove);
    el.removeEventListener("pointerleave", this.onLeave);
    this.controls.dispose();
    disposeTree(this.scene, this.keep);
    (this.scene as THREE.Scene).environment?.dispose();
    this.renderer.dispose();
    el.remove();
    this.labels.domElement.remove();
  }

  // --- the hamlet (HAM-33) -----------------------------------------------------------------------

  private enterHamlet() {
    // the single building goes: its stage, its people, Paulette at its desk
    this.clearStage();
    for (const a of this.agents.values()) {
      this.scene.remove(a.root);
      this.disposeWalker(a);
      a.tagEl.remove();
      a.bubbleEl.remove();
    }
    this.agents.clear();
    this.removeHost();
    this.world = null;
    this.contacts = [];
    this.fitted = false;
    this.hamlet = { layout: null, list: [], focus: null, all: null, labels: new Map(), boxes: [], lastZoom: 1 };
    // from afar: the wheel zooms where it points (on a building, to come close to it)
    this.controls.zoomToCursor = true;
    this.controls.minZoom = 0.55;
    this.container.dataset.far = "1";
    const slot = () => {
      const light = new THREE.PointLight("#fff1d6", 0, 9, 1.3);
      light.visible = false;
      this.scene.add(light);
      return { light, src: null };
    };
    this.pool = Array.from({ length: POOL }, slot);
    this.farPool = Array.from({ length: FAR_SLOTS }, slot);
    this.lastSky = -Infinity;
  }

  /**
   * Moves the pools of lights onto the lamps they stand for: one per building (from afar, in the
   * order of the layout; past FAR_SLOTS buildings, the last ones have none), and the others of the
   * building approached: what glows by day too (the portal, the Christmas tree), then the ceiling
   * lights, then the lamp posts.
   */
  private assignPool() {
    const h = this.hamlet;
    if (!h) return;
    const put = (pool: typeof this.pool, srcs: THREE.PointLight[]) =>
      pool.forEach((p, k) => {
        const src = srcs[k] ?? null;
        p.src = src;
        if (!src) return;
        src.getWorldPosition(p.light.position);
        p.light.color.copy(src.color);
        p.light.distance = src.distance;
        p.light.decay = src.decay;
      });
    const order = h.layout?.sites.map((p) => this.sites.get(p.id)).filter((e): e is OfficeEngine => !!e) ?? [];
    put(this.farPool, order.flatMap((e) => e.farLamps));
    const e = h.focus ? this.sites.get(h.focus) : undefined;
    const rest = e ? e.lamps.filter((l) => !e.farLamps.includes(l)) : [];
    put(this.pool, e ? [...e.otherLights, ...rest.filter((l) => e.ceiling.has(l)), ...rest.filter((l) => !e.ceiling.has(l))] : []);
  }

  private leaveHamlet() {
    if (this.hamlet?.focus) this.cb.onApproach?.(null);
    // the flakes and the drops fell over the whole island: the single building makes its own
    for (const fx of [this.snow, this.rain]) {
      if (!fx) continue;
      this.scene.remove(fx);
      disposeTree(fx, this.keep);
    }
    this.snow = this.rain = null;
    for (const e of this.sites.values()) e.dispose();
    this.sites.clear();
    this.clearStage();
    this.removeHost();
    for (const p of [...this.pool, ...this.farPool]) {
      this.scene.remove(p.light);
      p.light.dispose();
    }
    this.pool = [];
    this.farPool = [];
    this.hamlet = null;
    this.world = null;
    this.fitted = false;
    this.lit = true;
    this.controls.zoomToCursor = false;
    this.controls.minZoom = 0.35;
    this.controls.maxZoom = 6;
    delete this.container.dataset.far;
  }

  /** A building's frame (see `framing`), in the hamlet. */
  private siteFrame(id: string): { target: THREE.Vector3; half: number } | null {
    const p = this.hamlet?.layout?.sites.find((s) => s.id === id);
    return p ? this.framing(p.island, p.offset.y, p.offset.y) : null;
  }

  /** The building approached changes: its lights, the shadows, the zoom's range, the signs. */
  private setFocus(id: string | null) {
    const h = this.hamlet!;
    if (h.focus === id) return;
    h.focus = id;
    for (const [sid, e] of this.sites) {
      e.lit = sid === id;
      e.lastSky = -Infinity;
      e.castShadows();
    }
    this.controls.zoomToCursor = id === null;
    this.controls.minZoom = id === null ? 0.55 : 0.5;
    this.controls.maxZoom = id === null ? 6 * ((h.all?.half ?? 1) / Math.max(1, this.nearHalf())) : 6;
    this.fitSun();
    this.assignPool();
    this.lastSky = -Infinity;
    // from afar, the page shows only what matters at that size (village.css: who waits, the signs)
    if (id) delete this.container.dataset.far;
    else this.container.dataset.far = "1";
    // the signs over the buildings are for afar
    for (const l of h.labels.values()) l.visible = id === null;
    this.cb.onApproach?.(id);
  }

  /**
   * A building of a hamlet seen from afar casts no shadows (the shadow map is drawn again several
   * times a second, every caster of every building with it); the one approached casts its own.
   */
  private castShadows() {
    const on = this.lit;
    if (on === this.casting && !this.castDirty) return;
    this.casting = on;
    this.castDirty = false;
    this.scene.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      o.userData.cast ??= o.castShadow;
      o.castShadow = on && o.userData.cast;
    });
  }
  private casting = true;
  private castDirty = true;

  /** Becomes close to a building at once, the view unchanged (before a dialogue or a flight to an agent). */
  private nearSite(id: string) {
    const f = this.siteFrame(id);
    if (!f) return;
    this.setFocus(id);
    this.setBase(f.half);
  }

  /** The smallest building's half frame: how far one may zoom from afar. */
  private nearHalf(): number {
    const halves = [...this.sites.keys()].map((id) => this.siteFrame(id)?.half ?? Infinity);
    return Math.min(...halves);
  }

  /** Places the buildings (once each has its world), then builds the island around them. */
  private layoutSites() {
    const h = this.hamlet;
    if (!h || !this.assets) return;
    const engines = h.list.map((s) => this.sites.get(s.id)!);
    if (engines.some((e) => !e.world)) return;
    const layout = layoutHamlet(engines.map((e) => siteShape(e.siteId, e.world!)));
    if (h.layout?.key === layout.key) return;
    h.layout = layout;
    for (const p of layout.sites) {
      const g = this.sites.get(p.id)?.scene;
      g?.position.copy(p.offset);
      g?.updateMatrix();
      // now, the whole building: its still parts compute their matrices only when told to
      g?.updateMatrixWorld(true);
    }
    this.buildHamlet();
    this.assignPool();
    h.all = this.framing(layout.island, 0, layout.rows.at(-1)!, SIGN_ROOM);
    if (h.focus === null) this.controls.maxZoom = 6 * (h.all.half / Math.max(1, this.nearHalf()));
    if (!this.fitted || !this.moved) {
      this.fitted = true;
      if (!this.dialogue && !this.tween) this.recenter();
    }
  }

  private paintSiteLabels() {
    const h = this.hamlet;
    if (!h) return;
    for (const s of h.list) {
      const el = h.labels.get(s.id)?.element as HTMLButtonElement | undefined;
      if (!el) continue;
      if (el.dataset.title !== s.title) {
        el.dataset.title = s.title;
        el.replaceChildren();
        const b = document.createElement("b");
        b.textContent = s.title;
        el.append(b, document.createElement("span"), document.createElement("em"));
      }
      (el.children[1] as HTMLElement).textContent = s.line;
      const alert = el.children[2] as HTMLElement;
      alert.textContent = s.alert;
      alert.hidden = !s.alert;
      el.setAttribute("aria-label", [s.enter, s.line, s.alert].filter(Boolean).join(". "));
    }
  }

  /**
   * The hamlet's own stage: the island (grass, earth, rock) with a hole for each building's basement,
   * the plaza and the lanes, the stairs and paths between levels, lanterns and trees, Paulette's stand,
   * the big tree; an invisible box over each building (to point at it) and its sign.
   */
  private buildHamlet() {
    const h = this.hamlet!;
    const l = h.layout!;
    const { furniture } = this.assets!;
    this.clearStage();
    h.labels.clear();
    h.boxes = [];
    for (const fx of [this.snow, this.rain]) {
      if (!fx) continue;
      this.scene.remove(fx);
      disposeTree(fx, this.keep);
    }
    this.snow = this.rain = null;
    const S = this.stage;
    // plain boxes for the ground: rounded edges would draw a groove wherever two blocks meet
    const block = (x: number, y0: number, z: number, w: number, y1: number, d: number, m: THREE.Material) => {
      if (w < 0.01 || d < 0.01 || y1 - y0 < 0.01) return;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, y1 - y0, d), m);
      mesh.position.set(x + w / 2, (y0 + y1) / 2, z + d / 2);
      mesh.receiveShadow = true;
      S.add(mesh);
    };
    const grass = own("#5f9e43", { roughness: 1 });
    this.grassMats.push(grass);
    const earth = mat("#6b4a2f", { roughness: 1 });
    const BOTTOM = LEVEL_Y.B - 0.3;
    for (const g of l.ground) {
      if (g.bare) block(g.x, BOTTOM, g.z, g.w, g.top, g.d, earth);
      else {
        block(g.x, g.top - 0.4, g.z, g.w, g.top, g.d, grass);
        block(g.x, BOTTOM, g.z, g.w, g.top - 0.4, g.d, earth);
      }
    }
    // the rock under the island, as under a building
    const isl = l.island;
    for (const [inset, y0, y1, color] of [[0, -6.5, BOTTOM, "#6b4a2f"], [3, -9.5, -6.5, "#5a3d26"], [8, -11.5, -9.5, "#4d3420"]] as const) {
      if (isl.w > 2 * inset && isl.d > 2 * inset) block(isl.x + inset, y0, isl.z + inset, isl.w - 2 * inset, y1, isl.d - 2 * inset, mat(color, { roughness: 1 }));
    }
    // a stone wall on each terrace's face, a coping on top: the rows are walled gardens
    const stone = mat("#b9b2a0", { roughness: 0.95 });
    const coping = mat("#a39b88", { roughness: 0.95 });
    for (const g of l.ground) {
      if (g.bare || g.top <= 0) continue;
      // only the fronts that look down on a lower level (the plaza, a lane, a basement's cut)
      const front = g.z + g.d;
      const lower = l.ground.filter((o) => !o.bare && o.top < g.top - 0.01 && Math.abs(o.z - front) < 0.01 && o.x < g.x + g.w && o.x + o.w > g.x);
      if (!lower.length) continue;
      const below = Math.min(...lower.map((o) => o.top));
      block(g.x, below, front, g.w, g.top - 0.05, 0.12, stone);
      block(g.x, g.top - 0.05, front - 0.1, g.w, g.top + 0.12, 0.3, coping);
    }
    // stairs between levels: stone steps
    const step = mat("#cdbf9f", { roughness: 0.9 });
    for (const st of l.stairs) {
      const n = Math.round((st.y1 - st.y0) / 0.3);
      for (let k = 0; k < n; k++) {
        const z0 = st.z + (STAIR_RUN * (n - k - 1)) / n;
        block(st.x, st.y0 - 0.1, z0, st.w, st.y0 + ((k + 1) * (st.y1 - st.y0)) / n, STAIR_RUN / n, step);
      }
      // low walls on both sides
      for (const sx of [st.x - 0.25, st.x + st.w]) {
        for (let k = 0; k < n; k++) block(sx, st.y0 - 0.1, st.z + (STAIR_RUN * (n - k - 1)) / n, 0.25, st.y0 + ((k + 1) * (st.y1 - st.y0)) / n + 0.35, STAIR_RUN / n, stone);
      }
    }
    this.flagstones(l.paths);
    for (const t of l.trees) this.tree(t.pos, t.s, t.kind);
    for (const p of l.lanterns) this.lampPost(p, false);
    for (const b of l.benches) this.bench(b.pos.x, b.pos.y, b.pos.z, b.rot);

    // Paulette's stand: a counter, the register, a roof on four posts, the village's name
    const k = l.stand;
    const orange = gloss("#cb4b16", { roughness: 0.4 });
    const box = (x: number, y: number, z: number, bw: number, bh: number, bd: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(roundBox(bw, bh, bd), m);
      mesh.position.set(x + bw / 2, y + bh / 2, z + bd / 2);
      mesh.castShadow = mesh.receiveShadow = true;
      S.add(mesh);
    };
    box(k.x - 2.2, 0, k.z - 1.2, 4.4, 0.05, 3.2, gloss("#d9cdb0", { roughness: 0.5 }));
    box(k.x - 1.6, 0.05, k.z + 0.78, 3.2, 0.72, 0.6, orange);
    box(k.x - 1.6, 0.77, k.z + 0.78, 3.2, 0.04, 0.6, gloss("#fdf6e3", { roughness: 0.2, clearcoat: 1 }));
    const seat = furniture.chair_A.clone();
    seat.position.set(k.x, 0.05, k.z - 0.04);
    seat.scale.setScalar(0.78);
    S.add(seat);
    this.registerBook(k.x - 0.8, 0.82, k.z + 1.08);
    const wood = mat("#6b4a2f", { roughness: 0.85 });
    for (const [px, pz] of [[-2, -1], [2, -1], [-2, 1.8], [2, 1.8]] as const) box(k.x + px - 0.09, 0.05, k.z + pz - 0.09, 0.18, 2.75, 0.18, wood);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.3, 4, 1), mat("#b8441a", { roughness: 0.8 }));
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 0.82);
    roof.position.set(k.x, 3.45, k.z + 0.4);
    roof.castShadow = true;
    S.add(roof);
    this.brandSigns = [this.signboard(this.brand, tr("scene.reception"), k.x, 2.45, k.z + 1.9, 0, 3.4, 0.8).redraw];
    this.spawnHost(new THREE.Vector3(k.x, 0.08, k.z), 0);
    // two lamps by the stand that really light (the others glow: dozens of lights would cost too much)
    for (const dx of [-3, 3]) this.lampPost(new THREE.Vector3(k.x + dx, 0, k.z + 2.6));

    // the plaza's big tree: a fir, decorated in December
    const xmas = season() === "xmas";
    this.xmasBulbs = [];
    this.tree(l.bigTree, xmas ? 2.3 : 2.0, xmas ? 2 : 0);
    if (xmas) {
      const palette = ["#ff4d4d", "#ffd54a", "#4dd2ff", "#7dff7a", "#ff8cf0"];
      for (let i = 0; i < 60; i++) {
        const f = i / 60;
        const r = (1 - f) * 2.9 + 0.3;
        const a = i * 2.1;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), this.bulbMat(i % palette.length, palette));
        bulb.position.set(l.bigTree.x + Math.cos(a) * r, 2.6 + f * 5.2, l.bigTree.z + Math.sin(a) * r);
        S.add(bulb);
      }
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.32), new THREE.MeshStandardMaterial({ color: "#ffd54a", emissive: "#ffcf3a", emissiveIntensity: 2, metalness: 0.6, roughness: 0.3 }));
      star.position.set(l.bigTree.x, 8.4, l.bigTree.z);
      star.userData.dynamic = true;
      S.add(star);
    }

    // over each building: an invisible box to point at it, and its sign (from afar)
    for (const p of l.sites) {
      const e = this.sites.get(p.id);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(p.island.w, 14, p.island.d), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(p.island.x + p.island.w / 2, p.offset.y + 3, p.island.z + p.island.d / 2);
      hit.userData.id = `site:${p.id}`;
      S.add(hit);
      h.boxes.push(hit);
      const el = document.createElement("button");
      el.type = "button";
      el.className = "vl-isle o3-site";
      el.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.approach(p.id);
      });
      // the wheel over a sign zooms the view, as anywhere else (OrbitControls listens on the canvas only)
      el.addEventListener(
        "wheel",
        (ev) => {
          ev.preventDefault();
          this.renderer.domElement.dispatchEvent(new WheelEvent("wheel", ev));
        },
        { passive: false },
      );
      el.addEventListener("pointerenter", () => this.setHover(`site:${p.id}`));
      el.addEventListener("pointerleave", () => this.setHover(null));
      const sign = new CSS2DObject(el);
      const w = e?.world;
      // above the main building's roof
      sign.position.set(p.offset.x + (w ? w.W / 2 : 15), p.offset.y + 11, p.offset.z + (w ? -w.D1 / 2 + 2 : 0));
      sign.center.set(0.5, 1);
      sign.visible = h.focus === null;
      S.add(sign);
      h.labels.set(p.id, sign);
    }
    this.paintSiteLabels();
    this.mergeStatic();
    this.fitSun();
    this.lastSky = -Infinity;
  }

  /** Every frame, afar or near: zooming in on a building comes close to it, zooming out of it goes back. */
  private watchZoom() {
    const h = this.hamlet;
    if (!h?.layout || !h.all || this.tween || this.dialogue) return;
    const z = this.camera.zoom;
    const grew = z > h.lastZoom * 1.001;
    h.lastZoom = z;
    if (h.focus) {
      if (z < 0.62) this.approach(null);
      return;
    }
    if (!grew) return;
    const id = this.siteUnder(0, 0);
    const f = id ? this.siteFrame(id) : null;
    if (id && f && this.camera.top / z <= f.half * 1.35) this.approach(id);
  }

  /** The building under a point of the view (NDC), but the one approached. */
  private siteUnder(nx: number, ny: number): string | null {
    const h = this.hamlet;
    if (!h) return null;
    this.ndc.set(nx, ny);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObjects(h.boxes.filter((b) => b.userData.id !== `site:${h.focus}`), false)[0];
    return hit ? (hit.object.userData.id as string).slice(5) : null;
  }

  // --- data -> scene ---------------------------------------------------------------------------

  private sync() {
    if (!this.assets) return;
    if (this.hamlet) return this.layoutSites();
    const world = buildWorld(this.contacts, this.basementRows);
    const rebuilt = !this.world || world.key !== this.world.key;
    this.world = world;
    if (rebuilt) this.buildStage();

    const ids = new Set(this.contacts.map((c) => c.id));
    let changed = false;
    for (const [id, a] of this.agents) {
      if (ids.has(id)) continue;
      this.scene.remove(a.root);
      this.disposeWalker(a);
      a.tagEl.remove();
      a.bubbleEl.remove();
      this.agents.delete(id);
      changed = true;
    }
    const now = performance.now();
    for (const c of this.contacts) {
      let a = this.agents.get(c.id);
      const wasIdle = a ? isIdle(a.contact) : false;
      if (a) {
        a.contact = c;
        if (!rebuilt) this.noticeChanges(a, c);
      }
      if (!a) {
        a = this.spawn(c);
        changed = true;
      } else {
        const spot = this.spotFor(c, a, now, wasIdle);
        if (rebuilt) {
          a.root.position.copy(spot.pos);
          a.path = [];
          a.level = spot.level;
        } else if (a.target.pos.distanceTo(spot.pos) > 0.01) {
          a.path = route(world, { pos: a.root.position, level: a.level, via: a.path.length ? undefined : a.target.via }, spot);
          a.level = spot.level;
        }
        a.target = spot;
      }
      a.ring.visible = this.top.selected === c.id;
      this.updateTag(a);
      const screen = this.screens.get(c.id);
      if (screen) {
        const away = a.target.pos.distanceTo(this.deskSpot(c).pos) > 0.5;
        const lit = !away && (c.status === "working" || c.status === "blocked");
        this.drawScreen(screen, c, away);
        const ctx = c.meta?.context;
        const left = ctx && ctx.max > 0 ? THREE.MathUtils.clamp(1 - ctx.used / ctx.max, 0.02, 1) : 0.8;
        screen.coffee.scale.y = 0.1 * left;
        screen.coffee.position.y = 0.005 + 0.05 * left;
        screen.mat.emissiveIntensity = lit ? 1.6 : 0.7;
      }
    }
    this.syncInterns(rebuilt);
    if (changed) this.cb.onScene?.();
    // a building of a hamlet: the hamlet places it (its size may have changed)
    if (this.parent) {
      if (rebuilt) this.parent.assignPool();
      // new people, a new stage: their shadows follow the building's
      this.castDirty = true;
      this.castShadows();
      const busy = this.contacts.some((c) => c.status === "working" || c.status === "blocked");
      if (busy !== this.busy) {
        this.busy = busy;
        this.lastSky = -Infinity;
      }
      if (rebuilt) this.parent.layoutSites();
      return;
    }
    // Frame the island the first time, and after a rebuild unless you moved the camera.
    if (!this.fitted) {
      this.fitted = true;
      if (!this.moved && !this.dialogue) this.recenter();
    }
  }

  private deskSpot(c: Contact): Spot {
    const d = this.world!.desks.get(c.id);
    if (!d) return { pos: new THREE.Vector3(), level: "G0", rot: 0, anim: "Idle_Loop" };
    const seat = d.pos.clone().add(new THREE.Vector3(0, 0, d.facing * 0.78));
    return {
      pos: seat,
      level: d.level,
      rot: d.facing > 0 ? Math.PI : 0,
      anim: c.status === "working" ? "Sitting_Talking_Loop" : "Sitting_Idle_Loop",
      // islands: in and out by the aisle beside them
      via: d.aisleX === null ? undefined : [new THREE.Vector3(d.aisleX, seat.y, seat.z)],
    };
  }

  /** Standing in the aisle beside someone's desk, facing it (to talk, to stretch, to report). */
  private besideDesk(id: string, anim: Clip, side = 0): Spot | null {
    const desk = this.world!.desks.get(id);
    const c = this.agents.get(id)?.contact;
    if (!desk || !c) return null;
    const seatZ = this.deskSpot(c).pos.z;
    const x = (desk.aisleX ?? desk.pos.x + 0.95) + side;
    const z = seatZ + (side ? 0 : 0);
    return { pos: new THREE.Vector3(x, desk.pos.y, z), level: desk.level, rot: x < desk.pos.x ? Math.PI / 2 : -Math.PI / 2, anim, via: desk.aisleX === null ? undefined : [] };
  }

  /** Sends an agent on a short trip, then back to where it belongs. */
  private sendOnErrand(a: AgentObj, spot: Spot, dur: number) {
    a.errand = { spot, dur, until: null };
    a.path = route(this.world!, { pos: a.root.position, level: a.level, via: a.path.length ? undefined : a.target.via }, spot);
    a.level = spot.level;
    a.target = spot;
  }

  /** Notices what changed for an agent: a compaction, a finished mission, a question, a new order. */
  private noticeChanges(a: AgentObj, c: Contact) {
    const now = Date.now();
    const emit = (kind: OfficeEvent["kind"], text: string, key?: string, vars?: OfficeEvent["vars"]) => this.cb.onEvent?.({ kind, id: c.id, text, at: now, key, vars });
    // compaction: a stretch beside the desk
    const compacted = c.meta?.context?.compactedAt ?? null;
    if (compacted && compacted !== a.lastCompact) {
      a.lastCompact = compacted;
      if (now - Date.parse(compacted) < 60_000) {
        emit("compact", `${c.first} a compacté sa mémoire ♻`, "ev.compact", { first: c.first });
        const spot = this.besideDesk(c.id, "Idle_Loop");
        if (spot && !a.errand && !this.top.dialogue) this.sendOnErrand(a, spot, 4500);
      }
    }
    if (c.status === "blocked" && a.prevStatus !== "blocked") emit("blocked", `${c.first} attend une réponse`, "ev.blocked", { first: c.first });
    // a mission finished: confetti
    const ms = missionStatusOf(c);
    const finished = (x: string | null) => !!x && /termin|livr|merg|fini|done|clos|✅/i.test(x);
    const longRun = a.prevStatus === "working" && c.status !== "working" && c.status !== "blocked" && a.workingSince !== null && now - a.workingSince > 4 * 60_000 && c.control === "free" && !c.pinned;
    if ((finished(ms) && !finished(a.missionStatus) && a.missionStatus !== null) || longRun) {
      emit("done", finished(ms) ? `${c.first} a terminé sa mission 🎉` : `${c.first} a fini une grosse tâche 🎉`, finished(ms) ? "ev.doneMission" : "ev.doneTask", { first: c.first });
      this.celebrate(a);
    }
    a.missionStatus = ms;
    // a piloted session starts working: its orchestrator comes over to brief it
    if (c.status === "working" && a.prevStatus !== "working" && c.control === "piloted" && c.managerId) {
      const boss = this.agents.get(c.managerId);
      if (boss && !boss.errand && now - boss.tourAt > 45_000 && this.top.dialogue?.id !== boss.id && boss.target.level !== "OUT") {
        const spot = this.besideDesk(c.id, "Idle_Talking_Loop", 0.7);
        if (spot) {
          boss.tourAt = now;
          // faces the piloted agent
          spot.rot = spot.pos.x < (this.world!.desks.get(c.id)?.pos.x ?? 0) ? Math.PI / 2 : -Math.PI / 2;
          this.sendOnErrand(boss, spot, 4500);
          emit("visit", `${boss.contact.first} passe voir ${c.first}`, "ev.visit", { boss: boss.contact.first, first: c.first });
        }
      }
    }
    if (c.status === "working" && a.workingSince === null) a.workingSince = now;
    if (c.status !== "working") a.workingSince = null;
    a.prevStatus = c.status;
  }

  /** Where an agent should be now. Idle agents pick a spot and keep it a few minutes. */
  private spotFor(c: Contact, a: AgentObj | null, now: number, wasIdle: boolean): Spot {
    const desk = this.world!.desks.get(c.id);
    const atDesk = this.deskSpot(c);
    if (a?.errand) return a.errand.spot;
    if (!desk) return atDesk;
    if (c.status === "blocked") {
      // stands up in the aisle beside its desk
      const x = desk.aisleX ?? desk.pos.x + 0.95;
      const z = atDesk.pos.z;
      return { pos: new THREE.Vector3(x, desk.pos.y, z), level: desk.level, rot: x < desk.pos.x ? Math.PI / 2 : -Math.PI / 2, anim: "Idle_Talking_Loop", via: desk.aisleX === null ? undefined : [] };
    }
    if (!isIdle(c)) {
      if (a) a.idleSpot = null;
      return atDesk;
    }
    // Idle: keep the current spot until its time is up.
    if (a && wasIdle && now < a.idleUntil) return a.idleSpot ?? atDesk;
    const spot = this.pickIdle(c, a?.idleSpot ?? null);
    if (a) {
      a.idleSpot = spot;
      a.idleUntil = now + (90 + Math.random() * 180) * 1000;
    }
    return spot ?? atDesk;
  }

  private pickIdle(c: Contact, current: IdleSpot | null): IdleSpot | null {
    const w = this.world!;
    const taken = new Set([...this.agents.values()].filter((o) => o.contact.id !== c.id && o.idleSpot).map((o) => o.idleSpot!));
    const housed = c.pinned && !!c.team && w.teams.some((t) => t.team === c.team);
    const myHq = (s: IdleSpot) => s.kind === "hq" && (s.team ?? null) === (housed ? c.team : null);
    const pool = w.idle.filter((s) => (c.pinned ? myHq(s) : s.kind !== "hq") && !taken.has(s) && s !== current);
    // orchestrators: sometimes at the board, mostly at their desk
    if (c.pinned && (Math.random() < 0.55 || !pool.length)) return null;
    if (!pool.length) return current;
    return pool[Math.floor(Math.random() * pool.length)]!;
  }

  // --- figures --------------------------------------------------------------------------------

  private figure(tone: string, joints: string, scale = 1, seed = "", first = "", role: Role = "agent") {
    const { mannequin } = this.assets!;
    const body = SkeletonUtils.clone(mannequin.scene) as THREE.Group;
    body.scale.setScalar(scale);
    const look = lookOf(seed, first);
    const pieces = dress(look, role, seed);
    const tints: Record<string, string> = { M_Main: look.main ?? tone, M_Joints: joints, M_Hair: look.hair, M_Skin: look.skin };
    if (look.frame) tints.M_Frame = look.frame;
    // the pieces this one does not wear go: hidden, they would still cost a matrix each per frame
    const unworn: THREE.Object3D[] = [];
    body.traverse((o) => {
      if (PIECE.test(o.name) && !pieces.has(o.name)) unworn.push(o);
    });
    for (const o of unworn) o.removeFromParent();
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      const src = m.material as THREE.MeshStandardMaterial;
      const tint = tints[src.name];
      if (!tint) return; // shared, keeps its own colour
      const mt = src.clone();
      mt.color.set(tint);
      if (src.name === "M_Main" || src.name === "M_Joints") mt.roughness = 0.42;
      m.material = mt;
    });
    const root = new THREE.Group();
    root.add(body);
    const mixer = new THREE.AnimationMixer(body);
    const actions = new Map<Clip, THREE.AnimationAction>();
    for (const clip of mannequin.animations) actions.set(clip.name as Clip, mixer.clipAction(clip));
    actions.get("Walk_Loop")?.setEffectiveTimeScale(PACK.walkRate);
    const bubbleEl = document.createElement("div");
    bubbleEl.className = "o3-bubble-host";
    const bubble = new CSS2DObject(bubbleEl);
    bubble.position.set(0, HEAD * scale + 0.35, 0);
    bubble.center.set(0.5, 1);
    root.add(bubble);
    return { root, mixer, actions, bubbleEl };
  }

  private spawn(c: Contact): AgentObj {
    const { root, mixer, actions, bubbleEl } = this.figure(toneOf(c), "#3a4a50", 1, c.nameKey, c.first, c.pinned ? "mayor" : "agent");
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.95;
    hit.userData.id = c.id;
    root.add(hit);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.68, 40),
      new THREE.MeshBasicMaterial({ color: "#fdf6e3", transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    root.add(ring);
    const tagEl = document.createElement("div");
    tagEl.className = "o3-tag";
    this.pickable(tagEl, c.id);
    const tag = new CSS2DObject(tagEl);
    tag.position.set(0, HEAD + 0.35, 0);
    tag.center.set(0.5, 1);
    root.add(tag);
    this.scene.add(root);

    const a: AgentObj = {
      id: c.id,
      root,
      mixer,
      actions,
      current: null,
      target: this.deskSpot(c),
      path: [],
      face: null,
      bubbleEl,
      level: "G0",
      tagEl,
      tag,
      crowd: [],
      hit,
      ring,
      contact: c,
      idleSpot: null,
      idleUntil: 0,
      errand: null,
      lastCompact: c.meta?.context?.compactedAt ?? null,
      tourAt: 0,
      workingSince: c.status === "working" ? Date.now() : null,
      missionStatus: missionStatusOf(c),
      prevStatus: c.status,
    };
    // first placement: straight to where it should be
    a.target = this.spotFor(c, a, performance.now(), false);
    a.level = a.target.level;
    root.position.copy(a.target.pos);
    root.rotation.y = a.target.rot;
    this.agents.set(c.id, a);
    this.play(a, a.target.anim, 0);
    return a;
  }

  private play(a: Walker, clip: Clip, fade = 0.35) {
    if (a.current === clip) return;
    const next = a.actions.get(clip);
    if (!next) return;
    const prev = a.current ? a.actions.get(a.current) : undefined;
    next.reset().setEffectiveWeight(1).play();
    if (!prev) next.time = ((hash(a.id) % 1000) / 1000) * next.getClip().duration;
    if (prev && fade > 0) prev.crossFadeTo(next, fade, false);
    else prev?.stop();
    a.current = clip;
  }

  /** What a removed part of the scene may not dispose: the shared models and caches, the snow on the trees. */
  private keep = (r: object) => sharedRes.has(r) || r === this.treeSnow;

  /** Frees a figure leaving the scene: its animations, tinted materials, skeleton and hit box. */
  private disposeWalker(w: { root: THREE.Object3D; mixer: THREE.AnimationMixer }) {
    w.mixer.stopAllAction();
    w.mixer.uncacheRoot(w.mixer.getRoot());
    disposeTree(w.root, this.keep);
  }

  private refreshTags() {
    for (const e of this.top.siteList()) {
      for (const a of e.agents.values()) e.updateTag(a);
      for (const i of e.interns.values()) e.updateInternTag(i);
    }
  }

  private updateTag(a: AgentObj) {
    const c = a.contact;
    const top = this.top;
    const hot = top.hover === c.id || top.selected === c.id;
    const piloted = c.control !== "free" && !c.pinned;
    a.tagEl.dataset.status = c.status;
    a.tagEl.dataset.hot = hot ? "1" : "";
    a.tagEl.dataset.pinned = c.pinned ? "1" : "";
    a.tagEl.dataset.piloted = piloted ? "1" : "";
    a.tagEl.dataset.dim = top.dialogue && top.dialogue.id !== c.id ? "1" : "";
    const name = escapeHtml(c.first);
    const mission = top.hover === c.id && top.selected !== c.id ? `<span class="o3-mission">${escapeHtml(c.name.length > 40 ? `${c.name.slice(0, 39)}…` : c.name)}</span>` : "";
    const ctx = c.meta?.context;
    const pct = contextPct(ctx);
    let gauge = "";
    if (ctx && pct !== null) {
      const compacted = ctx.compactedAt && Date.now() - Date.parse(ctx.compactedAt) < 120_000;
      gauge = `<span class="o3-ctx" data-level="${contextLevel(pct)}" title="${tr("scene.ctx", { pct, used: Math.round(ctx.used / 1000), max: Math.round(ctx.max / 1000) })}"><i style="width:${pct}%"></i>${compacted ? "<b>♻</b>" : ""}</span>`;
    }
    const n = c.interns.filter((x) => !x.finished).length;
    const more = n ? `<b class="o3-more" title="${tr("scene.interns", { n })}">↓${n}</b>` : "";
    const pilot = piloted ? `<b class="o3-pilot" title="${tr("scene.piloted")}">◆</b>` : "";
    const icon = c.status === "working" ? toolIcon(c.meta?.doing) : c.status === "blocked" ? "❓" : "";
    const tool = icon ? `<span class="o3-tool" title="${escapeHtml(c.meta?.doing ?? "")}">${icon}</span>` : "";
    const crowd = a.crowd.length ? `<b class="o3-crowd">+${a.crowd.length}</b>` : "";
    const html = `${tool}<span class="o3-name"><i></i>${pilot}${name}${more}${crowd}</span>${gauge}${mission}`;
    if (a.tagEl.innerHTML !== html) {
      a.tagEl.innerHTML = html;
      top.tagSizes.delete(a.tagEl);
    }
    a.tagEl.title = `${c.first} · ${c.name}\n${STATUS_PHRASE[c.status]}${a.crowd.length ? `\n${tr("scene.internsAlso", { names: a.crowd.join(", ") })}` : ""}`;
  }

  // --- the stage -------------------------------------------------------------------------------

  /** Empties the stage (and the basement's interns) before building it again. */
  private clearStage() {
    for (const child of [...this.stage.children]) {
      this.stage.remove(child);
      disposeTree(child, this.keep);
      child.traverse((o) => {
        if (o instanceof CSS2DObject) o.element.remove();
      });
    }
    for (const key of [...this.interns.keys()]) this.removeIntern(key);
    this.screens.clear();
    this.lamps = [];
    this.ceiling.clear();
    this.farLamps = [];
    this.lampBulbs = [];
    this.otherLights = [];
    this.grassMats = [];
    this.boards = [];
    this.water = null;
    this.traverse = null;
    this.signMats = [];
    this.clocks = [];
    this.vistas = [];
    this.brandSigns = [];
  }

  private buildStage() {
    const w = this.world!;
    const { furniture } = this.assets!;
    this.clearStage();
    this.bSeats = Array(w.basement.perRow * w.basement.rows * BROOM_MAX).fill(null);
    const S = this.stage;

    const put = (name: FurnitureName, x: number, y: number, z: number, rot = 0, scale: number | [number, number, number] = 0.8) => {
      const o = furniture[name].clone();
      o.position.set(x, y, z);
      o.rotation.y = rot;
      if (Array.isArray(scale)) o.scale.set(...scale);
      else o.scale.setScalar(scale);
      S.add(o);
      return o;
    };
    const box = (x: number, y: number, z: number, bw: number, bh: number, bd: number, m: THREE.Material, shadow = true) => {
      const mesh = new THREE.Mesh(roundBox(bw, bh, bd), m);
      mesh.position.set(x + bw / 2, y + bh / 2, z + bd / 2);
      mesh.receiveShadow = true;
      mesh.castShadow = shadow;
      S.add(mesh);
      return mesh;
    };

    const W = w.W;
    const yb = LEVEL_Y.B;
    const y1 = LEVEL_Y.L1;
    const b = w.basement;
    const isl = w.island;

    // --- island: grass top around the basement pit, earthy sides
    const grass = own("#5f9e43", { roughness: 1 });
    this.grassMats.push(grass);
    const pitX1 = b.x + b.w;
    const pitZ1 = b.z + b.d;
    const earth = mat("#6b4a2f", { roughness: 1 });
    // grass on top, earth down to the basement floor, all around the pit
    const slab = (x0: number, z0: number, x1: number, z1: number) => {
      if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
      box(x0, -0.4, z0, x1 - x0, 0.4, z1 - z0, grass, false);
      box(x0, yb - 0.3, z0, x1 - x0, -0.4 - (yb - 0.3), z1 - z0, earth, false);
    };
    // (a building of a hamlet stands on the hamlet's island, which has a hole for its basement)
    const ground = !this.parent;
    if (ground) slab(isl.x, isl.z, isl.x + isl.w, b.z);
    if (ground) slab(isl.x, b.z, b.x, pitZ1);
    if (ground) slab(pitX1, b.z, isl.x + isl.w, pitZ1);
    // in front of the basement: the notch (nothing), the garden goes on on the right
    const isl1 = isl.z + isl.d;
    if (ground && pitZ1 < isl1 - 0.01) slab(w.notch ? pitX1 : isl.x, pitZ1, isl.x + isl.w, isl1);
    // the rock under the island: one block behind the notch's line, one under the garden part
    const rock = (x0: number, z0: number, x1: number, z1: number, inset: number, y: number, h: number, m: THREE.Material) => {
      if (x1 - x0 > 2 * inset && z1 - z0 > 2 * inset) box(x0 + inset, y, z0 + inset, x1 - x0 - 2 * inset, h, z1 - z0 - 2 * inset, m, false);
    };
    const rocks: [number, number, number, number][] = w.notch
      ? [[isl.x, isl.z, isl.x + isl.w, pitZ1], [pitX1, pitZ1 - 9, isl.x + isl.w, isl1]]
      : [[isl.x, isl.z, isl.x + isl.w, isl1]];
    for (const [x0, z0, x1, z1] of ground ? rocks : []) {
      rock(x0, z0, x1, z1, 0, -6.5, -6.5 * -1 + (yb - 0.3), earth);
      rock(x0, z0, x1, z1, 3, -9.5, 3, mat("#5a3d26"));
      rock(x0, z0, x1, z1, 8, -11.5, 2, mat("#4d3420"));
    }
    // basement pit
    box(b.x, yb - 0.3, b.z, b.w, 0.3, b.d, gloss("#41535a", { roughness: 0.35, clearcoat: 0.8 }), false);
    // retaining walls, inside the pit and a hair below the grass: no faces shared with the island
    const pitWall = mat("#7a8a8f");
    box(b.x + 0.01, yb, b.z + 0.01, 0.3, -yb - 0.02, b.d - 0.02, pitWall);
    box(pitX1 - 0.31, yb, b.z + 0.01, 0.3, -yb - 0.02, b.d - 0.02, pitWall);
    if (!w.notch && pitZ1 < isl.z + isl.d - 0.01) box(b.x + 0.01, yb, pitZ1 - 0.31, b.w - 0.02, -yb - 0.02, 0.3, pitWall);
    box(b.x + 0.32, yb, b.z + 0.01, b.w - 0.64, -yb - 0.02, 0.3, pitWall); // back, under the building

    // --- building
    box(0, 0, 0, W, 0.03, w.D0, gloss("#d9cdb0", { roughness: 0.5 }), false); // laid on the grass: no face shared with the pit
    const wall = mat("#efe6d2");
    if (w.hasUpper) {
      box(0, 0, -w.D1, W, y1, w.D1, mat("#c9c1ae")); // block under the upper level: the ground floor's back wall
      box(0, y1 - 0.02, -w.D1, W, 0.06, w.D1, gloss("#e6dcc4", { roughness: 0.5 }), false);
      box(-0.3, y1, -w.D1, 0.3, 2.8, w.D1, wall);
      // the upper back wall stops where the terrace starts: the terrace is outside
      box(0, y1, -w.D1 - 0.3, w.terrace.x - 0.35, 2.8, 0.3, wall);
      box(W, y1, w.terrace.z + w.terrace.d, 0.3, 1.0, -(w.terrace.z + w.terrace.d), wall);
    } else box(-0.3, 0, -0.35, W + 0.6, y1, 0.3, mat("#c9c1ae")); // single storey: a plain back wall
    box(-0.3, 0, 0, 0.3, 3.0, w.D0, wall);
    box(W, 0, 0, 0.3, 1.1, w.doorIn.z - 1.0, wall);
    box(W, 0, w.doorIn.z + 1.0, 0.3, 1.1, w.D0 - w.doorIn.z - 1.0, wall);
    const glass = gloss("#bfe6f2", { transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.1, clearcoat: 1, depthWrite: false });
    box(0, 0, w.D0 - 0.08, b.stairX - 0.9, 0.9, 0.08, glass, false);
    box(b.stairX + 0.9, 0, w.D0 - 0.08, W - b.stairX - 0.9, 0.9, 0.08, glass, false);
    if (w.hasUpper) {
      box(0, y1, -0.1, w.stairUpX - 0.9, 1.0, 0.08, glass, false);
      box(w.stairUpX + 0.9, y1, -0.1, W - w.stairUpX - 0.9, 1.0, 0.08, glass, false);
      box(0, y1 + 1.0, -0.12, W, 0.05, 0.12, mat("#93a1a1", { metalness: 0.4 }), false);
    }

    // --- the village look: half-timbering, timber caps, stone quoins and curbs, beam ends
    {
      const r = this.rustic(box);
      const br0 = w.breakRoom;
      const hq0 = w.hq;
      r.timberFace("z", 0, 1, 0, w.D0 - 0.1, 0, 3.0, [[br0.z + br0.d * 0.55 - 0.75, br0.z + br0.d * 0.55 + 0.75]]);
      if (w.hasUpper) {
        r.timberFace("z", 0, 1, -w.D1, 0, y1, 2.8, hq0.w ? [[hq0.z + hq0.d * 0.6 - 0.7, hq0.z + hq0.d * 0.6 + 0.7]] : []);
        r.timberFace("x", -w.D1, 1, 0, w.terrace.x - 0.35, y1, 2.8, [], false);
        r.cap(-0.3, -w.D1, 0.3, w.D1, y1 + 2.8);
        r.cap(0, -w.D1 - 0.3, w.terrace.x - 0.35, 0.3, y1 + 2.8);
        r.cap(W, w.terrace.z + w.terrace.d, 0.3, -(w.terrace.z + w.terrace.d), y1 + 1.0);
        r.quoins(-0.3, -w.D1 - 0.3, y1, 2.8, -1, -1);
        r.corbels(0, W, 0, y1, [[w.stairUpX - 0.9, w.stairUpX + 0.9]]);
      } else {
        r.cap(-0.3, -0.35, W + 0.6, 0.3, y1);
        r.quoins(-0.3, -0.35, 0, y1, -1, -1);
      }
      r.cap(-0.3, 0, 0.3, w.D0, 3.0);
      r.cap(W, 0, 0.3, w.doorIn.z - 1.0, 1.1);
      r.cap(W, w.doorIn.z + 1.0, 0.3, w.D0 - w.doorIn.z - 1.0, 1.1);
      r.quoins(-0.3, w.D0, 0, 3.0, -1, 1);
      r.quoins(W + 0.3, w.D0, 0, 1.1, 1, 1);
      r.curb(-0.3, W + 0.3, w.D0 + 0.08, [[b.stairX - 0.9, b.stairX + 0.9]]);
      r.plinth(W + 0.3, 0, w.D0, [[w.doorIn.z - 1.0, w.doorIn.z + 1.0]]);
    }

    // --- stairs up (ground -> upper level, along -z) and down (to the basement, along +z)
    for (let k = 0; k < (w.hasUpper ? 12 : 0); k++) {
      const top = ((k + 1) / 12) * y1;
      box(w.stairUpX - 0.75, 0, STAIR_UP - ((k + 1) * STAIR_UP) / 12, 1.5, top, STAIR_UP / 12, mat(k % 2 ? "#b98a5a" : "#c79a6a", { roughness: 0.7 }));
    }
    for (let k = 0; k < 14; k++) {
      const top = -((k + 1) / 14) * -yb;
      box(b.stairX - 0.7, yb, b.z + (k * STAIRS_DOWN) / 14, 1.4, top - yb + 0.001, STAIRS_DOWN / 14, mat(k % 2 ? "#93a1a1" : "#a3b1b1"));
    }

    // --- break room
    const br = w.breakRoom;
    box(br.x, 0.03, br.z, br.w, 0.02, br.d, gloss("#e9c46a"), false);
    box(br.x + br.w, 0, br.z, 0.12, 2.4, br.d - 1.6, mat("#f2e9d8"));
    box(br.x, 0, br.z + br.d, br.w * 0.35, 1.0, 0.08, glass, false);
    box(br.x + br.w * 0.65, 0, br.z + br.d, br.w * 0.35, 1.0, 0.08, glass, false);
    box(br.x + 0.4, 0, br.z + 0.1, br.w - 2.2, 0.95, 0.65, mat("#f4f1ea"));
    box(br.x + 0.4, 0.95, br.z + 0.1, br.w - 2.2, 0.05, 0.65, mat("#586e75"), false);
    box(br.x + br.w - 1.7, 0, br.z + 0.1, 1.0, 2.0, 0.75, mat("#dfe6e9", { metalness: 0.3, roughness: 0.4 }));
    box(br.x + 1.3, 1.0, br.z + 0.2, 0.4, 0.45, 0.35, mat("#2c2c2c", { roughness: 0.4 }));
    box(br.x + 1.38, 1.18, br.z + 0.56, 0.24, 0.12, 0.02, mat("#cb4b16", { emissive: "#cb4b16", emissiveIntensity: 1 }), false);
    for (const c of w.couches) {
      put("couch_pillows", c.x, 0, c.z - 0.35, 0, 0.72);
      put("table_low", c.x, 0, c.z + 1.25, 0, [0.4, 1.2, 0.35]);
    }
    for (const t of w.tables) {
      put("table_low", t.x, 0, t.z, 0, [0.55, 1.4, 0.55]);
      put("chair_A", t.x - 0.95, 0, t.z, Math.PI / 2, 0.72);
      put("chair_A", t.x + 0.95, 0, t.z, -Math.PI / 2, 0.72);
      put("chair_A", t.x, 0, t.z + 0.95, Math.PI, 0.72);
    }
    put("rug_rectangle_stripes_A", br.x + 5.9, 0.05, br.z + 3.5, 0, [1.75, 1, 1.25]);
    put("lamp_standing", br.x + br.w - 0.6, 0, br.z + br.d - 0.6, 0, 0.6);
    put("cactus_medium_A", br.x + 0.6, 0, br.z + br.d - 0.6, 0, 0.75);
    this.interiorLight(br.x + br.w / 2, 2.6, br.z + br.d / 2, "#ffd9a0");
    // the sign above the counter, the clock above the fridge
    this.signboard(tr("scene.breakRoom"), tr("scene.breakRoomSub"), br.x + 3.6, 2.45, 0.05, 0, 2.6, 0.6, { bg: "#e9c46a", fg: "#073642", frame: "#8d6239", serif: true });
    this.wallItem("clock", br.x + br.w - 1.2, 1.85, 0, 0);
    this.wallPanel(0.02, 1.7, br.z + br.d * 0.55, Math.PI / 2, 1.2, 0.9, (g, W2, H2) => {
      g.fillStyle = "#2aa198";
      g.fillRect(0, 0, W2, H2);
      g.fillStyle = "#fdf6e3";
      g.textAlign = "center";
      g.font = `800 ${W2 * 0.11}px Georgia, serif`;
      g.fillText(tr("scene.coffeeBreak"), W2 / 2, H2 * 0.45);
      g.font = `${W2 * 0.18}px serif`;
      g.fillText("☕", W2 / 2, H2 * 0.8);
    });

    // --- lobby
    const lb = w.lobby;
    const orange = gloss("#cb4b16", { roughness: 0.4 });
    box(lb.x, 0.03, lb.z, lb.w, 0.02, lb.d + 1.2, gloss("#f1e3c6", { roughness: 0.25, clearcoat: 1 }), false);
    // the reception desk, at desk height so the receptionist sits at it
    box(lb.x + 1.4, 0, lb.z + 2.0, 3.2, 0.76, 0.7, orange);
    box(lb.x + 4.0, 0, lb.z + 0.9, 0.6, 0.76, 1.8, orange);
    box(lb.x + 1.4, 0.76, lb.z + 2.0, 3.2, 0.04, 0.7, gloss("#fdf6e3", { roughness: 0.2, clearcoat: 1 }), false);
    put("armchair_pillows", lb.x + 1.6, 0, lb.z + lb.d - 1.0, 0, 0.6);
    put("armchair_pillows", lb.x + 3.4, 0, lb.z + lb.d - 1.0, 0, 0.6);
    put("cactus_medium_A", lb.x + lb.w - 0.7, 0, lb.z + 0.6, 0, 1.1);
    put("cactus_small_B", lb.x + 0.6, 0, lb.z + lb.d - 0.4, 0, 1.2);
    this.interiorLight(lb.x + lb.w / 2, 2.6, lb.z + lb.d / 2, "#fff1d6");
    // shop signs: on the wall above the reception desk, and above the garden door
    this.brandSigns = [
      this.signboard(this.brand, tr("scene.reception"), lb.x + lb.w / 2, 2.35, 0.06, 0, 4.2, 0.95).redraw,
      this.signboard(this.brand, "", W + 0.36, 2.95, w.doorIn.z, Math.PI / 2, 2.4, 0.55).redraw,
    ];
    put("chair_A", lb.x + 3.0, 0.03, lb.z + 1.18, 0, 0.78);
    this.registerBook(lb.x + 2.2, 0.8, lb.z + 2.3);
    // in a hamlet, Paulette welcomes everyone on the plaza
    if (!this.parent) this.spawnHost(new THREE.Vector3(lb.x + 3.0, 0.03, lb.z + 1.22));
    const frame = mat("#eee8d5");
    box(W - 0.05, 0, w.doorIn.z - 1.0, 0.4, 2.4, 0.15, frame);
    box(W - 0.05, 0, w.doorIn.z + 0.85, 0.4, 2.4, 0.15, frame);
    box(W - 0.05, 2.4, w.doorIn.z - 1.0, 0.4, 0.2, 2.0, frame);

    // --- desk floors: the open space (ground) and the piloted floor (upper), always furnished
    for (const d of w.deskSlots) {
      const y = levelY(d.level);
      put("table_medium", d.pos.x, y, d.pos.z, 0, [0.72, 0.74, 0.42]);
      put("chair_A", d.pos.x, y, d.pos.z + d.facing * 0.82, d.facing > 0 ? Math.PI : 0, 0.78);
      // face to face: the screens stand back to back in the middle of the island
      this.monitor(d.agentId, d.pos.x, y, d.pos.z - d.facing * 0.12, d.facing > 0 ? 0 : Math.PI);
    }
    // a rug under each island, plants and lamps in the corners, ceiling lights
    for (const level of ["G0", "L1"] as const) {
      if (level === "L1" && !(w.hasUpper && w.pilotArea.w > 0)) continue;
      const cols = w.deskCols[level];
      const floorY = level === "G0" ? 0.04 : y1 + 0.05;
      const islands = new Map<number, THREE.Vector3>();
      for (const d of w.deskSlots) if (d.level === level) islands.set(d.island, d.islandCenter);
      for (const [n, c] of islands) {
        const rug = put(n % 2 ? "rug_rectangle_A" : "rug_rectangle_stripes_A", c.x, floorY, c.z, Math.PI / 2, [1.2, 1, 1.75]);
        const tint = new THREE.Color(["#ffffff", "#a9cfe6", "#f2b99a", "#c4dfa6", "#d9b8e6"][n % 5]!);
        rug.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.material = tinted(m.material as THREE.MeshStandardMaterial, tint);
        });
      }
      const area = level === "G0" ? w.openSpace : w.pilotArea;
      const ay = LEVEL_Y[level] + (level === "G0" ? 0.03 : 0.04);
      this.planter(area.x + 0.35, ay, area.z + area.d + 0.2);
      this.planter(area.x + area.w - 0.35, ay, area.z + area.d + 0.2);
      put("lamp_standing", area.x + area.w - 0.4, ay, area.z + 0.25, 0, 0.6);
      for (let k = 0; k < Math.max(1, Math.round(cols / 3)); k++) {
        this.interiorLight(area.x + ((k + 0.5) / Math.max(1, Math.round(cols / 3))) * area.w, LEVEL_Y[level] + 2.6, area.z + area.d / 2, "#fff1d6");
      }
    }
    const osX0 = w.stairUpX + 1.0;
    const osX1 = lb.x - 0.3;
    // the back wall of the open space is thickened: big windows set deep into it
    const gWins = Math.max(2, Math.floor((osX1 - osX0) / 6.5));
    const gKinds = ["jurassic", "pool", "aquarium", "chocolate"];
    this.recessedWall(osX0, osX1, 0.03, y1 - 0.03, 0, "#c9c1ae", Array.from({ length: gWins }, (_, k) => ({ kind: gKinds[k % gKinds.length]!, x: osX0 + ((k + 0.5) / gWins) * (osX1 - osX0) })), 1.5, 3.2, 1.75);
    this.signboard(tr("scene.openSpace"), "", (osX0 + osX1) / 2, 2.85, 0.45, 0, 2.4, 0.42, { bg: "#073642", fg: "#fdf6e3", frame: "#2f3d42" });
    this.wallItem("plant", lb.x + 0.7, 1.4, 0.2, 0);

    // --- HQ (orchestrators), upstairs
    const hq = w.hq;
    if (hq.w > 0) {
      box(hq.x, y1 + 0.04, hq.z, hq.w, 0.03, hq.d, gloss("#7a2f12", { roughness: 0.35, clearcoat: 0.9 }), false);
      box(hq.x + hq.w, y1, hq.z, 0.08, 2.3, hq.d, glass, false);
      box(hq.x, y1, hq.z + hq.d, hq.w * 0.4, 2.3, 0.08, glass, false);
      box(hq.x + hq.w * 0.6, y1, hq.z + hq.d, hq.w * 0.4, 2.3, 0.08, glass, false);
      box(hq.x, y1 + 2.3, hq.z + hq.d - 0.04, hq.w, 0.08, 0.12, orange, false);
      put("shelf_B_large_decorated", hq.x + 1.2, y1 + 1.2, hq.z - 0.25, 0, 0.8);
      put("cactus_medium_A", hq.x + 0.6, y1, hq.z + hq.d - 0.7, 0, 1.1);
      put("lamp_standing", hq.x + hq.w - 0.6, y1, hq.z + hq.d - 0.6, 0, 0.6);
      put("rug_oval_A", hq.x + hq.w / 2, y1 + 0.02, hq.z + hq.d / 2 + 0.3, 0, [1.3, 1, 1.1]);
      for (const c of this.contacts.filter((x) => x.pinned)) {
        const desk = w.desks.get(c.id);
        if (!desk || desk.level !== "L1") continue; // team orchestrators: in their building
        const d = desk.pos;
        put("table_medium_long", d.x, y1, d.z, 0, [0.62, 0.74, 0.42]);
        put("chair_A", d.x, y1, d.z + 0.82, Math.PI, 0.78);
        this.monitor(c.id, d.x, y1, d.z - 0.12);
      }
      this.whiteboard(w.board.x, y1, w.board.z);
    }
    if (w.hasUpper) {
      const mX0 = hq.x + hq.w + 1.2;
      const mX1 = (w.lounge ? w.lounge.x : w.terrace.x) - 0.8;
      if (mX1 - mX0 > 2) this.decorateWall(mX0, mX1, y1 + 1.7, -w.D1, 1, ["art", "clock", "cork", "works", "shipit"]);
      if (w.lounge) this.buildLounge(w.lounge, put);
    }
    if (hq.w > 0) this.interiorLight(hq.x + hq.w / 2, y1 + 2.6, hq.z + hq.d / 2, "#ffd2a8");
    if (hq.w > 0) {
      this.signboard(tr("scene.headOffice"), "", hq.x + hq.w / 2 + 0.6, y1 + 2.35, -w.D1 + 0.05, 0, 2.2, 0.5, { bg: "#7a2f12", fg: "#fdf6e3", frame: "#d4a52c", serif: true });
      this.wallItem("clock", hq.x + hq.w / 2 - 1.4, y1 + 1.4, -w.D1, 0);
      this.wallPanel(0.02, y1 + 1.6, hq.z + hq.d * 0.6, Math.PI / 2, 1.1, 1.3, (g, W2, H2) => {
        g.fillStyle = "#fdf6e3";
        g.fillRect(0, 0, W2, H2);
        g.fillStyle = "#cb4b16";
        g.textAlign = "center";
        g.font = `800 ${W2 * 0.09}px Georgia, serif`;
        g.fillText(tr("scene.employee"), W2 / 2, H2 * 0.16);
        g.beginPath();
        g.arc(W2 / 2, H2 * 0.48, W2 * 0.22, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#073642";
        g.font = `800 ${W2 * 0.12}px Georgia, serif`;
        const boss = this.contacts.find((x) => x.pinned)?.first ?? tr("scene.theOrchestrator");
        g.fillText(boss, W2 / 2, H2 * 0.86);
      }, "#d4a52c");
    }

    // --- terrace, upstairs on the right
    if (w.hasUpper) {
      const te = w.terrace;
      box(te.x, y1 + 0.04, te.z, te.w, 0.05, te.d, gloss("#a9774b", { roughness: 0.6, clearcoat: 0.4 }), false);
      for (let x = te.x + 0.25; x < te.x + te.w; x += 0.5) box(x, y1 + 0.09, te.z, 0.04, 0.01, te.d, mat("#8d6239"), false);
      // a bay window between inside and outside: tall glass, metal mullions, a sliding door
      const metal = mat("#3a4a50", { roughness: 0.4, metalness: 0.5 });
      const bayGlass = gloss("#cfeef7", { transparent: true, opacity: 0.28, roughness: 0.03, metalness: 0.1, clearcoat: 1, depthWrite: false });
      const H = 2.6;
      const front = te.z + te.d;
      const bay = (x0: number, z0: number, x1: number, z1: number) => {
        const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
        const len = along ? x1 - x0 : z1 - z0;
        if (len <= 0.05) return;
        box(along ? x0 : x0 - 0.03, y1 + 0.04, along ? z0 - 0.03 : z0, along ? len : 0.06, H, along ? 0.06 : len, bayGlass, false);
        box(along ? x0 : x0 - 0.06, y1 + 0.04, along ? z0 - 0.06 : z0, along ? len : 0.12, 0.08, along ? 0.12 : len, metal); // sill
        box(along ? x0 : x0 - 0.06, y1 + 0.04 + H, along ? z0 - 0.06 : z0, along ? len : 0.12, 0.1, along ? 0.12 : len, metal); // head
        const n = Math.max(1, Math.round(len / 1.3));
        for (let k = 0; k <= n; k++) {
          const t = (len * k) / n;
          box(along ? x0 + t - 0.04 : x0 - 0.05, y1 + 0.04, along ? z0 - 0.05 : z0 + t - 0.04, 0.08, H, 0.08, metal, false);
        }
      };
      bay(te.x, te.z, te.x, front); // on the desks' side, full height
      const doorX = w.terraceDoorX;
      bay(te.x, front, doorX - 0.8, front); // on the corridor's side, with the door
      bay(doorX + 0.8, front, W, front);
      // the sliding leaf, pushed open behind the fixed pane
      box(doorX + 0.75, y1 + 0.04, front - 0.16, 1.55, H, 0.04, bayGlass, false);
      box(doorX + 0.75, y1 + 0.04, front - 0.18, 0.06, H, 0.08, metal, false);
      this.planter(te.x + 0.6, y1 + 0.09, te.z + 0.6);
      for (const bch of w.benches.filter((x) => x.level === "L1")) this.bench(bch.pos.x, y1, bch.pos.z, 0);
      for (const [px, pz] of [[te.x + 0.6, te.z + te.d - 0.6], [te.x + te.w - 0.6, te.z + te.d - 0.6], [te.x + te.w - 0.6, te.z + 0.6]] as const) this.planter(px, y1, pz);
      // a balustrade on the open sides: wooden posts, a handrail, glass panels
      const post = mat("#8d6239", { roughness: 0.8 });
      const rail = (x0: number, z0: number, x1: number, z1: number) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.max(1, Math.round(len / 1.2));
        for (let k = 0; k <= n; k++) {
          const px = x0 + ((x1 - x0) * k) / n;
          const pz = z0 + ((z1 - z0) * k) / n;
          box(px - 0.05, y1 + 0.09, pz - 0.05, 0.1, 1.0, 0.1, post);
        }
        const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
        const hx = along ? len : 0.1;
        const hz = along ? 0.1 : len;
        box(Math.min(x0, x1) - (along ? 0 : 0.05), y1 + 1.05, Math.min(z0, z1) - (along ? 0.05 : 0), hx, 0.07, hz, post);
        box(Math.min(x0, x1) - (along ? 0 : 0.02), y1 + 0.15, Math.min(z0, z1) - (along ? 0.02 : 0), along ? len : 0.04, 0.85, along ? 0.04 : len, glass, false);
      };
      rail(te.x - 0.35, -w.D1 - 0.05, W + 0.15, -w.D1 - 0.05); // back
      rail(W + 0.15, -w.D1 - 0.05, W + 0.15, te.z + te.d); // right
      // a parasol over a little table
      const px = te.x + te.w - 2.2;
      const pz = te.z + te.d / 2 + 0.6;
      put("table_low", px, y1 + 0.09, pz, 0, [0.45, 1.3, 0.45]);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8), mat("#eee8d5"));
      pole.position.set(px, y1 + 1.3, pz);
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.55, 8, 1, true), mat("#cb4b16", { side: THREE.DoubleSide, roughness: 0.8 }));
      canopy.position.set(px, y1 + 2.45, pz);
      pole.castShadow = canopy.castShadow = true;
      S.add(pole, canopy);
      this.signboard("Terrasse", "", w.terraceDoorX, y1 + 2.95, te.z + te.d + 0.02, 0, 1.6, 0.4, { bg: "#a0673a", fg: "#fdf6e3", frame: "#6b4a2f", serif: true, glow: 0.5 });
    }

    // --- team buildings, right of the garden
    for (const t of w.teams) this.buildTeam(t, put, box, glass);

    // --- garden
    this.flagstones(w.pathTiles);
    this.fountainAt(w.fountain);
    for (const bch of w.benches.filter((x) => x.level === "OUT")) {
      const spot = w.idle.find((s) => s.kind === "garden" && s.pos.distanceTo(bch.pos) < 0.6);
      this.bench(bch.pos.x, 0, bch.pos.z, spot?.rot ?? 0);
    }
    for (const t of w.trees) this.tree(t.pos, t.s, t.kind);
    for (const lp of w.lampPosts) this.lampPost(lp);
    const colors = ["#d33682", "#f2c14e", "#fdf6e3", "#cb4b16", "#6c71c4"];
    for (let x = b.x + b.w + 1.5, k = 0; x < W - 1; x += 1.1, k++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), mat(colors[k % colors.length]!));
      f.position.set(x, 0.18, w.D0 + 0.45);
      f.castShadow = true;
      S.add(f);
    }
    this.buildTraverse(w.gate);
    this.signpost("Jardin", w.fountain.x + 2.2, w.promZ + 1.3, 0);
    // the basement's back wall, thickened, with its own odd windows set deep into it
    const bx0 = b.x + 0.32;
    const bx1 = b.stairX - 1.0;
    const bWins = Math.max(2, Math.floor((bx1 - bx0) / 5.2));
    const bKinds = ["mushrooms", "lava", "ants", "ghosts"];
    this.recessedWall(bx0, bx1, yb, -yb - 0.02, b.z + 0.31, "#7a8a8f", Array.from({ length: bWins }, (_, k) => ({ kind: bKinds[k % bKinds.length]!, x: bx0 + ((k + 0.5) / bWins) * (bx1 - bx0) })), yb + 1.85, 2.9, 1.45);
    this.basementIslands();
    this.signboard("Sous-sol", "", b.x + b.w / 2, yb + 3.15, b.z + 0.31 + 0.45, 0, 3.4, 0.5, { bg: "#0b2a33", fg: "#8ecae6", frame: "#2f3d42", glow: 1.4 });

    this.xmasBulbs = [];
    if (season() === "xmas") this.buildXmas();
    // seen from afar in a hamlet, the ceiling light nearest the ground floor's middle stands for
    // the whole building: its windows lit at night while someone works there
    const mid = new THREE.Vector3(W / 2, 2.6, w.D0 / 2);
    this.farLamps = this.lamps
      .filter((l) => Math.abs(l.position.y - 2.6) < 0.01)
      .sort((a, b2) => a.position.distanceTo(mid) - b2.position.distanceTo(mid))
      .slice(0, 1);
    this.mergeStatic();
    this.fitSun();
    this.lastSky = -Infinity;
    this.fitted = false;
    this.drawBoard();
  }

  /** The register: a big book open on a counter (click: today's comings and goings). */
  private registerBook(x: number, y: number, z: number) {
    const book = new THREE.Group();
    book.position.set(x, y, z);
    book.rotation.y = 0.25;
    const coverM = gloss("#7a2f12", { roughness: 0.4 });
    const pageM = mat("#fbf6e9", { roughness: 0.9 });
    for (const sx of [-1, 1]) {
      const cover = new THREE.Mesh(roundBox(0.3, 0.02, 0.4), coverM);
      cover.position.set(sx * 0.155, 0.01, 0);
      cover.rotation.z = sx * -0.06;
      const pages = new THREE.Mesh(roundBox(0.27, 0.03, 0.37), pageM);
      pages.position.set(sx * 0.15, 0.035, 0);
      pages.rotation.z = sx * -0.06;
      book.add(cover, pages);
    }
    const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), mat("#073642"));
    pen.rotation.set(Math.PI / 2, 0, 0.5);
    pen.position.set(0.18, 0.06, 0.02);
    book.add(pen);
    // the book is small on screen: a larger invisible target makes it easy to click
    const bookHit = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.8), new THREE.MeshBasicMaterial({ visible: false }));
    bookHit.position.y = 0.15;
    book.add(bookHit);
    book.traverse((o) => (o.userData.id = "register"));
    this.stage.add(book);
  }

  /** The upstairs lounge: armchairs, a games table, bookshelves, plants; idle agents come here. */
  private buildLounge(lg: Rect, put: (name: FurnitureName, x: number, y: number, z: number, rot?: number, scale?: number | [number, number, number]) => THREE.Object3D) {
    const w = this.world!;
    const y1 = LEVEL_Y.L1;
    put("rug_oval_A", lg.x + lg.w / 2, y1 + 0.05, lg.z + lg.d / 2, 0, [Math.min(1.6, lg.w / 3.4), 1, 1.1]);
    for (const p of w.loungeArmchairs) put("armchair_pillows", p.x, y1, p.z - 0.35, 0, 0.6);
    for (const c of w.loungeCoffee) put("table_low", c.x, y1, c.z, 0, [0.4, 1.2, 0.35]);
    for (const t of w.loungeTables) {
      put("table_low", t.x, y1, t.z, 0, [0.55, 1.4, 0.55]);
      put("chair_A", t.x - 0.95, y1, t.z, Math.PI / 2, 0.72);
      put("chair_A", t.x + 0.95, y1, t.z, -Math.PI / 2, 0.72);
      put("chair_A", t.x, y1, t.z + 0.95, Math.PI, 0.72);
    }
    // bookshelves on the back wall, one per corner of the lounge
    for (const c of [...w.loungeCoffee, ...w.loungeTables]) {
      put("shelf_B_large_decorated", c.x, y1 + 1.0, -w.D1 + 0.25, 0, 0.8);
      put("shelf_B_large_decorated", c.x, y1 + 1.7, -w.D1 + 0.25, 0, 0.8);
    }
    put("lamp_standing", lg.x + 0.5, y1, lg.z + lg.d - 0.5, 0, 0.6);
    put("cactus_medium_A", lg.x + lg.w - 0.5, y1, lg.z + 0.5, 0, 1.0);
    this.interiorLight(lg.x + lg.w / 2, y1 + 2.6, lg.z + lg.d / 2, "#ffd9a0");
    this.signboard("Salon", "lecture · jeux", lg.x + Math.min(lg.w / 2, 3.25), y1 + 2.55, -w.D1 + 0.05, 0, 1.9, 0.5, { bg: "#2a9d8f", fg: "#fdf6e3", frame: "#6b4a2f", serif: true });
  }

  /**
   * The village look of the buildings, without roofs (the cut-away view stays): half-timbering on
   * the inner faces of the tall walls, timber caps on every wall, stone quoins and curbs, beam ends
   * under the floors' edges. Everything is static décor (merged by material).
   */
  private rustic(box: (x: number, y: number, z: number, bw: number, bh: number, bd: number, m: THREE.Material, shadow?: boolean) => THREE.Mesh) {
    const timber = mat("#6b4a2f", { roughness: 0.85 });
    const stone = mat("#b9b2a0", { roughness: 0.95 });
    const stoneDark = mat("#a39b88", { roughness: 0.95 });
    const T = 0.035; // timber depth on a face
    /** A beam along x (dz = 0) or z (dx = 0), as a box from (x0, y, z0) over the given length. */
    const beam = (x: number, y: number, z: number, lx: number, h: number, lz: number, m = timber) => box(x, y, z, lx, h, lz, m, false);
    return {
      /** Half-timbering on a wall's inner face. Face along z at x = `at` (side +1: facing +x) or along x at z = `at`. */
      timberFace(along: "x" | "z", at: number, side: 1 | -1, from: number, to: number, y0: number, h: number, skip: [number, number][] = [], posts = true) {
        const off = side > 0 ? at : at - T;
        const free = (a: number, b: number) => !skip.some(([s0, s1]) => a < s1 && b > s0);
        const seg = (a: number, len: number, y: number, hh: number) =>
          along === "z" ? beam(off, y, a, T, hh, len) : beam(a, y, off, len, hh, T);
        // sole plate, mid rail and top plate, cut where something hangs on the wall
        const rails = (y: number, hh: number) => {
          let a = from;
          for (const [s0, s1] of [...skip].sort((p, q) => p[0] - q[0])) {
            if (s0 > a) seg(a, Math.min(s0, to) - a, y, hh);
            a = Math.max(a, s1);
          }
          if (to > a) seg(a, to - a, y, hh);
        };
        rails(y0, 0.12);
        rails(y0 + h - 0.14, 0.14);
        if (!posts) return;
        rails(y0 + h * 0.48, 0.1);
        const n = Math.max(1, Math.round((to - from) / 1.5));
        const step = (to - from) / n;
        for (let k = 0; k <= n; k++) {
          const a = from + k * step - 0.06;
          if (!free(a, a + 0.12)) continue;
          if (along === "z") beam(off, y0, a, T, h, 0.12);
          else beam(a, y0, off, 0.12, h, T);
          // a brace in every other lower panel
          if (k < n && k % 2 === 0 && free(a, a + step)) {
            const len = Math.hypot(step, h * 0.48);
            const brace = along === "z" ? box(off, y0, a, T, 0.1, len, timber, false) : box(a, y0, off, len, 0.1, T, timber, false);
            const ang = Math.atan2(h * 0.48, step);
            if (along === "z") {
              brace.position.set(off + T / 2, y0 + (h * 0.48) / 2 + 0.06, a + step / 2 + 0.06);
              brace.rotation.x = ang;
            } else {
              brace.position.set(a + step / 2 + 0.06, y0 + (h * 0.48) / 2 + 0.06, off + T / 2);
              brace.rotation.z = ang;
            }
          }
        }
      },
      /** A timber cap on top of a wall box (same footprint, a bit wider). */
      cap(x: number, z: number, lx: number, lz: number, top: number) {
        const x0 = Math.min(x, x + lx);
        const z0 = Math.min(z, z + lz);
        beam(x0 - 0.05, top, z0 - 0.05, Math.abs(lx) + 0.1, 0.14, Math.abs(lz) + 0.1);
      },
      /** Stone quoins up a corner: blocks alternating long and short. */
      quoins(x: number, z: number, y0: number, h: number, dirX: 1 | -1, dirZ: 1 | -1) {
        const n = Math.floor(h / 0.42);
        for (let k = 0; k < n; k++) {
          const long = k % 2 === 0;
          const lx = long ? 0.55 : 0.36;
          const lz = long ? 0.36 : 0.55;
          box(dirX > 0 ? x - 0.04 : x - lx + 0.04, y0 + k * 0.42, dirZ > 0 ? z - 0.04 : z - lz + 0.04, lx, 0.38, lz, k % 3 ? stone : stoneDark, false);
        }
      },
      /** A stone curb along x at the front edge z, with gaps. */
      curb(x0: number, x1: number, z: number, gaps: [number, number][] = []) {
        let a = x0;
        for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
          if (g0 > a) box(a, 0, z - 0.06, g0 - a, 0.24, 0.3, stone, false);
          a = Math.max(a, g1);
        }
        if (x1 > a) box(a, 0, z - 0.06, x1 - a, 0.24, 0.3, stone, false);
      },
      /** A stone plinth along z at the outer face x, with gaps. */
      plinth(x: number, z0: number, z1: number, gaps: [number, number][] = []) {
        let a = z0;
        for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) {
          if (g0 > a) box(x, 0, a, 0.14, 0.4, g0 - a, stone, false);
          a = Math.max(a, g1);
        }
        if (z1 > a) box(x, 0, a, 0.14, 0.4, z1 - a, stone, false);
      },
      /** Beam ends sticking out under a floor's front edge (z), from x0 to x1. */
      corbels(x0: number, x1: number, z: number, y: number, skip: [number, number][] = []) {
        beam(x0, y - 0.24, z - 0.02, x1 - x0, 0.1, 0.14);
        for (let x = x0 + 0.5; x < x1 - 0.3; x += 1.3) {
          if (skip.some(([s0, s1]) => x + 0.16 > s0 && x < s1)) continue;
          beam(x, y - 0.34, z - 0.02, 0.16, 0.32, 0.3);
        }
      },
    };
  }

  /**
   * A team building: a hall (the team's board, a door on the promenade, the team's sign), then one
   * floor per orchestrator, each stepped back and up, reached by stairs along the left wall.
   */
  private buildTeam(
    t: TeamBuilding,
    put: (name: FurnitureName, x: number, y: number, z: number, rot?: number, scale?: number | [number, number, number]) => THREE.Object3D,
    box: (x: number, y: number, z: number, bw: number, bh: number, bd: number, m: THREE.Material, shadow?: boolean) => THREE.Mesh,
    glass: THREE.Material,
  ) {
    const w = this.world!;
    const { x: bx, w: bw, zFront: D0, hall } = t;
    const wall = mat("#efe6d2");
    const block = mat("#c9c1ae");
    const accent = PEOPLE[hash(t.team) % PEOPLE.length]!;
    const rail = mat("#93a1a1", { metalness: 0.4 });

    // --- hall
    box(bx, 0, hall.z, bw, 0.03, hall.d, gloss("#f1e3c6", { roughness: 0.3, clearcoat: 0.8 }), false);
    box(bx - 0.3, 0, hall.z, 0.3, 3.0, hall.d, wall);
    box(bx + bw, 0, hall.z, 0.3, 1.1, hall.d, wall);
    box(bx, 0, D0 - 0.08, t.doorX - 1.0 - bx, 0.9, 0.08, glass, false);
    box(t.doorX + 1.0, 0, D0 - 0.08, bx + bw - t.doorX - 1.0, 0.9, 0.08, glass, false);
    const frame = mat("#eee8d5");
    box(t.doorX - 1.0, 0, D0 - 0.2, 0.15, 2.4, 0.4, frame);
    box(t.doorX + 0.85, 0, D0 - 0.2, 0.15, 2.4, 0.4, frame);
    box(t.doorX - 1.0, 2.4, D0 - 0.2, 2.0, 0.2, 0.4, frame);
    this.signboard(t.team, tr("scene.team"), t.doorX, 3.05, D0 + 0.05, 0, 2.8, 0.66, { bg: "#073642", fg: "#fdf6e3", frame: accent, serif: true, glow: 0.8 });
    this.whiteboard(t.board.x, 0, t.board.z, t.team);
    put("armchair_pillows", bx + bw - 2.0, 0, hall.z + 1.6, 0, 0.6);
    put("armchair_pillows", bx + bw - 3.8, 0, hall.z + 1.6, 0, 0.6);
    put("table_low", bx + bw - 2.9, 0, hall.z + 2.9, 0, [0.4, 1.2, 0.35]);
    put("rug_oval_A", t.board.x, 0.04, hall.z + 2.4, 0, [0.9, 1, 0.9]);
    put("cactus_medium_A", bx + 2.4, 0, D0 - 0.7, 0, 1.0);
    put("cactus_small_B", bx + bw - 0.6, 0, D0 - 0.6, 0, 1.2);
    this.interiorLight(bx + bw / 2, 2.6, hall.z + hall.d / 2, "#fff1d6");
    const r = this.rustic(box);
    r.timberFace("z", bx, 1, hall.z, D0 - 0.1, 0, 3.0);
    r.cap(bx - 0.3, hall.z, 0.3, hall.d, 3.0);
    r.cap(bx + bw, hall.z, 0.3, hall.d, 1.1);
    r.quoins(bx - 0.3, D0, 0, 3.0, -1, 1);
    r.quoins(bx + bw + 0.3, D0, 0, 1.1, 1, 1);
    r.curb(bx - 0.3, bx + bw + 0.3, D0 + 0.08, [[t.doorX - 1.0, t.doorX + 1.0]]);
    r.plinth(bx + bw + 0.3, hall.z, D0);

    // --- floors, stepped back and up
    t.floors.forEach((f, k) => {
      const prevY = k === 0 ? 0 : t.floors[k - 1]!.y;
      const depth = f.zFront - f.zBack;
      box(bx, 0, f.zBack, bw, f.y, depth, block); // its front face is the back wall of the level in front
      box(bx, f.y - 0.02, f.zBack, bw, 0.06, depth, gloss("#e6dcc4", { roughness: 0.5 }), false);
      box(bx - 0.3, f.y, f.zBack, 0.3, 2.8, depth, wall);
      box(bx + bw, f.y, f.zBack, 0.3, 1.0, depth, wall);
      if (k === t.floors.length - 1) box(bx - 0.3, f.y, f.zBack - 0.3, bw + 0.6, 2.8, 0.3, wall);
      // railing on the open front edge, open at the stairs
      box(bx + 1.9, f.y, f.zFront - 0.1, bw - 1.9, 1.0, 0.08, glass, false);
      box(bx + 1.9, f.y + 1.0, f.zFront - 0.12, bw - 1.9, 0.05, 0.12, rail, false);
      // stairs from the level in front, along the left wall
      for (let j = 0; j < 12; j++) {
        box(t.stairX - 0.75, prevY, f.zFront + TEAM_STAIR_RUN - ((j + 1) * TEAM_STAIR_RUN) / 12, 1.5, ((j + 1) / 12) * FLOOR_H, TEAM_STAIR_RUN / 12, mat(j % 2 ? "#b98a5a" : "#c79a6a", { roughness: 0.7 }));
      }
      // each wing: the orchestrator's desk and name, rugs under the islands
      for (const wing of f.wings) {
        const desk = w.desks.get(wing.orchId);
        const orch = this.contacts.find((c) => c.id === wing.orchId);
        if (desk) {
          put("table_medium_long", desk.pos.x, f.y, desk.pos.z, 0, [0.62, 0.74, 0.42]);
          put("chair_A", desk.pos.x, f.y, desk.pos.z + 0.82, Math.PI, 0.78);
          this.monitor(wing.orchId, desk.pos.x, f.y, desk.pos.z - 0.12);
        }
        if (orch) this.signboard(orch.first, tr("scene.orchestrator"), desk?.pos.x ?? wing.x + 1.7, f.y + 2.3, f.zBack + 0.05, 0, 1.9, 0.48, { bg: "#7a2f12", fg: "#fdf6e3", frame: "#d4a52c", serif: true });
        put("cactus_medium_A", wing.x + wing.w - 0.5, f.y, f.zFront - 0.6, 0, 0.9);
      }
      const islands = new Map<number, THREE.Vector3>();
      for (const d of w.deskSlots) if (d.level === f.level) islands.set(d.island, d.islandCenter);
      for (const [n, c] of islands) {
        const rug = put(n % 2 ? "rug_rectangle_A" : "rug_rectangle_stripes_A", c.x, f.y + 0.05, c.z, Math.PI / 2, [1.2, 1, 1.75]);
        const tint = new THREE.Color(["#ffffff", "#a9cfe6", "#f2b99a", "#c4dfa6", "#d9b8e6"][n % 5]!);
        rug.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.material = tinted(m.material as THREE.MeshStandardMaterial, tint);
        });
      }
      put("lamp_standing", bx + bw - 0.5, f.y, f.zBack + 0.4, 0, 0.6);
      this.interiorLight(bx + bw / 2, f.y + 2.6, f.zBack + depth / 2, "#fff1d6");
      const top = k === t.floors.length - 1;
      r.timberFace("z", bx, 1, f.zBack, f.zFront - 0.1, f.y, 2.8);
      if (top) r.timberFace("x", f.zBack, 1, bx, bx + bw, f.y, 2.8, [], false);
      r.cap(bx - 0.3, f.zBack, 0.3, depth, f.y + 2.8);
      r.cap(bx + bw, f.zBack, 0.3, depth, f.y + 1.0);
      if (top) r.cap(bx - 0.3, f.zBack - 0.3, bw + 0.6, 0.3, f.y + 2.8);
      r.corbels(bx + 1.9, bx + bw, f.zFront, f.y);
      r.plinth(bx + bw + 0.3, f.zBack, f.zFront);
    });
  }

  /**
   * Merges the décor that never moves into one mesh per material: from ~1000 draw calls to ~100.
   * Left apart: what can be clicked (userData.id), what moves (userData.dynamic), see-through things,
   * instanced and skinned meshes.
   */
  private mergeStatic() {
    const S = this.stage;
    S.updateMatrixWorld(true);
    // baked in the stage's own space: a building of a hamlet may already stand elsewhere on the island
    const toStage = S.matrixWorld.clone().invert();
    const groups = new Map<string, { mat: THREE.Material; cast: boolean; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
    S.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(m.material)) return;
      for (let p: THREE.Object3D | null = m; p && p !== S; p = p.parent) if (p.userData.id || p.userData.dynamic || !p.visible) return;
      const mt = m.material as THREE.Material;
      if (mt.transparent || m.geometry.morphAttributes.position) return;
      const g = m.geometry;
      const attrs = ["position", "normal", "uv"].filter((n) => g.attributes[n]);
      if (!attrs.includes("position") || !attrs.includes("normal")) return;
      const key = `${mt.uuid}|${m.castShadow}|${attrs.join(",")}`;
      let grp = groups.get(key);
      if (!grp) groups.set(key, (grp = { mat: mt, cast: m.castShadow, geos: [], meshes: [] }));
      // plain float attributes (the models are quantized), indexed or not, baked in place
      const geo = new THREE.BufferGeometry();
      for (const n of attrs) {
        const a = g.attributes[n] as THREE.BufferAttribute;
        const out = new Float32Array(a.count * a.itemSize);
        for (let k = 0; k < a.count; k++) {
          out[k * a.itemSize] = a.getX(k);
          if (a.itemSize > 1) out[k * a.itemSize + 1] = a.getY(k);
          if (a.itemSize > 2) out[k * a.itemSize + 2] = a.getZ(k);
        }
        geo.setAttribute(n, new THREE.BufferAttribute(out, a.itemSize));
      }
      if (g.index) geo.setIndex(Array.from(g.index.array));
      else geo.setIndex(Array.from({ length: g.attributes.position!.count }, (_, k) => k));
      geo.applyMatrix4(toStage.clone().multiply(m.matrixWorld));
      grp.geos.push(geo);
      grp.meshes.push(m);
    });
    for (const grp of groups.values()) {
      if (grp.geos.length < 2) {
        grp.geos.forEach((g) => g.dispose());
        continue;
      }
      const merged = mergeGeometries(grp.geos, false);
      grp.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, grp.mat);
      mesh.castShadow = grp.cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.userData.merged = true;
      S.add(mesh);
      for (const m of grp.meshes) m.removeFromParent();
    }
    // What is left never moves either (but what is marked dynamic): its matrices are computed once
    // instead of every frame, and the groups the merge emptied go.
    const empty: THREE.Object3D[] = [];
    S.traverse((o) => {
      if (o !== S && o.type === "Group" && !o.children.length) empty.push(o);
    });
    for (const o of empty) o.removeFromParent();
    const freeze = (o: THREE.Object3D) => {
      if (o.userData.dynamic) return;
      o.matrixAutoUpdate = false;
      o.updateMatrix();
      for (const c of o.children) freeze(c);
    };
    for (const c of S.children) freeze(c);
  }

  /** Paths as irregular stone slabs with grass between them (one instanced mesh). */
  private flagstones(rects: { x: number; z: number; w: number; d: number; y?: number }[]) {
    const stones: { x: number; y: number; z: number; sx: number; sz: number; r: number; c: number }[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const r of rects) {
      for (let x = r.x + 0.35; x < r.x + r.w; x += 0.62 + rnd() * 0.08) {
        for (let z = r.z + 0.35; z < r.z + r.d; z += 0.62 + rnd() * 0.08) {
          stones.push({ x: x + (rnd() - 0.5) * 0.12, y: r.y ?? 0, z: z + (rnd() - 0.5) * 0.12, sx: 0.48 + rnd() * 0.12, sz: 0.48 + rnd() * 0.12, r: (rnd() - 0.5) * 0.5, c: Math.floor(rnd() * 4) });
        }
      }
    }
    const geo = new THREE.CylinderGeometry(0.5, 0.52, 0.06, 7);
    const mesh = new THREE.InstancedMesh(geo, mat("#ffffff", { roughness: 0.95 }), stones.length);
    const colors = ["#cdbf9f", "#bfb08f", "#d8ccb0", "#b5a888"].map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    stones.forEach((st, k) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), st.r);
      m.compose(new THREE.Vector3(st.x, st.y + 0.03, st.z), q, new THREE.Vector3(st.sx * 1.2, 1, st.sz * 1.2));
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, colors[st.c]!);
    });
    mesh.receiveShadow = true;
    this.stage.add(mesh);
  }

  /** Laptops of the basement islands, by "slot:seat": lit when an intern sits there. */
  private laptops = new Map<string, { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; key: string }>();

  /** The basement is furnished: an island of 6 small desks in each room's place. */
  private basementIslands() {
    const b = this.world!.basement;
    const yb = LEVEL_Y.B;
    this.laptops.clear();
    // a break corner in the basement: lockers, a vending machine, ping-pong, beanbags
    const front = b.z + b.d;
    const lockers = mat("#5b7f8c", { metalness: 0.3, roughness: 0.5 });
    for (let k = 0; k < 5; k++) {
      const l = new THREE.Mesh(roundBox(0.5, 1.9, 0.5), lockers);
      l.position.set(b.x + 0.6, yb + 0.95, front - 1.0 - k * 0.55);
      l.castShadow = true;
      this.stage.add(l);
    }
    const vending = new THREE.Mesh(roundBox(1.0, 1.9, 0.8), mat("#dc322f", { roughness: 0.4 }));
    vending.position.set(b.x + 0.75, yb + 0.95, front - 4.4);
    const vwin = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.1), mat("#fdf6e3", { emissive: "#bfe6f2", emissiveIntensity: 0.6 }));
    vwin.position.set(b.x + 1.26, yb + 1.15, front - 4.4);
    vwin.rotation.y = Math.PI / 2;
    vending.castShadow = true;
    this.stage.add(vending, vwin);
    const ping = new THREE.Group();
    ping.position.set(b.x + b.w * 0.45, yb, front - 2.6);
    const top = new THREE.Mesh(roundBox(2.7, 0.06, 1.5), mat("#2a7a4a", { roughness: 0.5 }));
    top.position.y = 0.76;
    const net = new THREE.Mesh(roundBox(0.03, 0.15, 1.6), mat("#fdf6e3"));
    net.position.y = 0.86;
    const line = new THREE.Mesh(roundBox(2.7, 0.005, 0.03), mat("#fdf6e3"));
    line.position.y = 0.795;
    for (const [lx, lz] of [[-1.2, -0.6], [1.2, -0.6], [-1.2, 0.6], [1.2, 0.6]] as const) {
      const leg = new THREE.Mesh(roundBox(0.06, 0.74, 0.06), mat("#2f3d42"));
      leg.position.set(lx, 0.37, lz);
      ping.add(leg);
    }
    top.castShadow = true;
    ping.add(top, net, line);
    this.stage.add(ping);
    for (const [bx, bz, c] of [[b.x + b.w * 0.75, front - 2.0, "#d33682"], [b.x + b.w * 0.75 + 1.1, front - 2.6, "#f2c14e"], [b.x + b.w * 0.75 + 0.3, front - 3.3, "#268bd2"]] as const) {
      const bag = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), mat(c, { roughness: 0.9 }));
      bag.scale.set(1, 0.6, 1);
      bag.position.set(bx, yb + 0.27, bz);
      bag.castShadow = true;
      this.stage.add(bag);
    }
    this.planter(b.x + b.w - 0.7, yb, front - 0.8);
    this.planter(b.x + 1.6, yb, b.z + 0.9);
    for (let slot = 0; slot < b.perRow * b.rows; slot++) {
      const room = bRoomPos(b, slot);
      // a rug under the island
      const rug = this.assets!.furniture.rug_rectangle_A.clone();
      rug.position.set(room.x + BROOM_W / 2, yb + 0.01, room.z + BROOM_D / 2);
      rug.scale.set(1.5, 1, 1.6);
      const tint = new THREE.Color(["#a9cfe6", "#f2b99a", "#c4dfa6", "#d9b8e6"][slot % 4]!);
      rug.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.material = tinted(m.material as THREE.MeshStandardMaterial, tint);
      });
      this.stage.add(rug);
      for (let k = 0; k < BROOM_MAX; k++) {
        const { pos, facing } = bDesk(room, k);
        const desk = this.assets!.furniture.table_medium.clone();
        desk.scale.set(0.6, 0.74, 0.42);
        desk.position.copy(pos);
        const chair = this.assets!.furniture.chair_A.clone();
        chair.scale.setScalar(0.66);
        chair.rotation.y = facing > 0 ? Math.PI : 0;
        chair.position.set(pos.x, pos.y, pos.z + facing * 0.72);
        // a laptop facing the chair
        const lap = new THREE.Group();
        lap.position.set(pos.x, pos.y + 0.74, pos.z + facing * 0.08);
        lap.rotation.y = facing > 0 ? 0 : Math.PI;
        const metal = mat("#93a1a1", { roughness: 0.4 });
        const base = new THREE.Mesh(roundBox(0.36, 0.02, 0.25), metal);
        base.position.set(0, 0.01, 0.06);
        const lid = new THREE.Mesh(roundBox(0.36, 0.24, 0.015), metal);
        lid.position.set(0, 0.13, -0.07);
        lid.rotation.x = -0.25;
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 100;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const g = canvas.getContext("2d")!;
        g.fillStyle = "#0b1418";
        g.fillRect(0, 0, 160, 100);
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.2), new THREE.MeshStandardMaterial({ color: "#000000", emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 1.1 }));
        glow.position.set(0, 0.13, -0.06);
        glow.rotation.x = -0.25;
        base.castShadow = lid.castShadow = true;
        lap.add(base, lid, glow);
        this.stage.add(desk, chair, lap);
        this.laptops.set(`${slot}:${k}`, { canvas, tex, key: "" });
      }
    }
  }

  /** A lit sign: a canvas texture on a framed panel, brighter at night. Returns a redraw. */
  private signMats: THREE.MeshStandardMaterial[] = [];
  private signboard(
    title: string,
    sub: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    style: { bg: string; fg: string; frame?: string; serif?: boolean; glow?: number } = { bg: "#cb4b16", fg: "#fdf6e3", serif: true },
    parent: THREE.Object3D = this.stage,
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = Math.max(64, Math.round((1024 * height) / width));
    const g = canvas.getContext("2d")!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const draw = (t: string, st: string) => {
      const W = canvas.width;
      const H = canvas.height;
      g.fillStyle = style.bg;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = style.fg;
      g.globalAlpha = 0.8;
      g.lineWidth = Math.max(4, H * 0.04);
      g.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H - H * 0.16);
      g.globalAlpha = 1;
      g.fillStyle = style.fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const family = style.serif ? 'Georgia, "Times New Roman", serif' : "-apple-system, Helvetica, sans-serif";
      let size = Math.round(H * (st ? 0.42 : 0.55));
      g.font = `800 ${size}px ${family}`;
      while (g.measureText(t).width > W - H * 0.5 && size > 16) {
        size -= 3;
        g.font = `800 ${size}px ${family}`;
      }
      g.fillText(t, W / 2, st ? H * 0.42 : H / 2);
      if (st) {
        let sub = Math.round(H * 0.17);
        g.font = `600 ${sub}px -apple-system, Helvetica, sans-serif`;
        const spaced = st.toUpperCase().split("").join(" ");
        while (g.measureText(spaced).width > W - H * 0.5 && sub > 10) {
          sub -= 2;
          g.font = `600 ${sub}px -apple-system, Helvetica, sans-serif`;
        }
        g.fillText(spaced, W / 2, H * 0.76);
      }
      tex.needsUpdate = true;
    };
    draw(title, sub);
    const face = new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.6 });
    face.userData.glow = style.glow ?? 1;
    this.signMats.push(face);
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    const frame = new THREE.Mesh(roundBox(width + 0.1, height + 0.1, 0.08), mat(style.frame ?? "#2f3d42", { metalness: 0.3, roughness: 0.5 }));
    frame.castShadow = true;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), face);
    panel.position.z = 0.041;
    grp.add(frame, panel);
    parent.add(grp);
    let last = `${title}|${sub}`;
    return {
      group: grp,
      redraw: (t: string, st = "") => {
        if (`${t}|${st}` === last) return;
        last = `${t}|${st}`;
        draw(t, st);
      },
    };
  }

  /** A wooden signpost planted in the ground. */
  private signpost(text: string, x: number, z: number, rotY: number) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.9, 8), mat("#6b4a2f"));
    post.position.set(x, 0.95, z);
    post.castShadow = true;
    this.stage.add(post);
    this.signboard(text, "", x, 1.55, z + 0.05, rotY, 1.5, 0.45, { bg: "#a0673a", fg: "#fdf6e3", frame: "#6b4a2f", serif: true, glow: 0.4 });
  }

  // --- wall decoration -------------------------------------------------------------------------

  private clocks: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }[] = [];

  /** A canvas-textured panel on a wall (poster, painting, board…). */
  private wallPanel(x: number, y: number, z: number, rotY: number, w: number, h: number, paint: (g: CanvasRenderingContext2D, W: number, H: number) => void, frame = "#3a2a1c", emissive = 0.15) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = Math.round((512 * h) / w);
    const g = canvas.getContext("2d")!;
    paint(g, canvas.width, canvas.height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    const fr = new THREE.Mesh(roundBox(w + 0.08, h + 0.08, 0.05), mat(frame, { roughness: 0.6 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: emissive, roughness: 0.7 }));
    face.position.z = 0.026;
    fr.castShadow = true;
    grp.add(fr, face);
    this.stage.add(grp);
    return { canvas, tex };
  }

  private wallClock(x: number, y: number, z: number, rotY: number) {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 32), mat("#2f3d42", { metalness: 0.4 }));
    rim.rotation.x = Math.PI / 2;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.3, 32), new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.2 }));
    face.position.z = 0.032;
    grp.add(rim, face);
    this.stage.add(grp);
    this.clocks.push({ canvas, tex });
  }

  /** Clocks show the real time (or ?hour=). */
  private drawClocks(hour: number) {
    for (const c of this.clocks) {
      const g = c.canvas.getContext("2d")!;
      g.fillStyle = "#fdf6e3";
      g.beginPath();
      g.arc(128, 128, 126, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#073642";
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        g.lineWidth = k % 3 ? 4 : 9;
        g.beginPath();
        g.moveTo(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100);
        g.lineTo(128 + Math.sin(a) * 116, 128 - Math.cos(a) * 116);
        g.stroke();
      }
      const hand = (a: number, len: number, wdt: number, color: string) => {
        g.strokeStyle = color;
        g.lineWidth = wdt;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(128, 128);
        g.lineTo(128 + Math.sin(a) * len, 128 - Math.cos(a) * len);
        g.stroke();
      };
      hand(((hour % 12) / 12) * Math.PI * 2, 62, 12, "#073642");
      hand(((hour % 1) * 60 / 60) * Math.PI * 2, 92, 7, "#073642");
      g.fillStyle = "#cb4b16";
      g.beginPath();
      g.arc(128, 128, 9, 0, Math.PI * 2);
      g.fill();
      c.tex.needsUpdate = true;
    }
  }

  /** Posters, paintings, boards along a wall from x0 to x1 (at z, facing +z), one every ~3.4 m. */
  private decorateWall(x0: number, x1: number, y: number, z: number, seed: number, items: string[], spacing = 3.4) {
    const n = Math.max(0, Math.floor((x1 - x0) / spacing));
    for (let k = 0; k < n; k++) {
      const x = x0 + (x1 - x0) * ((k + 0.5) / n);
      this.wallItem(items[(k + seed) % items.length]!, x, y, z, 0);
    }
  }

  /**
   * A wall thickened by a cladding, with windows set deep into it: the cladding is built around
   * the openings, so their sides form real reveals. Each opening shows an animated vista.
   */
  private recessedWall(x0: number, x1: number, yBase: number, height: number, zFace: number, color: string, wins: { kind: string; x: number }[], wy: number, ww: number, wh: number) {
    const T = 0.42;
    const m = mat(color, { roughness: 0.9 });
    const add = (x: number, y: number, w: number, h: number) => {
      if (w <= 0.01 || h <= 0.01) return;
      const mesh = new THREE.Mesh(roundBox(w, h, T), m);
      mesh.position.set(x + w / 2, y + h / 2, zFace + T / 2);
      mesh.castShadow = mesh.receiveShadow = true;
      this.stage.add(mesh);
    };
    const bottom = wy - wh / 2;
    const top = wy + wh / 2;
    add(x0, yBase, x1 - x0, bottom - yBase);
    add(x0, top, x1 - x0, yBase + height - top);
    let cx = x0;
    for (const win of [...wins].sort((a, b) => a.x - b.x)) {
      add(cx, bottom, win.x - ww / 2 - cx, wh);
      cx = win.x + ww / 2;
      this.vistaPane(win.kind, win.x, wy, ww, wh, zFace, T);
    }
    add(cx, bottom, x1 - cx, wh);
  }

  private vistaPane(kind: string, x: number, y: number, w: number, h: number, zFace: number, T: number) {
    const canvas = document.createElement("canvas");
    canvas.height = 272;
    canvas.width = Math.round((272 * w) / h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    scene.position.set(x, y, zFace + 0.01);
    this.stage.add(scene);
    // a slim frame and the glass, deep in the opening; a sill at its foot
    const metal = mat("#2f3d42", { metalness: 0.4, roughness: 0.4 });
    const fz = zFace + T - 0.14;
    for (const [fx, fy, fw, fh] of [[x, y + h / 2 - 0.03, w, 0.06], [x, y - h / 2 + 0.03, w, 0.06], [x - w / 2 + 0.03, y, 0.06, h], [x + w / 2 - 0.03, y, 0.06, h], [x, y, 0.05, h]] as const) {
      const bar = new THREE.Mesh(roundBox(fw, fh, 0.05), metal);
      bar.position.set(fx, fy, fz);
      this.stage.add(bar);
    }
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: "#cfeef7", transparent: true, opacity: 0.12, roughness: 0.05, depthWrite: false }));
    glass.position.set(x, y, fz + 0.02);
    const sill = new THREE.Mesh(roundBox(w + 0.2, 0.06, 0.22), mat("#efe6d2"));
    sill.position.set(x, y - h / 2 - 0.03, zFace + T + 0.05);
    sill.castShadow = true;
    this.stage.add(glass, sill);
    this.vistas.push({ canvas, tex, kind });
    this.drawVista(this.vistas.at(-1)!, 0);
  }

  /** Windows into improbable worlds behind the ground floor's back wall, animated. */
  private vistas: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; kind: string }[] = [];
  private lastVista = 0;

  private drawVista(v: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; kind: string }, t: number) {
    const g = v.canvas.getContext("2d")!;
    const W = v.canvas.width;
    const H = v.canvas.height;
    const emoji = (e: string, x: number, y: number, size: number, flip = false) => {
      g.save();
      g.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.translate(x, y);
      if (flip) g.scale(-1, 1);
      g.fillText(e, 0, 0);
      g.restore();
    };
    const sky = (a: string, b: string) => {
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, a);
      gr.addColorStop(1, b);
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
    };
    switch (v.kind) {
      case "jurassic": {
        sky("#f7a35c", "#ffe2a8");
        g.fillStyle = "#6b3d2e";
        g.beginPath();
        g.moveTo(W * 0.55, H * 0.62);
        g.lineTo(W * 0.75, H * 0.18);
        g.lineTo(W * 0.95, H * 0.62);
        g.fill();
        for (let k = 0; k < 4; k++) {
          g.fillStyle = `rgba(90,80,80,${0.5 - k * 0.1})`;
          g.beginPath();
          g.arc(W * 0.75 + Math.sin(t + k) * 8, H * 0.15 - k * 16 - ((t * 10) % 16), 12 + k * 5, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = "#4d7a2a";
        g.fillRect(0, H * 0.62, W, H * 0.38);
        const dx = ((t * 40) % (W + 160)) - 80;
        emoji("🦖", dx, H * 0.6 + Math.abs(Math.sin(t * 6)) * -6, 96, true);
        emoji("🦕", W - ((t * 15) % (W + 160)) + 60, H * 0.68, 70);
        emoji("🌴", W * 0.12, H * 0.62, 80);
        emoji("🌿", W * 0.45, H * 0.85, 50);
        emoji("🦅", ((t * 60) % (W + 80)) - 40, H * 0.22 + Math.sin(t * 2) * 10, 34, true);
        break;
      }
      case "pool": {
        g.fillStyle = "#e8f4f8";
        g.fillRect(0, 0, W, H * 0.35);
        g.strokeStyle = "#bcd6df";
        for (let x = 0; x < W; x += 24) g.strokeRect(x, 0, 24, H * 0.35);
        const water = g.createLinearGradient(0, H * 0.35, 0, H);
        water.addColorStop(0, "#5fd0f2");
        water.addColorStop(1, "#1a7bb8");
        g.fillStyle = water;
        g.fillRect(0, H * 0.35, W, H * 0.65);
        g.strokeStyle = "rgba(255,255,255,.6)";
        g.lineWidth = 3;
        for (let k = 0; k < 5; k++) {
          g.beginPath();
          for (let x = 0; x <= W; x += 8) g.lineTo(x, H * (0.45 + k * 0.12) + Math.sin(x / 22 + t * 3 + k) * 4);
          g.stroke();
        }
        emoji("🦆", W * 0.3 + Math.sin(t * 0.7) * 50, H * 0.42 + Math.sin(t * 3) * 3, 46);
        emoji("🏊", ((t * 35) % (W + 120)) - 60, H * 0.7, 54);
        emoji("🛟", W * 0.82, H * 0.45 + Math.sin(t * 2.4) * 4, 40);
        g.fillStyle = "#073642";
        g.font = "700 16px -apple-system, sans-serif";
        g.fillText(tr("scene.pool"), 10, 22);
        break;
      }
      case "aquarium": {
        sky("#0b4f7a", "#03213a");
        for (let k = 0; k < 14; k++) {
          const bx = (k * 53) % W;
          const by = H - ((t * 40 + k * 37) % H);
          g.strokeStyle = "rgba(200,240,255,.7)";
          g.beginPath();
          g.arc(bx + Math.sin(t * 2 + k) * 4, by, 3 + (k % 3), 0, Math.PI * 2);
          g.stroke();
        }
        g.fillStyle = "#c2a266";
        g.fillRect(0, H * 0.86, W, H * 0.14);
        emoji("🐠", ((t * 50) % (W + 80)) - 40, H * 0.3, 44, true);
        emoji("🐟", W - ((t * 35 + 100) % (W + 80)) + 40, H * 0.55, 40);
        emoji("🐙", W * 0.7, H * 0.78 + Math.sin(t * 1.5) * 6, 52);
        emoji("🦈", ((t * 22 + 200) % (W + 200)) - 100, H * 0.42, 70, true);
        emoji("🪸", W * 0.15, H * 0.84, 48);
        break;
      }
      case "mushrooms": {
        sky("#120a2a", "#24124a");
        for (let k = 0; k < 18; k++) {
          const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.5 + k));
          g.fillStyle = `rgba(150,255,220,${a * 0.6})`;
          g.beginPath();
          g.arc((k * 67) % W, (k * 41) % (H * 0.6), 2, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = "#2b1d40";
        g.fillRect(0, H * 0.78, W, H * 0.22);
        for (const [mx, sz] of [[0.15, 70], [0.38, 48], [0.6, 86], [0.85, 56]] as const) {
          g.save();
          g.shadowColor = "#7dfcd2";
          g.shadowBlur = 20 + Math.sin(t * 2 + mx * 10) * 10;
          emoji("🍄", W * mx, H * 0.7, sz);
          g.restore();
        }
        emoji("🐌", ((t * 8) % (W + 60)) - 30, H * 0.86, 30);
        emoji("🦇", W * 0.5 + Math.sin(t * 1.7) * 120, H * 0.2 + Math.sin(t * 3.1) * 14, 30);
        break;
      }
      case "lava": {
        sky("#3a0d05", "#ff6a1a");
        g.fillStyle = "#ff9a2e";
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          for (let x = 0; x <= W; x += 8) g.lineTo(x, H * (0.62 + k * 0.1) + Math.sin(x / 28 + t * 1.5 + k) * 6);
          g.lineTo(W, H);
          g.lineTo(0, H);
          g.fillStyle = ["#ff9a2e", "#ff6a1a", "#e2400f", "#b82a0a"][k]!;
          g.fill();
        }
        for (let k = 0; k < 6; k++) {
          const by = H * 0.8 - ((t * 25 + k * 40) % (H * 0.5));
          g.fillStyle = "rgba(255,220,120,.8)";
          g.beginPath();
          g.arc((k * 71 + 30) % W, by, 5 + (k % 3) * 2, 0, Math.PI * 2);
          g.fill();
        }
        emoji("🦔", ((t * 20) % (W + 80)) - 40, H * 0.45, 40);
        emoji("🌋", W * 0.8, H * 0.3, 54);
        g.fillStyle = "#fff1c4";
        g.font = "800 16px Georgia, serif";
        g.fillText(tr("scene.earth"), 10, 22);
        break;
      }
      case "ants": {
        sky("#9c6b3f", "#6b4a2f");
        g.strokeStyle = "#4d3420";
        g.lineWidth = 16;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(20, 40);
        g.bezierCurveTo(W * 0.3, 60, W * 0.2, H * 0.6, W * 0.55, H * 0.55);
        g.bezierCurveTo(W * 0.8, H * 0.5, W * 0.7, H * 0.9, W - 20, H * 0.85);
        g.stroke();
        g.fillStyle = "#4d3420";
        for (const [cx, cy, r] of [[W * 0.55, H * 0.55, 34], [W * 0.2, H * 0.78, 26], [W * 0.82, H * 0.3, 28]] as const) {
          g.beginPath();
          g.ellipse(cx, cy, r * 1.4, r, 0, 0, Math.PI * 2);
          g.fill();
        }
        for (let k = 0; k < 6; k++) {
          const f = (t * 0.08 + k / 6) % 1;
          const x = 20 + f * (W - 40);
          const y = 40 + Math.sin(f * Math.PI) * H * 0.45 + f * H * 0.3;
          emoji("🐜", x, y, 22, k % 2 === 0);
        }
        emoji("👑", W * 0.55, H * 0.52, 30);
        emoji("🍰", W * 0.82, H * 0.3, 30);
        break;
      }
      case "ghosts": {
        sky("#0a0f1c", "#141c2e");
        for (let r = 0; r < 3; r++) {
          g.fillStyle = "#1f2a3d";
          g.fillRect(20 + r * 120, 30, 90, H * 0.7);
          for (let k = 0; k < 12; k++) {
            const on = Math.sin(t * 7 + k * 1.7 + r) > 0.2;
            g.fillStyle = on ? (k % 3 ? "#4cff7a" : "#ffb02e") : "#22303f";
            g.fillRect(32 + r * 120 + (k % 4) * 18, 44 + Math.floor(k / 4) * 50, 8, 5);
          }
        }
        g.globalAlpha = 0.6 + 0.3 * Math.sin(t * 2);
        emoji("👻", W * 0.5 + Math.sin(t * 0.9) * 130, H * 0.45 + Math.sin(t * 1.7) * 30, 56);
        g.globalAlpha = 1;
        emoji("🕯️", W * 0.9, H * 0.85, 28);
        g.fillStyle = "#8ecae6";
        g.font = "700 14px ui-monospace, monospace";
        g.fillText(tr("scene.servers"), 10, 20);
        break;
      }
      case "chocolate": {
        sky("#ffb7d5", "#ffe6f0");
        g.fillStyle = "#7b4a2a";
        g.beginPath();
        g.moveTo(0, H * 0.6);
        for (let x = 0; x <= W; x += 8) g.lineTo(x, H * 0.62 + Math.sin(x / 30 + t * 2) * 5);
        g.lineTo(W, H);
        g.lineTo(0, H);
        g.fill();
        g.strokeStyle = "#a0673a";
        g.lineWidth = 3;
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          for (let x = 0; x <= W; x += 8) g.lineTo(x, H * (0.72 + k * 0.08) + Math.sin(x / 25 - t * 3 + k) * 3);
          g.stroke();
        }
        emoji("🍭", W * 0.12, H * 0.45, 64);
        emoji("🍭", W * 0.88, H * 0.42, 52);
        emoji("🍫", ((t * 30) % (W + 80)) - 40, H * 0.75, 36);
        emoji("🍬", W * 0.5 + Math.sin(t) * 60, H * 0.25 + Math.cos(t * 1.3) * 10, 34);
        g.fillStyle = "#7b2a52";
        g.font = "800 18px Georgia, serif";
        g.textAlign = "center";
        g.fillText(tr("scene.chocolate"), W / 2, 24);
        g.textAlign = "left";
        break;
      }
    }
    v.tex.needsUpdate = true;
  }

  private wallItem(kind: string, x: number, y: number, z: number, rotY: number) {
    const font = (g: CanvasRenderingContext2D, wgt: number, px: number, serif = false) =>
      (g.font = `${wgt} ${px}px ${serif ? 'Georgia, "Times New Roman", serif' : "-apple-system, Helvetica, sans-serif"}`);
    switch (kind) {
      case "clock":
        this.wallClock(x, y + 0.5, z + 0.04, rotY);
        break;
      case "shipit":
        this.wallPanel(x, y, z + 0.03, rotY, 1.0, 1.35, (g, W, H) => {
          g.fillStyle = "#073642";
          g.fillRect(0, 0, W, H);
          g.fillStyle = "#cb4b16";
          g.beginPath();
          g.arc(W / 2, H * 0.42, W * 0.32, 0, Math.PI * 2);
          g.fill();
          g.font = `${W * 0.3}px serif`;
          g.textAlign = "center";
          g.fillText("🚀", W / 2, H * 0.52);
          g.fillStyle = "#fdf6e3";
          font(g, 900, W * 0.16);
          g.fillText("SHIP IT", W / 2, H * 0.86);
        });
        break;
      case "works":
        this.wallPanel(x, y, z + 0.03, rotY, 1.3, 0.95, (g, W, H) => {
          g.fillStyle = "#f7f1de";
          g.fillRect(0, 0, W, H);
          g.strokeStyle = "#b58900";
          g.lineWidth = 10;
          g.strokeRect(16, 16, W - 32, H - 32);
          g.fillStyle = "#073642";
          g.textAlign = "center";
          font(g, 700, W * 0.06, true);
          g.fillText(tr("scene.certificate"), W / 2, H * 0.24);
          font(g, 800, W * 0.085, true);
          g.fillText(tr("scene.works1"), W / 2, H * 0.48);
          g.fillText(tr("scene.works2"), W / 2, H * 0.64);
          g.fillStyle = "#dc322f";
          g.beginPath();
          g.arc(W * 0.8, H * 0.8, H * 0.1, 0, Math.PI * 2);
          g.fill();
        }, "#b58900");
        break;
      case "art":
        this.wallPanel(x, y, z + 0.03, rotY, 1.2, 0.9, (g, W, H) => {
          g.fillStyle = "#eee8d5";
          g.fillRect(0, 0, W, H);
          const cs = ["#cb4b16", "#268bd2", "#b58900", "#2aa198", "#d33682", "#073642"];
          for (let k = 0; k < 7; k++) {
            g.fillStyle = cs[(k + Math.floor(x)) % cs.length]!;
            const r = ((k * 37 + x * 13) % 60) + 30;
            if (k % 2) g.fillRect(((k * 71 + x * 29) % (W - r)), ((k * 53) % (H - r)), r * 1.3, r);
            else {
              g.beginPath();
              g.arc((k * 97 + x * 31) % W, (k * 61 + 40) % H, r * 0.8, 0, Math.PI * 2);
              g.fill();
            }
          }
        });
        break;
      case "cork": {
        const grp = new THREE.Group();
        grp.position.set(x, y, z + 0.03);
        grp.rotation.y = rotY;
        const board = new THREE.Mesh(roundBox(1.6, 1.0, 0.05), mat("#c49a6c", { roughness: 1 }));
        const frame = new THREE.Mesh(roundBox(1.7, 1.1, 0.04), mat("#6b4a2f"));
        frame.position.z = -0.01;
        grp.add(frame, board);
        const notes = ["#f2c14e", "#8ecae6", "#f4a261", "#b5d334", "#ff9ec7"];
        for (let k = 0; k < 9; k++) {
          const note = new THREE.Mesh(roundBox(0.22, 0.22, 0.01), mat(notes[k % notes.length]!));
          note.position.set(-0.6 + (k % 5) * 0.3 + ((k * 7) % 3) * 0.02, 0.25 - Math.floor(k / 5) * 0.42 + ((k * 5) % 3) * 0.03, 0.03);
          note.rotation.z = (((k * 13) % 7) - 3) * 0.04;
          grp.add(note);
        }
        this.stage.add(grp);
        break;
      }
      case "plant": {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.5, 12), mat("#b5652b"));
        pot.position.set(x, y - 1.4 + 0.25, z + 0.4);
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 2), mat("#4f8f35", { roughness: 0.85 }));
        bush.position.set(x, y - 1.4 + 0.8, z + 0.4);
        pot.castShadow = bush.castShadow = true;
        this.stage.add(pot, bush);
        break;
      }
    }
  }

  /** The Traverse: the portal interns arrive by and leave through. */
  private traverse: { swirl: THREE.Mesh; runes: THREE.Mesh; light: THREE.PointLight; motes: THREE.Mesh[]; at: THREE.Vector3 } | null = null;
  private traverseFlash = 0;

  private buildTraverse(p: THREE.Vector3) {
    const g = new THREE.Group();
    g.position.copy(p);
    const stone = mat("#b9b2a0", { roughness: 0.95 });
    const gold = mat("#d4a52c", { metalness: 0.7, roughness: 0.3 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.75, 0.3, 36), stone);
    base.position.y = 0.15;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 2.05, 0.12, 36), stone);
    step.position.y = 0.06;
    const runeMat = new THREE.MeshStandardMaterial({ color: "#000000", emissive: "#5ee7ff", emissiveIntensity: 1.2, transparent: true, opacity: 0.9 });
    const runes = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.35, 6, 1), runeMat);
    runes.rotation.x = -Math.PI / 2;
    runes.position.y = 0.31;
    // the ring faces the path, which arrives along x: interns walk through it
    for (const dz of [-1.3, 1.3]) {
      const pillar = new THREE.Mesh(roundBox(0.4, 1.7, 0.4), stone);
      pillar.position.set(0, 1.1, dz);
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), gold);
      cap.position.set(0, 2.15, dz);
      g.add(pillar, cap);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 14, 56), gold);
    ring.position.y = 1.75;
    ring.rotation.y = Math.PI / 2;
    // the swirl: a spiral drawn on a canvas, glowing, turning
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const c = canvas.getContext("2d")!;
    const grad = c.createRadialGradient(128, 128, 4, 128, 128, 128);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(120,240,255,.95)");
    grad.addColorStop(0.8, "rgba(40,120,220,.6)");
    grad.addColorStop(1, "rgba(40,120,220,0)");
    c.fillStyle = grad;
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = "rgba(255,255,255,.75)";
    c.lineWidth = 5;
    for (let arm = 0; arm < 4; arm++) {
      c.beginPath();
      for (let k = 0; k < 90; k++) {
        const a = arm * (Math.PI / 2) + k * 0.09;
        const r = 6 + k * 1.25;
        const x = 128 + Math.cos(a) * r;
        const y = 128 + Math.sin(a) * r;
        if (k) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const swirl = new THREE.Mesh(
      new THREE.CircleGeometry(1.05, 48),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
    );
    swirl.position.y = 1.75;
    swirl.rotation.y = Math.PI / 2;
    const light = new THREE.PointLight("#5ee7ff", 3, 9, 1.4);
    light.position.y = 1.7;
    this.otherLights.push(light);
    const motes: THREE.Mesh[] = [];
    for (let k = 0; k < 16; k++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: k % 3 ? "#9ff3ff" : "#ffe08a" }));
      motes.push(m);
      g.add(m);
    }
    for (const m of [base, step, ring]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    const prop = this.assets!.props?.traverse;
    if (prop) {
      // the pack's stonework replaces base, step, pillars, caps and ring
      g.children.filter((o) => !motes.includes(o as THREE.Mesh)).forEach((o) => g.remove(o));
      g.add(prop.clone(), runes, swirl, light);
    } else g.add(base, step, runes, ring, swirl, light);
    this.stage.add(g);
    g.userData.dynamic = true; // it turns: not merged with the static décor
    this.traverse = { swirl, runes, light, motes, at: p.clone() };
  }

  private animateTraverse(t: number, dt: number) {
    const z = this.traverse;
    if (!z) return;
    z.swirl.rotation.z += dt * 1.6;
    z.runes.rotation.z -= dt * 0.4;
    this.traverseFlash = Math.max(0, this.traverseFlash - dt * 1.5);
    z.light.intensity = 3 + Math.sin(t * 3) * 0.8 + this.traverseFlash * 14;
    const s = 1 + this.traverseFlash * 0.25;
    z.swirl.scale.set(s, s, s);
    // seen from afar in a hamlet, the motes are a few pixels: sixteen draw calls each portal for nothing
    const far = this.parent !== null && !this.lit;
    z.motes.forEach((m, k) => {
      m.visible = !far;
      if (far) return;
      const f = (t * 0.35 + k / z.motes.length) % 1;
      const a = k * 2.4 + t * 0.8;
      const r = 1.3 - f * 0.6;
      m.position.set(Math.cos(a) * r, 0.35 + f * 2.6, Math.sin(a) * r);
      m.scale.setScalar(1 - f);
    });
  }

  /** The receptionist: not an agent, just someone who welcomes people and tells jokes. */
  private host: {
    root: THREE.Group;
    mixer: THREE.AnimationMixer;
    bubbleEl: HTMLDivElement;
    tagEl: HTMLDivElement;
    hit: THREE.Mesh;
    actions: Map<Clip, THREE.AnimationAction>;
    talkUntil: number;
    talking: boolean;
  } | null = null;

  /** The receptionist speaks for a while: she animates while talking, then rests. */
  hostTalk(ms: number) {
    if (this.host) this.host.talkUntil = performance.now() + ms;
  }

  private removeHost() {
    if (!this.host) return;
    this.scene.remove(this.host.root);
    this.disposeWalker(this.host);
    this.host.bubbleEl.remove();
    this.host.tagEl.remove();
    this.host = null;
  }

  private spawnHost(pos: THREE.Vector3, rot = 0) {
    this.removeHost();
    const { root, mixer, actions, bubbleEl } = this.figure("#d33682", "#2f3d42", 1, "Paulette");
    root.position.copy(pos);
    root.rotation.y = rot;
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.95;
    hit.userData.id = "host";
    root.add(hit);
    const tagEl = document.createElement("div");
    tagEl.className = "o3-tag o3-host";
    this.pickable(tagEl, "host");
    tagEl.innerHTML = '<span class="o3-name"><i></i>Paulette</span>';
    const tag = new CSS2DObject(tagEl);
    tag.position.set(0, HEAD + 0.35, 0);
    tag.center.set(0.5, 1);
    root.add(tag);
    this.scene.add(root);
    actions.get("Sitting_Idle_Loop")?.play();
    if (season() === "xmas") {
      this.addHat(root);
      tag.position.y += 0.3 * PACK.hatScale; // above the pompom
    }
    this.host = { root, mixer, bubbleEl, tagEl, hit, actions, talkUntil: 0, talking: false };
  }

  /** A soft ceiling light, on at night. */
  private interiorLight(x: number, y: number, z: number, color: string) {
    const l = new THREE.PointLight(color, 0, 9, 1.3);
    l.position.set(x, y, z);
    this.stage.add(l);
    this.lamps.push(l);
    this.ceiling.add(l);
  }

  private shadowAll(g: THREE.Object3D) {
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  private bench(x: number, y: number, z: number, rot: number) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rot;
    const prop = this.assets!.props?.bench;
    if (prop) {
      g.add(prop.clone());
      this.stage.add(g);
      return;
    }
    const wood = mat("#a0673a", { roughness: 0.8 });
    const iron = mat("#3a4a50", { roughness: 0.5, metalness: 0.4 });
    const seat = new THREE.Mesh(roundBox(1.6, 0.08, 0.5), wood);
    seat.position.y = 0.45;
    const back = new THREE.Mesh(roundBox(1.6, 0.45, 0.07), wood);
    back.position.set(0, 0.78, -0.24);
    for (const dx of [-0.7, 0.7]) {
      const leg = new THREE.Mesh(roundBox(0.06, 0.45, 0.45), iron);
      leg.position.set(dx, 0.22, 0);
      g.add(leg);
    }
    g.add(seat, back);
    this.shadowAll(g);
    this.stage.add(g);
  }

  private planter(x: number, y: number, z: number) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.28, 0.5, 12), mat("#b5652b"));
    pot.position.set(x, y + 0.25, z);
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 2), mat("#4f8f35", { roughness: 0.85 }));
    bush.position.set(x, y + 0.85, z);
    pot.castShadow = bush.castShadow = true;
    this.stage.add(pot, bush);
  }

  /** White for the snow on the trees: shown once the ground is white enough (see snowCover). */
  private treeSnow = own("#f4f8fb", { roughness: 1 });

  /**
   * Snow on a tree, in its own space: a layer on top of each clump of leaves, a coat on the upper
   * part of each tier of a fir. Merged with the static décor; the material shows or hides it.
   */
  private snowOnTree(g: THREE.Group, kind: number, cosy: boolean) {
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, sy = 1) => {
      const m = new THREE.Mesh(geo, this.treeSnow);
      m.position.set(x, y, z);
      m.scale.y = sy;
      m.castShadow = false;
      g.add(m);
    };
    // a shell over the top of a clump: centre (x, y, z), radius r, vertical squash of the clump
    const cap = (x: number, y: number, z: number, r: number, squash = 1) => add(new THREE.SphereGeometry(r * 1.05, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.36), x, y, z, squash * 1.04);
    // a coat on a cone (tier) from y0 (radius r0) to its tip at y1
    const coat = (y0: number, r0: number, y1: number, from = 0.42) => {
      const h = y1 - y0;
      const ys = y0 + h * from;
      const rs = r0 * (1 - from) + 0.05;
      add(new THREE.ConeGeometry(rs, y1 + 0.04 - ys, 14, 1, true), 0, (ys + y1 + 0.04) / 2, 0);
    };
    if (kind === 2) {
      if (cosy) for (let k = 0; k < 4; k++) coat(1.35 + k * 0.62, 1.35 - k * 0.27, 2.35 + k * 0.62); // art/props.py
      else for (let k = 0; k < 3; k++) coat(2.0 + k * 0.8 - 0.75, 1.3 - k * 0.3, 2.0 + k * 0.8 + 0.75);
      return;
    }
    // clumps as (x, height, depth, radius): the models' (art/props.py, Blender z up) or the primitives'
    const clumps: [number, number, number, number][] = !cosy
      ? [[0, 2.4, 0, 1.2], [0.55, 2.0, 0.2, 0.8], [-0.5, 2.1, -0.2, 0.85]]
      : kind === 1
        ? [[0, 2.5, 0, 1.2], [0.6, 2.3, -0.3, 0.7], [-0.55, 2.35, 0.3, 0.72], [0, 3.0, 0, 0.75]]
        : [[0, 2.55, 0, 1.15], [0.7, 2.2, -0.25, 0.75], [-0.65, 2.25, 0.2, 0.8], [0.2, 2.1, 0.6, 0.7], [-0.25, 2.85, -0.6, 0.7], [0.35, 3.15, -0.1, 0.6]];
    for (const [x, y, z, r] of clumps) cap(x, y, z, r, cosy ? 0.9 : 1);
  }

  private tree(p: THREE.Vector3, s: number, kind: number) {
    const g = new THREE.Group();
    g.position.copy(p);
    g.scale.setScalar(s);
    const props = this.assets!.props;
    if (props) {
      g.add((kind === 2 ? props.tree_pine : kind === 1 ? props.tree_apple : props.tree_oak).clone());
      g.rotation.y = (hash(`${p.x.toFixed(1)}:${p.z.toFixed(1)}`) % 360) * (Math.PI / 180); // not all alike
      this.snowOnTree(g, kind, true);
      this.stage.add(g);
      return;
    }
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.6, 8), mat("#7a4f2c"));
    trunk.position.y = 0.8;
    g.add(trunk);
    const leaf = mat(["#4f8f35", "#5fa043", "#3f7a33"][kind] ?? "#4f8f35", { roughness: 0.85 });
    if (kind === 2) {
      for (let k = 0; k < 3; k++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.3 - k * 0.3, 1.5, 8), leaf);
        cone.position.y = 2.0 + k * 0.8;
        g.add(cone);
      }
    } else {
      for (const [dx, dy, dz, r] of [[0, 2.4, 0, 1.2], [0.55, 2.0, 0.2, 0.8], [-0.5, 2.1, -0.2, 0.85]] as const) {
        const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), leaf);
        ball.position.set(dx, dy, dz);
        g.add(ball);
      }
    }
    this.snowOnTree(g, kind, false);
    this.shadowAll(g);
    this.stage.add(g);
  }

  /** A lamp post on the ground at p (p.y: the ground's height); `light`: it lights around at night. */
  private lampPost(p: THREE.Vector3, light = true) {
    const prop = this.assets!.props?.lamppost;
    const pole = prop ? prop.clone() : new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3, 8), mat("#2f3d42", { metalness: 0.5, roughness: 0.4 }));
    pole.position.set(p.x, p.y + (prop ? 0 : 1.5), p.z);
    pole.castShadow = true;
    const bulbMat = this.lampBulbs[0] ?? own("#fff1c4", { emissive: "#ffcf8a", emissiveIntensity: 0 });
    if (!this.lampBulbs.length) this.lampBulbs.push(bulbMat);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), bulbMat);
    head.position.set(p.x, p.y + 3.1, p.z);
    this.stage.add(pole, head);
    if (!light) return;
    const l = new THREE.PointLight("#ffcf8a", 0, 9, 1.4);
    l.position.set(p.x, p.y + 3.0, p.z);
    this.lamps.push(l);
    this.stage.add(l);
  }

  private fountainAt(p: THREE.Vector3) {
    const stone = mat("#cfc6b3", { roughness: 0.9 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.75, 0.5, 28), stone);
    basin.position.set(p.x, 0.25, p.z);
    this.water = own("#4aa3c7", { roughness: 0.1, metalness: 0.1, emissive: "#1d5d78", emissiveIntensity: 0.3 });
    const water = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.05, 28), this.water);
    water.position.set(p.x, 0.47, p.z);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.2, 12), stone);
    column.position.set(p.x, 0.9, p.z);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.4, 0.2, 18), stone);
    top.position.set(p.x, 1.5, p.z);
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.7, 10, 1, true), mat("#bfe6f2", { transparent: true, opacity: 0.7 }));
    jet.position.set(p.x, 1.95, p.z);
    for (const m of [basin, column, top]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    const prop = this.assets!.props?.fountain;
    if (prop) {
      const stoneWork = prop.clone();
      stoneWork.position.set(p.x, 0, p.z);
      this.stage.add(stoneWork, water, jet);
      return;
    }
    this.stage.add(basin, water, column, top, jet);
  }

  private whiteboard(x: number, y: number, z: number, team: string | null = null) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const metal = mat("#93a1a1", { roughness: 0.4, metalness: 0.3 });
    for (const dx of [-0.95, 0.95]) {
      const leg = new THREE.Mesh(roundBox(0.05, 1.9, 0.05), metal);
      leg.position.set(dx, 0.95, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    const frame = new THREE.Mesh(roundBox(2.0, 1.25, 0.05), metal);
    frame.position.set(0, 1.25, 0);
    frame.castShadow = true;
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 400;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.18), new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.25, roughness: 0.6 }));
    face.position.set(0, 1.25, 0.03);
    g.add(frame, face);
    this.stage.add(g);
    this.boards.push({ canvas, tex, team });
  }

  private monitor(id: string | null, x: number, y: number, z: number, rotY = 0) {
    const g = new THREE.Group();
    g.position.set(x, y + 0.74, z);
    g.rotation.y = rotY;
    const dark = gloss("#1d2b30", { roughness: 0.3, clearcoat: 1 });
    const stand = new THREE.Mesh(roundBox(0.08, 0.22, 0.06), dark);
    stand.position.y = 0.11;
    const frame = new THREE.Mesh(roundBox(0.78, 0.48, 0.05), dark);
    frame.position.y = 0.46;
    const canvas = document.createElement("canvas");
    canvas.width = id ? 320 : 1;
    canvas.height = id ? 184 : 1;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.MeshStandardMaterial({ color: "#000000", emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.7, roughness: 0.3 });
    // a spare desk's screen stays off (black, nothing ever drawn on it): one material for all of them
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.4), id ? m : mat("#000000", { roughness: 0.3 }));
    if (!id) {
      tex.dispose();
      m.dispose();
    }
    screen.position.set(0, 0.46, 0.027);
    const kb = new THREE.Mesh(roundBox(0.5, 0.025, 0.16), mat("#eee8d5"));
    kb.position.set(0, 0.013, 0.32);
    for (const o of [stand, frame, kb]) o.castShadow = true;
    g.add(stand, frame, screen, kb);
    this.stage.add(g);
    if (!id) return; // a spare desk: screen off
    // One invisible box answers for the whole desk (screen, keyboard, mug): the parts themselves stay
    // plain décor, merged with the rest (only the screen and the coffee, which change, are drawn apart).
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 0.62), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(0.05, 0.37, 0.15).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).add(g.position);
    hit.rotation.y = rotY;
    hit.userData.id = `screen:${id}`;
    this.stage.add(hit);
    // a mug beside the keyboard: the coffee left is the context left
    const mug = new THREE.Group();
    mug.position.set(0.34, 0, 0.3);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.11, 16, 1, true), gloss(["#fdf6e3", "#cb4b16", "#2aa198", "#f2c14e"][hash(id) % 4]!, { roughness: 0.25, side: THREE.DoubleSide }));
    cup.position.y = 0.055;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), cup.material);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = 0.002;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 6, 12, Math.PI), cup.material);
    handle.position.set(0.055, 0.06, 0);
    handle.rotation.z = -Math.PI / 2;
    const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 16), mat("#4a2c17", { roughness: 0.2 }));
    coffee.position.y = 0.05;
    coffee.scale.y = 0.1;
    coffee.userData.dynamic = true; // its level follows the context (sync)
    mug.add(cup, bottom, handle, coffee);
    g.add(mug);
    this.screens.set(id, { mat: m, canvas, tex, key: "", coffee });
  }

  private drawScreen(sc: Screen, c: Contact, away: boolean) {
    const doing = c.meta?.doing ?? "";
    const pct = contextPct(c.meta?.context);
    const key = `${c.status}|${away}|${doing}|${pct}`;
    if (sc.key === key) return;
    sc.key = key;
    const g = sc.canvas.getContext("2d")!;
    const { width: W, height: H } = sc.canvas;
    g.fillStyle = "#071a1f";
    g.fillRect(0, 0, W, H);
    if (away) {
      g.fillStyle = "#2a5560";
      g.font = "600 22px ui-monospace, Menlo, monospace";
      g.textAlign = "center";
      g.fillText(tr("scene.paused"), W / 2, H / 2 + 8);
      sc.tex.needsUpdate = true;
      return;
    }
    g.fillStyle = SCREEN[c.status];
    g.fillRect(0, 0, W, 30);
    g.fillStyle = "#071a1f";
    g.font = "800 17px ui-monospace, Menlo, monospace";
    g.textAlign = "left";
    const label = { working: tr("scene.screenWorking"), blocked: tr("scene.screenBlocked"), done: tr("scene.screenDone"), idle: tr("scene.screenIdle"), unknown: "?" }[c.status];
    g.fillText(label, 10, 21);
    g.fillStyle = "#d9e7e3";
    g.font = "500 19px ui-monospace, Menlo, monospace";
    const text = c.status === "blocked" ? tr("scene.question") : doing ? `$ ${tFixed(doing).replace(/^(\w+) · /, "$1 ")}` : "…";
    wrap(g, text, W - 20, pct === null ? 5 : 4).forEach((l, k) => g.fillText(l, 10, 58 + k * 25));
    if (pct !== null) {
      // the context window, as a bar along the bottom
      g.fillStyle = "#16343b";
      g.fillRect(10, H - 22, W - 20, 12);
      g.fillStyle = pct >= 85 ? "#ff5a52" : pct >= 60 ? "#f2c14e" : "#2aa198";
      g.fillRect(10, H - 22, ((W - 20) * pct) / 100, 12);
      g.fillStyle = "#8fb3ad";
      g.font = "600 13px ui-monospace, Menlo, monospace";
      g.textAlign = "right";
      g.fillText(`ctx ${pct}%`, W - 12, H - 28);
      g.textAlign = "left";
    }
    sc.tex.needsUpdate = true;
  }

  private drawBoard() {
    // each team building shows its own missions; the main HQ the rest
    const housed = new Set(this.world?.teams.map((t) => t.team) ?? []);
    for (const b of this.boards) {
      const rows = this.boardRows.filter((r) => (b.team ? r.team === b.team : !r.team || !housed.has(r.team)));
      this.drawOneBoard(b, rows, b.team);
    }
  }

  private drawOneBoard(b: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }, all: BoardRow[], team: string | null) {
    const g = b.canvas.getContext("2d")!;
    const { width: W, height: H } = b.canvas;
    g.fillStyle = "#f7f4ea";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#cb4b16";
    g.font = "800 30px -apple-system, Helvetica, sans-serif";
    g.textAlign = "left";
    g.fillText(team ? tr("scene.boardTeam", { team }) : tr("scene.board"), 22, 44);
    g.strokeStyle = "#cb4b16";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(22, 54);
    g.lineTo(300, 56);
    g.stroke();
    const rows = all.slice(0, 8);
    rows.forEach((r, k) => {
      const y = 92 + k * 40;
      const st = r.status.toLowerCase();
      g.fillStyle = /bloqu|attend|merge/.test(st) ? "#dc322f" : /cours|pilot/.test(st) ? "#b58900" : "#586e75";
      g.beginPath();
      g.arc(30, y - 7, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#073642";
      g.font = "500 21px -apple-system, Helvetica, sans-serif";
      g.fillText(r.title.length > 38 ? `${r.title.slice(0, 37)}…` : r.title, 46, y);
      g.fillStyle = "#74705f";
      g.font = "400 16px -apple-system, Helvetica, sans-serif";
      g.fillText(r.status.length > 46 ? `${r.status.slice(0, 45)}…` : r.status, 46, y + 17);
    });
    if (!rows.length) {
      g.fillStyle = "#93a1a1";
      g.font = "500 21px -apple-system, Helvetica, sans-serif";
      g.fillText(tr("scene.boardEmpty"), 22, 100);
    }
    if (all.length > rows.length) {
      g.fillStyle = "#93a1a1";
      g.fillText(tr("scene.boardMore", { n: all.length - rows.length }), 22, H - 18);
    }
    b.tex.needsUpdate = true;
  }

  // --- basement and interns --------------------------------------------------------------------

  /**
   * A free desk for an intern of `parentId`: next to its siblings if their island has room, else an
   * island nobody uses, else the first free desk. -1: the basement is full (it grows at the next sync).
   */
  private pickDesk(parentId: string): number {
    const seats = this.bSeats;
    const free = (k: number) => k >= 0 && k < seats.length && seats[k] === null;
    for (let k = 0; k < seats.length; k++) {
      if (!seats[k]?.startsWith(`${parentId}/`)) continue;
      const isl = Math.floor(k / BROOM_MAX);
      for (let d = 1; d < BROOM_MAX; d++) {
        for (const c of [k + d, k - d]) if (free(c) && Math.floor(c / BROOM_MAX) === isl) return c;
      }
    }
    for (let isl = 0; isl * BROOM_MAX < seats.length; isl++) {
      if (seats.slice(isl * BROOM_MAX, (isl + 1) * BROOM_MAX).every((x) => x === null)) return isl * BROOM_MAX;
    }
    return seats.indexOf(null);
  }

  private islandOf(slot: number) {
    return bRoomPos(this.world!.basement, slot);
  }

  private internSpot(i: InternObj): Spot {
    const room = this.islandOf(i.slot);
    const busy = Date.now() - i.sub.lastActivityAt < 90_000;
    return { pos: bSeat(room, i.seat), level: "B", rot: i.seat < BROOM_COLS ? Math.PI : 0, anim: busy ? "Sitting_Talking_Loop" : "Sitting_Idle_Loop", via: bSeatVia(room, i.seat) };
  }

  private syncInterns(rebuilt: boolean) {
    const direct = !this.internsReady || rebuilt;
    const wanted = new Set<string>();
    for (const c of this.contacts) for (const sub of c.interns) if (!sub.finished) wanted.add(`${c.id}/${sub.id}`);
    for (const i of this.interns.values()) if (!wanted.has(i.id) && !i.leaving) this.sendOut(i);
    let changed = false;
    let missing = 0;
    // agent by agent: after a rebuild the desks fill in order, so siblings sit side by side
    for (const c of this.contacts) {
      for (const sub of c.interns.filter((x) => !x.finished)) {
        const key = `${c.id}/${sub.id}`;
        let i = this.interns.get(key);
        if (!i) {
          const desk = this.pickDesk(c.id);
          if (desk < 0) {
            missing++;
            continue;
          }
          i = this.spawnIntern(key, c, sub, desk, direct);
          changed = true;
        }
        i.sub = sub;
        if (!i.leaving) i.target = this.internSpot(i);
        this.updateInternTag(i);
        this.drawLaptop(i);
      }
    }
    this.sizeBasement(wanted.size, missing);
    if (changed) this.cb.onScene?.();
    this.internsReady = true;
  }

  /**
   * The basement follows the interns: as many rows of islands as they need (a rebuild seats them
   * compactly). It grows at once; it shrinks only after 30 s with spare rows and nobody on the way
   * out, so it doesn't flicker when one leaves as another arrives.
   */
  private sizeBasement(count: number, missing: number) {
    const b = this.world!.basement;
    const need = Math.max(1, Math.ceil(count / (b.perRow * BROOM_MAX)));
    // one pending re-check at a time (a sooner one replaces a later one)
    const resync = (ms: number) => {
      const at = performance.now() + ms;
      if (this.basementTimer && this.basementTimer.at <= at) return;
      if (this.basementTimer) clearTimeout(this.basementTimer.id);
      this.basementTimer = {
        at,
        id: setTimeout(() => {
          this.basementTimer = null;
          if (this.world) this.sync();
        }, ms),
      };
    };
    if (missing > 0 || need > this.basementRows) {
      this.basementRows = Math.max(need, this.basementRows + (missing > 0 ? 1 : 0));
      this.shrinkAt = null;
      resync(0);
      return;
    }
    const walking = [...this.interns.values()].some((i) => i.leaving);
    if (need >= this.basementRows) {
      this.shrinkAt = null;
      return;
    }
    if (walking) {
      // nothing else will call back once they're gone: check again shortly
      this.shrinkAt = null;
      resync(5000);
      return;
    }
    const now = performance.now();
    if (this.shrinkAt === null) {
      this.shrinkAt = now + 30_000;
      resync(30_100);
    } else if (now >= this.shrinkAt) {
      this.shrinkAt = null;
      this.basementRows = need;
      resync(0);
    }
  }

  private internAisle(slot: number) {
    const b = this.world!.basement;
    return bAisleZ(b, Math.floor(slot / b.perRow));
  }

  private spawnIntern(key: string, parent: Contact, sub: Subagent, desk: number, direct: boolean): InternObj {
    const w = this.world!;
    const slot = Math.floor(desk / BROOM_MAX);
    const seat = desk % BROOM_MAX;
    const room = this.islandOf(slot);
    const parentTone = toneOf(parent);
    const tone = `#${new THREE.Color(parentTone).lerp(new THREE.Color("#ffffff"), 0.45).getHexString()}`;
    const { root, mixer, actions, bubbleEl } = this.figure(tone, "#586e75", 0.78, key, sub.first, "apprentice");
    const pos = bSeat(room, seat);
    root.position.copy(direct ? pos : w.gate);
    root.rotation.y = direct ? (seat < BROOM_COLS ? Math.PI : 0) : -Math.PI / 2;
    this.bSeats[desk] = key;

    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.45, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.72;
    hit.userData.id = parent.id;
    root.add(hit);
    const tagEl = document.createElement("div");
    tagEl.className = "o3-tag o3-intern";
    this.pickable(tagEl, parent.id);
    const tag = new CSS2DObject(tagEl);
    tag.position.set(0, 1.6, 0);
    tag.center.set(0.5, 1);
    root.add(tag);
    this.scene.add(root);
    // the agent's colour on its desk: a mat under the laptop
    const { pos: deskPos, facing } = bDesk(room, seat);
    const deskMat = new THREE.Mesh(roundBox(0.5, 0.012, 0.34), new THREE.MeshStandardMaterial({ color: parentTone, roughness: 0.8 }));
    deskMat.position.set(deskPos.x, deskPos.y + 0.745, deskPos.z + facing * 0.1);
    deskMat.userData.id = parent.id;
    this.scene.add(deskMat);

    // the report, a sheet held in front of the chest on the way back
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.34), new THREE.MeshStandardMaterial({ color: "#fdfdf8", side: THREE.DoubleSide, emissive: "#ffffff", emissiveIntensity: 0.15 }));
    paper.position.set(0, 1.05, 0.28);
    paper.rotation.x = -0.5;
    paper.visible = false;
    root.add(paper);
    const i: InternObj = {
      id: key,
      parentId: parent.id,
      sub,
      desk,
      slot,
      seat,
      mat: deskMat,
      root,
      mixer,
      actions,
      current: null,
      target: { pos, level: "B", rot: seat < BROOM_COLS ? Math.PI : 0, anim: "Sitting_Talking_Loop", via: bSeatVia(room, seat) },
      path: direct ? [] : route(w, { pos: w.gate, level: "OUT" }, { pos, level: "B", via: bSeatVia(room, seat) }, this.internAisle(slot)),
      face: null,
      bubbleEl,
      tagEl,
      tag,
      crowd: [],
      hit,
      laptop: this.laptops.get(`${slot}:${seat}`),
      leaving: false,
      appear: direct ? 1 : 0,
      vanish: null,
      phase: "work",
      reportUntil: null,
      paper,
    };
    if (!direct) {
      root.scale.setScalar(0.001);
      this.traverseFlash = 1;
      // greeted at the desk a few seconds later, when walking through the lobby
      this.later(() => this.cb.onArrival?.(sub.first), 4500);
      this.cb.onEvent?.({ kind: "arrive", id: parent.id, text: `${sub.first} arrive en stage chez ${parent.first} (${internRole(sub.type)})`, at: Date.now(), key: "ev.arrive", vars: { first: sub.first, parent: parent.first, role: internRole(sub.type) } });
    }
    this.interns.set(key, i);
    this.play(i, direct ? "Sitting_Talking_Loop" : "Walk_Loop", 0);
    return i;
  }

  private sendOut(i: InternObj) {
    const w = this.world!;
    i.leaving = true;
    i.paper.visible = true;
    const from = { pos: i.root.position.clone(), level: "B" as Level, via: bSeatVia(this.islandOf(i.slot), i.seat) };
    if (this.bSeats[i.desk] === i.id) this.bSeats[i.desk] = null;
    i.mat.visible = false;
    // first, the report: up to the agent who sent it (at its desk, or wherever it stands)
    const boss = this.agents.get(i.parentId);
    let spot: Spot | null = null;
    if (boss && !this.top.dialogue && i.appear >= 1) {
      const atDesk = boss.target.pos.distanceTo(this.deskSpot(boss.contact).pos) < 0.5 && !boss.path.length;
      spot = atDesk ? this.besideDesk(boss.id, "Idle_Talking_Loop") : null;
      if (!spot && boss.target.level !== "B") {
        const p = boss.root.position.clone().add(new THREE.Vector3(0.9, 0, 0.3));
        spot = { pos: p, level: boss.level, rot: -Math.PI / 2, anim: "Idle_Talking_Loop" };
      }
    }
    if (spot) {
      i.phase = "report";
      i.path = route(w, from, spot, this.internAisle(i.slot));
      i.target = spot;
      this.cb.onEvent?.({ kind: "report", id: i.parentId, text: `${i.sub.first} rend son rapport à ${boss!.contact.first}`, at: Date.now(), key: "ev.report", vars: { first: i.sub.first, boss: boss!.contact.first } });
    } else {
      i.phase = "out";
      i.path = route(w, from, { pos: w.gate.clone(), level: "OUT" }, this.internAisle(i.slot));
      i.target = { pos: w.gate.clone(), level: "OUT", rot: -Math.PI / 2, anim: "Idle_Loop" };
      this.later(() => this.cb.onDeparture?.(i.sub.first), 6000);
      this.cb.onEvent?.({ kind: "leave", id: i.parentId, text: `${i.sub.first} repart par la Traverse`, at: Date.now(), key: "ev.leave", vars: { first: i.sub.first } });
    }
    this.updateInternTag(i);
    this.drawLaptop(i);
  }

  /** Report handed over: off to the portal, through the lobby. */
  private leaveForPortal(i: InternObj) {
    const w = this.world!;
    i.phase = "out";
    i.paper.visible = false;
    i.path = route(w, { pos: i.root.position.clone(), level: i.target.level, via: i.target.via }, { pos: w.gate.clone(), level: "OUT" });
    i.target = { pos: w.gate.clone(), level: "OUT", rot: -Math.PI / 2, anim: "Idle_Loop" };
    this.later(() => this.cb.onDeparture?.(i.sub.first), 4500);
    this.cb.onEvent?.({ kind: "leave", id: i.parentId, text: `${i.sub.first} repart par la Traverse`, at: Date.now(), key: "ev.leave", vars: { first: i.sub.first } });
  }

  private removeIntern(key: string) {
    const i = this.interns.get(key);
    if (!i) return;
    this.scene.remove(i.root);
    if (i.laptop) {
      const g = i.laptop.canvas.getContext("2d")!;
      g.fillStyle = "#0b1418";
      g.fillRect(0, 0, i.laptop.canvas.width, i.laptop.canvas.height);
      i.laptop.tex.needsUpdate = true;
      i.laptop.key = "";
    }
    if (this.bSeats[i.desk] === key) this.bSeats[i.desk] = null;
    this.scene.remove(i.mat);
    disposeTree(i.mat, this.keep);
    this.disposeWalker(i);
    i.tagEl.remove();
    i.bubbleEl.remove();
    this.interns.delete(key);
  }

  private updateInternTag(i: InternObj) {
    const parent = this.agents.get(i.parentId)?.contact;
    const hot = this.top.hover === i.parentId || this.top.selected === i.parentId;
    i.tagEl.dataset.hot = hot ? "1" : "";
    i.tagEl.dataset.leaving = i.leaving ? "1" : "";
    const role = escapeHtml(internRole(i.sub.type));
    const detail = hot
      ? `<span class="o3-mission"><b>${role}</b> · ${escapeHtml(i.sub.description || role)}${i.sub.doing && !i.leaving ? `<br><em>${escapeHtml(i.sub.doing.length > 60 ? `${i.sub.doing.slice(0, 59)}…` : i.sub.doing)}</em>` : ""}</span>`
      : "";
    const busy = !i.leaving && Date.now() - i.sub.lastActivityAt < 90_000;
    const icon = i.leaving ? (i.phase === "report" ? "📄" : "") : busy ? toolIcon(i.sub.doing) : "";
    const more = i.crowd.length ? `<b class="o3-more">+${i.crowd.length}</b>` : "";
    const html = `${icon ? `<span class="o3-tool">${icon}</span>` : ""}<span class="o3-name"><i></i>${i.leaving ? "✓ " : ""}${escapeHtml(i.sub.first || role)}${more}</span>${detail}`;
    if (i.tagEl.innerHTML !== html) {
      i.tagEl.innerHTML = html;
      this.top.tagSizes.delete(i.tagEl);
    }
    const crowd = i.crowd.length ? `\n${tr("scene.internsAlso", { names: i.crowd.join(", ") })}` : "";
    i.tagEl.title = `${tr("scene.internOf", { first: i.sub.first, parent: parent?.first ?? "?", role: internRole(i.sub.type) })}\n${i.sub.description}${i.sub.doing ? `\n${i.sub.doing}` : ""}${crowd}`;
  }

  private drawLaptop(i: InternObj) {
    const key = `${i.sub.doing}|${i.leaving}`;
    const c = i.laptop;
    if (!c || c.key === key) return;
    c.key = key;
    const g = c.canvas.getContext("2d")!;
    g.fillStyle = "#071a1f";
    g.fillRect(0, 0, c.canvas.width, c.canvas.height);
    g.fillStyle = "#8ecae6";
    g.fillRect(0, 0, c.canvas.width, 14);
    g.font = "500 13px ui-monospace, Menlo, monospace";
    g.fillStyle = "#d9e7e3";
    wrap(g, i.leaving ? tr("scene.internDone") : i.sub.doing ? `$ ${i.sub.doing.replace(/^(\w+) · /, "$1 ")}` : "…", c.canvas.width - 10, 4).forEach((l, k) => g.fillText(l, 5, 31 + k * 16));
    c.tex.needsUpdate = true;
  }

  // --- parties ---------------------------------------------------------------------------------

  private confetti: THREE.InstancedMesh | null = null;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; spin: THREE.Vector3; life: number }[] = [];

  /** A mission is done: confetti over the agent, applause around it. */
  private celebrate(a: AgentObj) {
    if (!this.confetti) {
      const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.13, 0.2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 600);
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      this.confetti = m;
    }
    const colors = ["#f2c14e", "#d33682", "#2aa198", "#cb4b16", "#6c71c4", "#b5d334", "#fdf6e3"].map((c) => new THREE.Color(c));
    const origin = a.root.position.clone().setY(a.root.position.y + 2.2);
    for (let k = 0; k < 160 && this.bits.length < 600; k++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3;
      this.bits.push({
        p: origin.clone(),
        v: new THREE.Vector3(Math.cos(ang) * sp * 0.6, 3 + Math.random() * 4, Math.sin(ang) * sp * 0.6),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
        life: 3 + Math.random() * 1.5,
      });
      this.confetti.setColorAt(this.bits.length - 1, colors[k % colors.length]!);
    }
    if (this.confetti.instanceColor) this.confetti.instanceColor.needsUpdate = true;
    // the island claps
    const pop = (host: HTMLElement, text: string, delay: number) =>
      this.later(() => {
        const el = document.createElement("span");
        el.className = "o3-clap";
        el.textContent = text;
        host.appendChild(el);
        this.later(() => el.remove(), 2600);
      }, delay);
    pop(a.bubbleEl, "🎉", 0);
    for (const o of this.agents.values()) {
      if (o !== a && o.level === a.level && o.root.position.distanceTo(a.root.position) < 8) pop(o.bubbleEl, "👏", 200 + Math.random() * 600);
    }
  }

  private animateParty(dt: number) {
    const m = this.confetti;
    if (!m || (!this.bits.length && !m.count)) return;
    const mx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    this.bits = this.bits.filter((b) => (b.life -= dt) > 0);
    this.bits.forEach((b, k) => {
      b.v.y -= 6 * dt;
      b.v.multiplyScalar(1 - 1.6 * dt); // air drag: they float down
      b.p.addScaledVector(b.v, dt);
      b.r.x += b.spin.x * dt;
      b.r.y += b.spin.y * dt;
      b.r.z += b.spin.z * dt;
      m.setMatrixAt(k, mx.compose(b.p, q.setFromEuler(b.r), one.setScalar(Math.min(1, b.life))));
    });
    m.count = this.bits.length;
    m.instanceMatrix.needsUpdate = true;
  }

  // --- season and weather ----------------------------------------------------------------------

  private xmasBulbs: THREE.MeshStandardMaterial[] = [];
  private weather: Weather | null = null;
  private snow: THREE.Points | null = null;
  private rain: THREE.LineSegments | null = null;
  private snowCover = 0;

  /** The weather outside (from the real one, see weather.ts): clouds, rain, snow, fog. */
  setWeather(w: Weather | null) {
    this.weather = w;
    this.container.dataset.weather = w?.kind ?? "";
    this.lastSky = -Infinity;
  }

  /** A Christmas tree in the lobby, garlands on the balconies. */
  private buildXmas() {
    const w = this.world!;
    const S = this.stage;
    const lb = w.lobby;
    const tree = new THREE.Group();
    tree.position.set(lb.x + lb.w - 0.8, 0.03, lb.z + 0.7);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.35, 16), gloss("#b22222", { roughness: 0.3 }));
    pot.position.y = 0.17;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.4, 8), mat("#6b4a2f"));
    trunk.position.y = 0.45;
    tree.add(pot, trunk);
    const green = mat("#1f6b3a", { roughness: 0.8 });
    for (let k = 0; k < 4; k++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.75 - k * 0.15, 0.75, 20), green);
      cone.position.y = 0.85 + k * 0.42;
      tree.add(cone);
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.13), new THREE.MeshStandardMaterial({ color: "#ffd54a", emissive: "#ffcf3a", emissiveIntensity: 2, metalness: 0.6, roughness: 0.3 }));
    star.position.y = 2.38;
    tree.add(star);
    const palette = ["#ff4d4d", "#ffd54a", "#4dd2ff", "#7dff7a", "#ff8cf0"];
    for (let k = 0; k < 26; k++) {
      const f = k / 26;
      const y = 0.65 + f * 1.55;
      const r = (1 - f) * 0.62 + 0.08;
      const a = k * 2.4;
      const m = this.bulbMat(k % palette.length, palette);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), m);
      ball.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      tree.add(ball);
    }
    const glow = new THREE.PointLight("#ffcf8a", 2.5, 4, 1.5);
    glow.position.y = 1.4;
    this.otherLights.push(glow);
    tree.add(glow);
    this.shadowAll(tree);
    S.add(tree);
    // gifts under it
    for (const [dx, dz, c] of [[-0.6, 0.35, "#2aa198"], [0.5, 0.45, "#d33682"], [0.1, 0.65, "#f2c14e"]] as const) {
      const g = new THREE.Mesh(roundBox(0.28, 0.22, 0.28), gloss(c, { roughness: 0.35 }));
      g.position.set(tree.position.x + dx, 0.14, tree.position.z + dz);
      g.rotation.y = dx * 2;
      g.castShadow = true;
      S.add(g);
    }
    // garlands: a sagging string of bulbs along the upper floor's balcony and the terrace rail
    const garland = (x0: number, x1: number, y: number, z: number) => {
      const n = Math.max(6, Math.round((x1 - x0) / 0.45));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const sag = Math.sin(((t * (x1 - x0)) / 2.2) * Math.PI) ** 2 * 0.18;
        const m = this.bulbMat(k % palette.length, palette);
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), m);
        b.position.set(x0 + t * (x1 - x0), y - sag, z);
        S.add(b);
      }
    };
    // each string hangs from something: a rail, a glass front, the top of a wall
    if (w.hasUpper) {
      garland(0.2, w.W - 0.2, LEVEL_Y.L1 + 1.0, -0.05); // the upper floor's balcony
      garland(w.terrace.x - 0.3, w.W + 0.1, LEVEL_Y.L1 + 1.05, -w.D1 - 0.1); // the terrace rail
    } else garland(0.2, w.W - 0.2, LEVEL_Y.L1 - 0.12, -0.2); // single storey: along the back wall's top
    garland(0.2, w.W - 0.2, 0.98, w.D0 - 0.05); // along the top of the ground floor's glass front
    // team buildings: the hall's glass front and each floor's rail
    for (const t of w.teams) {
      garland(t.x + 0.2, t.x + t.w - 0.2, 0.98, t.zFront - 0.05);
      for (const f of t.floors) garland(t.x + 2.0, t.x + t.w - 0.2, f.y + 1.0, f.zFront - 0.12);
    }
  }

  /** Twinkling bulbs: one material per colour, each blinking on its own beat. */
  private bulbMat(i: number, palette: string[]) {
    let m = this.xmasBulbs[i];
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: palette[i], emissive: palette[i], emissiveIntensity: 1.5 });
      m.userData.phase = i * 1.7;
      this.xmasBulbs[i] = m;
    }
    return m;
  }

  /** A red bonnet with a white pompom, on the receptionist's head. */
  private addHat(root: THREE.Object3D) {
    let head: THREE.Object3D | null = null;
    root.traverse((o) => {
      if (!head && (o as THREE.Bone).isBone && o.name === "Head") head = o;
      if (o.name.startsWith("Hat_") && PIECE.test(o.name)) o.visible = false; // one hat at a time
    });
    if (!head) return;
    const h = head as THREE.Object3D;
    root.updateMatrixWorld(true);
    const hat = new THREE.Group();
    const red = mat("#c62828", { roughness: 0.8 });
    const white = mat("#fbfbf7", { roughness: 1 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.32, 18), red);
    cone.position.y = 0.16;
    cone.rotation.z = -0.35;
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 8, 20), white);
    brim.rotation.x = Math.PI / 2;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), white);
    pom.position.set(0.1, 0.3, 0);
    hat.add(cone, brim, pom);
    // in the bone's space: undo its world scale so the hat keeps its size, sit it on the crown
    const ws = new THREE.Vector3();
    h.getWorldScale(ws);
    hat.scale.set(PACK.hatScale / ws.x, PACK.hatScale / ws.y, PACK.hatScale / ws.z);
    hat.position.set(0, PACK.hatY / ws.y, 0.0);
    h.add(hat);
  }

  /** Every frame: twinkling bulbs, falling snow or rain, snow settling on the grass. */
  private animateSeason(t: number, dt: number) {
    for (const m of this.xmasBulbs) m.emissiveIntensity = 0.6 + (Math.sin(t * 2.2 + m.userData.phase) > 0.2 ? 1.6 : 0.2);
    const i = this.hamlet ? this.hamlet.layout?.island : this.world?.island;
    if (!i) return;
    const top = this.top;
    const sky = top.skyNow;
    const kind = top.weather?.kind;
    const snowing = kind === "snow" || (!top.weather?.real && season() === "xmas" && sky.day < 0.15);
    const raining = kind === "rain" || kind === "storm";
    // the flakes and the drops fall over the whole island (a building of a hamlet has none of its own)
    if (!this.parent) this.animateWeather(i, snowing, raining, t, dt);
    // snow settles on the grass, melts away slowly
    const before = this.snowCover;
    this.snowCover = THREE.MathUtils.clamp(this.snowCover + (snowing ? dt / 90 : -dt / 240), 0, 0.85);
    if (Math.abs(before - this.snowCover) > 1e-6 && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) this.paintGrass(sky.day);
  }

  private animateWeather(i: Rect, snowing: boolean, raining: boolean, t: number, dt: number) {
    const x0 = i.x - 4;
    const z0 = i.z - 4;
    const sx = i.w + 8;
    const sz = i.d + 8;
    const H = 22;
    // (a hamlet: as many flakes per square metre as over one building, up to a limit; its rows climb)
    const spread = this.hamlet ? Math.min(4, (sx * sz) / 2900) : 1;
    const y0 = -6;
    const Hy = this.hamlet ? H + (this.hamlet.layout?.rows.at(-1) ?? 0) : H;
    // snow: slow flakes, drifting
    if (snowing && !this.snow) {
      const n = Math.round(1800 * spread);
      const pos = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) pos.set([x0 + Math.random() * sx, y0 + Math.random() * Hy, z0 + Math.random() * sz], k * 3);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.snow = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 0.13, transparent: true, opacity: 0.9, depthWrite: false }));
      this.snow.frustumCulled = false;
      this.scene.add(this.snow);
    }
    if (this.snow) {
      this.snow.visible = snowing;
      if (snowing) {
        const p = this.snow.geometry.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < p.count; k++) {
          let y = p.getY(k) - dt * (0.9 + (k % 5) * 0.12);
          if (y < y0) y += Hy;
          p.setXYZ(k, p.getX(k) + Math.sin(t * 0.7 + k) * dt * 0.25, y, p.getZ(k));
        }
        p.needsUpdate = true;
      }
    }
    // rain: fast streaks
    if (raining && !this.rain) {
      const n = Math.round(1400 * spread);
      const pos = new Float32Array(n * 6);
      for (let k = 0; k < n; k++) {
        const x = x0 + Math.random() * sx;
        const y = y0 + Math.random() * Hy;
        const z = z0 + Math.random() * sz;
        pos.set([x, y, z, x - 0.05, y + 0.55, z], k * 6);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#b8cfe0", transparent: true, opacity: 0.45, depthWrite: false }));
      this.rain.frustumCulled = false;
      this.scene.add(this.rain);
    }
    if (this.rain) {
      this.rain.visible = raining;
      if (raining) {
        const p = this.rain.geometry.attributes.position as THREE.BufferAttribute;
        const fall = dt * 16;
        for (let k = 0; k < p.count; k += 2) {
          let y = p.getY(k) - fall;
          if (y < y0) y += Hy;
          p.setY(k, y);
          p.setY(k + 1, y + 0.55);
        }
        p.needsUpdate = true;
      }
    }
  }

  private paintGrass(day: number) {
    const night = 1 - day;
    this.treeSnow.visible = this.snowCover > 0.3;
    for (const g of this.grassMats) g.color.set("#5f9e43").lerp(new THREE.Color("#284a2a"), night * 0.6).lerp(new THREE.Color("#eef3f5"), this.snowCover);
  }

  // --- links: only around what you point at ---------------------------------------------------

  private updateLinks() {
    const focus = this.top.hover ?? this.top.selected;
    if (!focus && !this.links.size) return; // nothing pointed at, nothing drawn: the usual case
    const wanted = new Map<string, [THREE.Vector3, THREE.Vector3, string]>();
    const f = focus ? this.agents.get(focus) : undefined;
    if (f) {
      const head = (o: THREE.Object3D) => o.position.clone().setY(o.position.y + 1.7);
      for (const a of this.agents.values()) {
        if (a.contact.managerId === f.id || (f.contact.managerId && a.id === f.contact.managerId)) {
          wanted.set(`m:${a.id}`, [head(f.root), head(a.root), a.contact.control === "observed" || f.contact.control === "observed" ? "#93a1a1" : "#f08a5d"]);
        }
      }
      // to its interns' island in the basement
      const mine = [...this.interns.values()].filter((i) => i.parentId === f.id && !i.leaving);
      if (mine.length) {
        const room = bRoomPos(this.world!.basement, mine[0]!.slot);
        wanted.set(`r:${f.id}`, [head(f.root), new THREE.Vector3(room.x + BROOM_W / 2, LEVEL_Y.B + 1.5, room.z + 0.1), toneOf(f.contact)]);
      }
    }
    for (const [key, line] of this.links) {
      if (wanted.has(key)) continue;
      this.scene.remove(line);
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
      this.links.delete(key);
    }
    for (const [key, [from, to, color]] of wanted) {
      let line = this.links.get(key);
      if (!line) {
        line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(Array.from({ length: 40 }, () => new THREE.Vector3())),
          new THREE.LineDashedMaterial({ color, dashSize: 0.25, gapSize: 0.15, transparent: true, opacity: 0.9 }),
        );
        line.frustumCulled = false;
        this.scene.add(line);
        this.links.set(key, line);
      }
      const mid = from.clone().lerp(to, 0.5);
      mid.y = Math.max(from.y, to.y) + 1 + from.distanceTo(to) * 0.15;
      this.curve.v0.copy(from);
      this.curve.v1.copy(mid);
      this.curve.v2.copy(to);
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const p = this.curve.getPoint(k / (pos.count - 1));
        pos.setXYZ(k, p.x, p.y, p.z);
      }
      pos.needsUpdate = true;
      line.computeLineDistances();
    }
  }

  // --- time of day -----------------------------------------------------------------------------

  /** The ground the sun's shadows cover: the island, or in a hamlet the building approached or all. */
  private sunRect(): Rect | null {
    const h = this.hamlet;
    if (!h) return this.world?.island ?? null;
    const p = h.focus ? h.layout?.sites.find((x) => x.id === h.focus) : undefined;
    return p?.island ?? h.layout?.island ?? null;
  }

  private fitSun() {
    if (this.parent) return; // the hamlet's sun
    const i = this.sunRect();
    if (!i) return;
    const span = Math.max(i.w, i.d) * 0.62;
    Object.assign(this.sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 260 });
    this.sun.shadow.camera.updateProjectionMatrix();
  }

  private skyNow = skyAt(currentHour());

  /** What follows the sky in what this engine built: lamps, bulbs, signs, clocks, grass, water. */
  private siteSky(sky: SkyState) {
    const d = sky.day;
    const night = 1 - d;
    for (const l of this.lamps) {
      l.intensity = night * 6;
      l.visible = night > 0.05;
      if (!this.parent) continue;
      // A building of a hamlet: dozens of lights would cost every pixel a lot, and a change in their
      // number rebuilds every material's shader (a long freeze). So each building keeps one light,
      // lit at night while someone works there (from afar) or always (approached); the approached
      // one's other lamps are lit by the hamlet's pool of lights (assignPool), which reads `intensity`.
      const far = this.farLamps.includes(l);
      if (far && !this.lit) l.intensity *= this.busy ? 2.2 : 0;
      l.visible = false;
    }
    for (const l of this.otherLights) l.visible = !this.parent;
    for (const m of this.lampBulbs) m.emissiveIntensity = night * 3;
    for (const m of this.signMats) m.emissiveIntensity = 0.35 + night * 0.8 * (m.userData.glow ?? 1);
    this.drawClocks(sky.hour);
    this.paintGrass(d);
    if (this.water) this.water.emissiveIntensity = 0.3 + night * 0.6;
  }

  private updateSky() {
    const sky = skyAt(currentHour());
    this.skyNow = sky;
    const d = sky.day;
    const w = this.sunRect();
    const s0 = this.container.style;
    if (w) {
      const cx = w.x + w.w / 2;
      const cz = w.z + w.d / 2;
      const a = THREE.MathUtils.clamp((sky.solar - 6) / 14.5, 0, 1) * Math.PI;
      const night = d < 0.05;
      // the sun rises on the left, sets on the right; at night the light is the moon, high and cold
      const elev = night ? 0.9 : Math.max(0.12, Math.sin(a));
      const az = night ? 0.6 : -Math.cos(a);
      this.sun.position.set(cx + az * 60, 10 + elev * 70, cz + 40 - az * 15);
      this.sun.target.position.set(cx, 0, cz);
    }
    const day = new THREE.Color("#fff3d6");
    const warm = new THREE.Color("#ff9e5e");
    const moon = new THREE.Color("#a9bcff");
    this.sun.color.copy(moon).lerp(day, d).lerp(warm, sky.golden * 0.75);
    this.sun.intensity = 0.45 + 2.0 * d;
    this.hemi.color.set(sky.top).lerp(new THREE.Color("#ffffff"), 0.35 + 0.35 * d);
    this.hemi.groundColor.set("#1d2b1a").lerp(new THREE.Color("#4a6b34"), d);
    this.hemi.intensity = 0.55 + 0.75 * d;
    this.renderer.toneMappingExposure = 0.85 + 0.2 * d;
    (this.scene as THREE.Scene).environmentIntensity = 0.1 + 0.25 * d;
    this.siteSky(sky);
    // the pools: by day, the two lights that glow then too; at night, all of them (a constant number)
    this.pool.forEach((p, k) => (p.light.visible = k < 2 || d < 0.95));
    for (const p of this.farPool) p.light.visible = d < 0.95;
    for (const e of this.sites.values()) {
      e.lastSky = performance.now();
      e.siteSky(sky);
    }
    // clouds and rain: a duller sun, more clouds, a greyer sky
    const cloud = this.weather?.cloud ?? 0.3;
    const wet = this.weather && ["rain", "storm", "snow", "fog"].includes(this.weather.kind) ? 1 : 0;
    this.sun.intensity *= 1 - 0.55 * Math.max(0, cloud - 0.3) / 0.7 - 0.15 * wet;
    s0.setProperty("--clouds", String(Math.min(1, 0.25 + 0.75 * cloud) * (0.45 + 0.55 * d)));
    s0.setProperty("--overcast", String(Math.max(0, cloud - 0.5) * 1.2 + wet * 0.25));

    const s = this.container.style;
    s.setProperty("--sky-top", sky.top);
    s.setProperty("--sky-bottom", sky.bottom);
    s.setProperty("--stars", String(sky.stars));
    s.setProperty("--sun-x", sky.sun ? `${sky.sun.x * 100}%` : "-20%");
    s.setProperty("--sun-y", sky.sun ? `${(1 - sky.sun.y) * 60 + 6}%` : "120%");
    s.setProperty("--sun-color", sky.golden > 0.2 ? "#ffb36b" : "#fff3c4");
    s.setProperty("--moon-x", sky.moon ? `${sky.moon.x * 100}%` : "-20%");
    s.setProperty("--moon-y", sky.moon ? `${(1 - sky.moon.y) * 55 + 8}%` : "120%");
    this.container.dataset.phase = d > 0.75 ? "day" : d < 0.15 ? "night" : "dusk";
  }

  // --- frame loop ------------------------------------------------------------------------------

  private startTween(toPos: THREE.Vector3, toTarget: THREE.Vector3, toZoom: number, dur: number, done?: () => void) {
    this.tween = { t: 0, dur, fromPos: this.camera.position.clone(), toPos, fromTarget: this.controls.target.clone(), toTarget, fromZoom: this.camera.zoom, toZoom, done };
  }

  private step(a: Walker, dt: number) {
    if (a.path.length) {
      const next = a.path[0]!;
      const delta = stepDelta.subVectors(next, a.root.position); // scratch vector: no allocation per walker per frame
      const dist = delta.length();
      const step = WALK_SPEED * dt;
      if (dist <= step) {
        a.root.position.copy(next);
        a.path.shift();
      } else {
        a.root.position.addScaledVector(delta, step / dist);
        if (Math.hypot(delta.x, delta.z) > 0.01) turnTowards(a.root, Math.atan2(delta.x, delta.z), dt * 10);
      }
      this.play(a, "Walk_Loop", 0.25);
    } else {
      turnTowards(a.root, a.face ?? a.target.rot, dt * 8);
      this.play(a, a.target.anim);
    }
    // a building of a hamlet seen from afar: its people's gestures every other frame (in turns)
    if (this.parent && !this.lit && (this.frameNo + (hash(a.id) % 3)) % 3) {
      a.mixDt = (a.mixDt ?? 0) + dt;
      return;
    }
    a.mixer.update(dt + (a.mixDt ?? 0));
    a.mixDt = 0;
  }
  private frameNo = 0;

  /** If frames come too slowly at the start (a hamlet: at any time), the canvas drops to 1 pixel per CSS pixel. */
  private frameTimes: number[] = [];
  private adaptResolution(rawDt: number) {
    if (this.frameTimes.length >= 150) {
      // a hamlet keeps watching: its load grows with every building and every person
      if (!this.hamlet) return;
      this.frameTimes = [];
    }
    if (document.hidden) return;
    this.frameTimes.push(rawDt);
    if (this.frameTimes.length < 150) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1]!;
    if (median > 1 / 40 && this.renderer.getPixelRatio() > 1) {
      this.renderer.setPixelRatio(1);
      this.resize();
    }
  }

  /**
   * One frame of what this engine draws: idle agents move on, people walk, interns come and go,
   * the portal turns, bulbs twinkle, screens glow. A hamlet's engine runs it for each building.
   */
  private frame(dt: number, t: number, now: number) {
    this.frameNo++;
    // idle agents move on from time to time
    if (this.world && !this.top.dialogue) {
      for (const a of this.agents.values()) {
        if (a.errand) {
          if (a.path.length) continue;
          a.errand.until ??= now + a.errand.dur;
          if (now < a.errand.until) continue;
          a.errand = null;
          const back = this.spotFor(a.contact, a, now, false);
          a.path = route(this.world, { pos: a.root.position, level: a.level, via: a.target.via }, back);
          a.level = back.level;
          a.target = back;
          continue;
        }
        if (!isIdle(a.contact) || a.path.length || now < a.idleUntil) continue;
        const spot = this.spotFor(a.contact, a, now, true);
        if (spot.pos.distanceTo(a.target.pos) > 0.01) {
          a.path = route(this.world, { pos: a.root.position, level: a.level, via: a.target.via }, spot);
          a.level = spot.level;
          a.target = spot;
        }
      }
    }
    for (const a of this.agents.values()) this.step(a, dt);
    for (const [key, i] of this.interns) {
      if (i.appear < 1) {
        i.appear = Math.min(1, i.appear + dt * 1.8);
        i.root.scale.setScalar(Math.max(0.001, i.appear * i.appear * (3 - 2 * i.appear)));
        if (i.appear < 0.6) continue; // still materialising
      }
      if (i.vanish !== null) {
        i.vanish = Math.max(0, i.vanish - dt * 2);
        i.root.scale.setScalar(Math.max(0.001, i.vanish));
        i.root.rotation.y += dt * 12;
        if (i.vanish === 0) this.removeIntern(key);
        continue;
      }
      this.step(i, dt);
      if (i.leaving && !i.path.length) {
        if (i.phase === "report") {
          i.reportUntil ??= now + 2600;
          if (now >= i.reportUntil) this.leaveForPortal(i);
        } else {
          i.vanish = 1;
          this.traverseFlash = 1;
        }
      }
    }
    this.animateTraverse(t, dt);
    this.animateParty(dt);
    this.animateSeason(t, dt);
    // (a hamlet: only in the building approached; from afar the windows are too small to see them move)
    if (now - this.lastVista > 100 && (!this.parent || this.lit)) {
      this.lastVista = now;
      for (const v of this.vistas) this.drawVista(v, t);
    }
    if (this.host) {
      // seated square to her desk: she doesn't swivel
      this.host.root.rotation.y = 0;
      const talking = now < this.host.talkUntil;
      if (talking !== this.host.talking) {
        this.host.talking = talking;
        const from = this.host.actions.get(talking ? "Sitting_Idle_Loop" : "Sitting_Talking_Loop");
        const to = this.host.actions.get(talking ? "Sitting_Talking_Loop" : "Sitting_Idle_Loop");
        to?.reset().play();
        if (from && to) from.crossFadeTo(to, 0.4, false);
      }
      this.host.mixer.update(dt);
    }
    for (const [id, s] of this.screens) {
      const a = this.agents.get(id);
      if (a?.contact.status === "working") s.mat.emissiveIntensity = 1.5 + Math.sin(t * 6 + hash(id)) * 0.2;
      if (a?.contact.status === "blocked") s.mat.emissiveIntensity = 1.0 + Math.abs(Math.sin(t * 4)) * 0.9;
    }
    if (this.parent) {
      // its lights and signs follow the sky as soon as it is (re)built or approached
      if (this.lastSky === -Infinity) {
        this.lastSky = now;
        this.siteSky(this.top.skyNow);
      }
      this.updateLinks();
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.timer.update();
    const rawDt = this.timer.getDelta();
    this.adaptResolution(rawDt);
    const dt = Math.min(0.05, rawDt);
    const t = this.timer.getElapsed();
    const now = performance.now();
    for (const e of this.sites.values()) e.frame(dt, t, now);
    this.frame(dt, t, now);
    for (const p of this.pool) p.light.intensity = p.src ? p.src.intensity : 0;
    for (const p of this.farPool) p.light.intensity = p.src ? p.src.intensity : 0;
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = tw.t * tw.t * (3 - 2 * tw.t);
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, e);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, e);
      this.camera.zoom = THREE.MathUtils.lerp(tw.fromZoom, tw.toZoom, e);
      this.camera.updateProjectionMatrix();
      if (tw.t >= 1) {
        this.tween = null;
        tw.done?.();
      }
    }
    const timelapse = TIMELAPSE;
    if (now - this.lastSky > (timelapse ? 100 : 20_000)) {
      this.lastSky = now;
      this.updateSky();
    }
    this.updateLinks();
    if (!this.tween && this.controls.enabled) this.controls.update();
    else if (!this.tween) this.camera.lookAt(this.controls.target);
    else this.camera.lookAt(this.controls.target);
    this.watchZoom();
    if (now - this.lastShadow > 120) {
      this.lastShadow = now;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.renderer.render(this.scene as THREE.Scene, this.camera);
    this.renderLabels();
    if (now - this.lastDeclutter > 200) {
      this.lastDeclutter = now;
      this.declutterTags();
    }
  };

  /**
   * The name tags, bubbles and signs. CSS2DRenderer walks the whole tree it is given, and once more to
   * sort: given the scene, that is every bone of every person, after the matrices were already updated
   * by the render. It is given only the labels instead (all hang right under a person, or the hamlet's
   * signs), their matrices as the render left them.
   */
  private labelRoot = (() => {
    const o = new THREE.Object3D();
    o.matrixWorldAutoUpdate = false;
    return o;
  })();
  private renderLabels() {
    const list = this.labelRoot.children;
    list.length = 0;
    const take = (root: THREE.Object3D) => {
      for (const c of root.children) if (c instanceof CSS2DObject) list.push(c);
    };
    for (const e of this.siteList()) {
      for (const a of e.agents.values()) take(a.root);
      for (const i of e.interns.values()) take(i.root);
    }
    if (this.host) take(this.host.root);
    if (this.hamlet) for (const l of this.hamlet.labels.values()) list.push(l);
    this.labels.render(this.labelRoot as unknown as THREE.Scene, this.camera);
  }

  private lastDeclutter = 0;
  private tagsShown = new Set<string>();
  private readonly tagAt = new THREE.Vector3();

  /**
   * Name tags that would overlap on screen (interns around one island, agents by the stairs, seen
   * from afar): one stays, with "+N", the others fade out until there is room again. A few times
   * a second, after the labels are placed; agents and interns apart (they never share a tag),
   * a few dozen tags at most.
   */
  /** Tag sizes, measured once per content (forgotten when `updateTag` changes their HTML). */
  private readonly tagSizes = new WeakMap<HTMLElement, { w: number; h: number }>();

  private declutterTags() {
    const { clientWidth: w, clientHeight: h } = this.container;
    const box = (key: string, el: HTMLElement, tag: CSS2DObject, priority: number) => {
      this.tagAt.setFromMatrixPosition(tag.matrixWorld).project(this.camera);
      let size = this.tagSizes.get(el);
      // measured while shown (a tag behind the camera has no size yet)
      if (!size && el.offsetWidth) this.tagSizes.set(el, (size = { w: el.offsetWidth, h: el.offsetHeight }));
      return { key, x: (this.tagAt.x * 0.5 + 0.5) * w, y: (-this.tagAt.y * 0.5 + 0.5) * h, w: size?.w ?? 0, h: size?.h ?? 0, priority };
    };
    // CSS2DRenderer hides what is behind the camera or not visible: those take no room
    const shownNow = (el: HTMLElement) => el.style.display !== "none";
    // every building of a hamlet together: their tags meet on screen when seen from afar
    const sites = this.siteList();
    const agentOf = new Map<string, { e: OfficeEngine; a: AgentObj }>();
    const internOf = new Map<string, { e: OfficeEngine; i: InternObj }>();
    for (const e of sites) {
      for (const [key, a] of e.agents) agentOf.set(key, { e, a });
      for (const [key, i] of e.interns) internOf.set(key, { e, i });
    }
    const agentBoxes: TagBox[] = [];
    for (const [key, { a }] of agentOf) {
      if (!shownNow(a.tagEl)) continue;
      const c = a.contact;
      const hot = this.hover === c.id || this.selected === c.id;
      // waiting for you first: never hidden behind a busy one
      const priority = (hot ? 8 : 0) + (c.status === "blocked" ? 4 : 0) + (c.pinned ? 2 : 0) + (c.status === "working" ? 1 : 0);
      agentBoxes.push(box(`a:${key}`, a.tagEl, a.tag, priority));
    }
    const internBoxes: TagBox[] = [];
    for (const [key, { i }] of internOf) {
      if (!shownNow(i.tagEl) || i.vanish !== null) continue;
      const hot = this.hover === i.parentId || this.selected === i.parentId;
      const busy = !i.leaving && Date.now() - i.sub.lastActivityAt < 90_000;
      internBoxes.push(box(`i:${key}`, i.tagEl, i.tag, (hot ? 4 : 0) + (i.leaving ? 2 : 0) + (busy ? 1 : 0)));
    }
    // a line someone says goes over the tags it covers: those fade out while it lasts (not the
    // ones that matter), their "+N" moving to a visible tag
    const origin = this.container.getBoundingClientRect();
    const said = [...this.labels.domElement.querySelectorAll<HTMLElement>(".o3-chatter")].map((el) => el.getBoundingClientRect());
    const under = (b: TagBox) =>
      said.some((r) => b.x - b.w / 2 < r.right - origin.left && r.left - origin.left < b.x + b.w / 2 && b.y - b.h < r.bottom - origin.top && r.top - origin.top < b.y);
    const agents = giveWay(declutter(agentBoxes, this.tagsShown), agentBoxes, under);
    const interns = giveWay(declutter(internBoxes, this.tagsShown), internBoxes, under);
    this.tagsShown = new Set([...agents.shown.keys(), ...interns.shown.keys()]);
    for (const [key, { e, a }] of agentOf) {
      const crowd = (agents.shown.get(`a:${key}`) ?? []).map((k) => agentOf.get(k.slice(2))?.a.contact.first ?? "").filter(Boolean);
      a.tagEl.dataset.crowded = agents.hidden.has(`a:${key}`) ? "1" : "";
      if (crowd.join() !== a.crowd.join()) {
        a.crowd = crowd;
        e.updateTag(a);
      }
    }
    for (const [key, { e, i }] of internOf) {
      const crowd = (interns.shown.get(`i:${key}`) ?? []).map((k) => internOf.get(k.slice(2))?.i.sub.first ?? "").filter(Boolean);
      i.tagEl.dataset.crowded = interns.hidden.has(`i:${key}`) ? "1" : "";
      if (crowd.join() !== i.crowd.join()) {
        i.crowd = crowd;
        e.updateInternTag(i);
      }
    }
  }


  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    const aspect = w / h;
    const half = (this.camera.top - this.camera.bottom) / 2;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.updateProjectionMatrix();
    if (this.hamlet?.layout) {
      const l = this.hamlet.layout;
      this.hamlet.all = this.framing(l.island, 0, l.rows.at(-1)!, SIGN_ROOM);
      if (!this.moved && !this.tween && !this.dialogue) this.recenter();
    } else if (this.world && !this.moved) this.recenter();
  }

  // --- picking ---------------------------------------------------------------------------------

  /**
   * Name tags often cover their character: they answer clicks and hover like the character itself
   * (the label layer stays click-through everywhere else).
   */
  private pickable(el: HTMLElement, id: string) {
    el.style.pointerEvents = "auto";
    el.style.cursor = "pointer";
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      this.cb.onPick(id);
    });
    el.addEventListener("pointerenter", () => this.top.setHover(id));
    el.addEventListener("pointerleave", () => this.top.setHover(null));
  }

  private pickAt(e: PointerEvent): string | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const targets: THREE.Object3D[] = [];
    for (const s of this.siteList()) {
      targets.push(...[...s.agents.values()].map((a) => a.hit), ...[...s.interns.values()].map((i) => i.hit));
    }
    if (this.host) targets.push(this.host.hit);
    for (const s of this.hamlet ? [this, ...this.sites.values()] : [this]) {
      targets.push(...s.stage.children.filter((o) => o.userData.id && !String(o.userData.id).startsWith("site:")));
    }
    const hit = this.raycaster.intersectObjects(targets, true)[0];
    const id = (hit?.object.userData.id as string | undefined) ?? null;
    // a hamlet: anywhere else on a building (not the one approached) comes close to it
    if (id === null && this.hamlet) {
      const site = this.siteUnder(this.ndc.x, this.ndc.y);
      return site ? `site:${site}` : null;
    }
    return id;
  }

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };
  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || e.button !== 0) return;
    const id = this.pickAt(e);
    if (id?.startsWith("site:")) this.approach(id.slice(5));
    else if (id) this.cb.onPick(id);
  };
  private lastMove = 0;
  private onMove = (e: PointerEvent) => {
    if (e.buttons || performance.now() - this.lastMove < 60) return;
    this.lastMove = performance.now();
    this.setHover(this.pickAt(e));
  };
  private onLeave = () => this.setHover(null);
  private setHover(raw: string | null) {
    if (this.hamlet) {
      const site = raw?.startsWith("site:") ? raw.slice(5) : null;
      for (const [sid, l] of this.hamlet.labels) l.element.toggleAttribute("data-hot", sid === site);
      if (site) raw = null;
      this.renderer.domElement.style.cursor = site ? "pointer" : "";
    }
    const id = raw?.startsWith("screen:") ? raw.slice(7) : raw === "register" ? null : raw;
    if (raw || !this.hamlet) this.renderer.domElement.style.cursor = raw ? "pointer" : "";
    if (id === this.hover) return;
    this.hover = id;
    this.refreshTags();
  }
}
