// Keeps the basement's name tags readable when many interns sit close together on screen.
// Greedy, in screen space: the most important tags are placed first, and a tag that would
// overlap one already placed is hidden and counted on it ("+3"). Pure, so it is tested alone.

export interface TagBox {
  key: string;
  /** Anchor in screen pixels: the bottom centre of the tag. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Higher is placed first (hovered agent's interns, busy ones…). */
  priority: number;
}

export interface Decluttered {
  /** Tags left visible, with the keys of the tags hidden behind each one. */
  shown: Map<string, string[]>;
  /** Hidden tag -> the visible tag it was counted on. */
  hidden: Map<string, string>;
}

/** Space kept between two visible tags, in pixels. */
const GAP = 2;

function overlaps(a: TagBox, b: TagBox) {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + GAP * 2 && a.y - a.h - GAP < b.y && b.y - b.h - GAP < a.y;
}

/**
 * `wasShown` gives a small bonus to the tags visible last time, so that two tags crossing each
 * other do not blink in turn.
 */
export function declutter(tags: TagBox[], wasShown: ReadonlySet<string> = new Set()): Decluttered {
  const rank = (t: TagBox) => t.priority + (wasShown.has(t.key) ? 0.5 : 0);
  // ties: the lower on screen (usually the nearer) first, then a fixed order
  const order = [...tags].sort((a, b) => rank(b) - rank(a) || b.y - a.y || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const placed: TagBox[] = [];
  const shown = new Map<string, string[]>();
  const hidden = new Map<string, string>();
  for (const t of order) {
    const over = placed.find((p) => overlaps(p, t));
    if (over) {
      shown.get(over.key)!.push(t.key);
      hidden.set(t.key, over.key);
    } else {
      placed.push(t);
      shown.set(t.key, []);
    }
  }
  return { shown, hidden };
}

/** Below this priority a tag gives way to a speech bubble; at or above (hovered, waiting for you) it stays. */
export const KEEP_OVER_BUBBLES = 4;

/**
 * Hides the visible tags in `gone` (covered by a speech bubble), unless they matter enough to
 * stay. The tags counted on a hidden one move, with it, to the nearest tag still visible, so the
 * "+N" is not lost; with none left, they are simply hidden.
 */
export function giveWay(result: Decluttered, boxes: TagBox[], gone: (t: TagBox) => boolean): Decluttered {
  const byKey = new Map(boxes.map((b) => [b.key, b]));
  const leaving = boxes.filter((b) => result.shown.has(b.key) && b.priority < KEEP_OVER_BUBBLES && gone(b));
  if (!leaving.length) return result;
  const shown = new Map([...result.shown].map(([k, v]) => [k, [...v]]));
  const hidden = new Map(result.hidden);
  for (const b of leaving) shown.delete(b.key);
  for (const b of leaving) {
    const moved = [b.key, ...result.shown.get(b.key)!];
    let target: TagBox | null = null;
    for (const k of shown.keys()) {
      const t = byKey.get(k)!;
      if (!target || Math.hypot(t.x - b.x, t.y - b.y) < Math.hypot(target.x - b.x, target.y - b.y)) target = t;
    }
    for (const k of moved) hidden.set(k, target?.key ?? "");
    if (target) shown.get(target.key)!.push(...moved);
  }
  return { shown, hidden };
}
