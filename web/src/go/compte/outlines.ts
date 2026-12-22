// The communes' outlines (jeu/places/<dép>-outlines.json, lacarte_jeu.outlines) read for the
// plan: a commune's rings rebuilt from the arcs it shares with its neighbours, projected in the
// plan's square, the communes around it as far as REACH, and the names written on the ground
// where they hold. Pure (tests/go-plan.test.ts).
import { isArrondissement, shortPlace } from "../../arrondissements.ts";
import { type Bounds, covers, projector, REACH, SIZE, type Standing, sweep } from "./plan.ts";

/** A commune in the file: its name, its label's point, its rings (arc numbers, `~i` the arc i
 * from its end). */
type Entry = [name: string, x: number, y: number, rings: number[][]];
export type Outlines = { scale: number; arcs: number[][]; communes: Record<string, Entry> };

type Point = [number, number];
/** A commune on the plan: its name, where the name goes best, its shape as far as it is drawn. */
export type Ground = { text: string; at: Point; rings: Point[][] };
/** A name written on the ground; `box` is the ground it takes. */
export type Label = { text: string; x: number; y: number; size: number; box: Box };
export type Drawn = {
  bounds: Bounds;
  /** The commune's own outline, the communes around filled, their borders. */
  outline: string;
  around: string;
  borders: string;
  own: Ground;
  next: Ground[];
};

/** The boards' sizes, in the plan's units (G-Compte: 20 and 15 in a square of 330). */
const NAME = 6.06;
const NAME_MIN = 3.4;
const NEXT = 4.55;
/** The display font's advance, its letter-spacing with it, and its height, in em. */
const ADVANCE = 0.562;
const HEIGHT = 0.9;
/** The bare ground kept around a name. */
const ROOM = 1.2;
/** The angles of a turn a name is looked at from. */
const TURNS = 36;
/** The communes drawn around: those that reach this square, wider than the plan's own (the
 * tilted ground runs to the column's edges). */
const NEAR: [number, number] = [-60, SIZE + 60];
const MIDDLE = SIZE / 2;

/** A ring's points, lon and lat, the closing one with them. */
function ringPoints(file: Outlines, ring: number[]): Point[] {
  const out: Point[] = [];
  for (const i of ring) {
    const steps = file.arcs[i < 0 ? ~i : i] ?? [];
    const arc: Point[] = [];
    let x = 0;
    let y = 0;
    for (let k = 0; k + 1 < steps.length; k += 2) {
      x += steps[k];
      y += steps[k + 1];
      arc.push([x / file.scale, y / file.scale]);
    }
    if (i < 0) arc.reverse();
    // Its first point is the last one's end.
    for (let k = out.length ? 1 : 0; k < arc.length; k++) out.push(arc[k]);
  }
  return out;
}

const boundsOf = (rings: Point[][]): Bounds => {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings)
    for (const [x, y] of r) {
      w = Math.min(w, x);
      e = Math.max(e, x);
      s = Math.min(s, y);
      n = Math.max(n, y);
    }
  return [w, s, e, n];
};

/** The name on the ground: an arrondissement by its number (« 2e »), as on the board. */
export const groundName = (code: string, name: string): string =>
  isArrondissement(code) ? shortPlace(name).replace(/^.*\s/, "") : name;

// --- the ground's end -------------------------------------------------------------------

/** The disc of REACH as a polygon: the sides' normals. */
const SIDES = 48;
const EDGE = REACH * Math.cos(Math.PI / SIDES);
const NORMALS: Point[] = Array.from({ length: SIDES }, (_, i) => {
  const a = (2 * Math.PI * i) / SIDES;
  return [Math.cos(a), Math.sin(a)];
});
const past = ([x, y]: Point, [nx, ny]: Point): number =>
  (x - MIDDLE) * nx + (y - MIDDLE) * ny - EDGE;
const beyond = ([x, y]: Point): boolean => Math.hypot(x - MIDDLE, y - MIDDLE) > EDGE;
const to2 = (x: number): number => Math.round(x * 100) / 100;
const cross = (a: Point, b: Point, da: number, db: number): Point => {
  const k = da / (da - db);
  return [to2(a[0] + (b[0] - a[0]) * k), to2(a[1] + (b[1] - a[1]) * k)];
};

/** The part of a ring within REACH, as a ring (Sutherland and Hodgman, side after side). */
export function clipRing(ring: Point[]): Point[] {
  if (!ring.some(beyond)) return ring;
  let pts = ring;
  for (const n of NORMALS) {
    const out: Point[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[(i || pts.length) - 1], pts[i]];
      const [da, db] = [past(a, n), past(b, n)];
      if (da > 0 !== db > 0) out.push(cross(a, b, da, db));
      if (db <= 0) out.push(b);
    }
    pts = out;
    if (!pts.length) break;
  }
  return pts;
}

/** The part of a side within the disc: from where to where, 0 to 1; null outside. */
function within(a: Point, b: Point): [number, number] | null {
  const [ax, ay] = [a[0] - MIDDLE, a[1] - MIDDLE];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const half = ax * dx + ay * dy;
  const d = half * half - len * (ax * ax + ay * ay - EDGE * EDGE);
  if (!len || d <= 0) return null;
  const from = Math.max(0, (-half - Math.sqrt(d)) / len);
  const to = Math.min(1, (-half + Math.sqrt(d)) / len);
  return from < to ? [from, to] : null;
}

/** The borders of a ring within REACH: lines, none along the ground's end. */
export function clipLines(ring: Point[]): Point[][] {
  const out: Point[][] = [];
  let line: Point[] | null = null;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    const part = within(a, b);
    if (!part) {
      line = null;
      continue;
    }
    const on = (k: number): Point =>
      k === 0 ? a : k === 1 ? b : [to2(a[0] + (b[0] - a[0]) * k), to2(a[1] + (b[1] - a[1]) * k)];
    if (!line || part[0] > 0) {
      line = [on(part[0])];
      out.push(line);
    }
    line.push(on(part[1]));
    if (part[1] < 1) line = null;
  }
  return out;
}

const closed = (rings: Point[][]): string =>
  rings.map((r) => (r.length < 3 ? "" : `M${r.map((p) => p.join(",")).join("L")}Z`)).join("");

/** The commune `code` in the plan's square with what stands around it; null when the file does
 * not hold it. */
export function drawn(file: Outlines, code: string): Drawn | null {
  const mine = file.communes[code];
  if (!mine) return null;
  const rings = mine[3].map((r) => ringPoints(file, r));
  const bounds = boundsOf(rings);
  const proj = projector(bounds);
  const ground = (c: string, e: Entry, rs: Point[][]): Ground => ({
    text: groundName(c, e[0]),
    at: proj(e[1] / file.scale, e[2] / file.scale),
    rings: rs.map((r) => r.slice(0, -1).map(([x, y]) => proj(x, y))),
  });
  const own = ground(code, mine, rings);
  const next: Ground[] = [];
  let borders = "";
  for (const [c, e] of Object.entries(file.communes)) {
    if (c === code) continue;
    const rs = e[3].map((r) => ringPoints(file, r));
    const b = boundsOf(rs);
    const [x0, y1] = proj(b[0], b[1]);
    const [x1, y0] = proj(b[2], b[3]);
    if (x1 < NEAR[0] || x0 > NEAR[1] || y1 < NEAR[0] || y0 > NEAR[1]) continue;
    const whole = ground(c, e, rs);
    for (const r of whole.rings)
      borders += r.some(beyond)
        ? clipLines(r)
            .map((l) => `M${l.map((p) => p.join(",")).join("L")}`)
            .join("")
        : closed([r]);
    next.push({ ...whole, rings: whole.rings.map(clipRing).filter((r) => r.length > 2) });
  }
  return {
    bounds,
    outline: closed(own.rings),
    around: next.map((g) => closed(g.rings)).join(""),
    borders,
    own,
    next,
  };
}

// --- the names --------------------------------------------------------------------------

type Box = [x0: number, y0: number, x1: number, y1: number];

/** Whether a border's side goes through the box. */
function through([ax, ay]: Point, [bx, by]: Point, [x0, y0, x1, y1]: Box): boolean {
  if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1) return false;
  if (Math.max(ay, by) < y0 || Math.min(ay, by) > y1) return false;
  // The box's corners all on one side of the line: apart.
  const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0;
  const s = side(x0, y0);
  return side(x1, y0) !== s || side(x0, y1) !== s || side(x1, y1) !== s;
}

/** Whether the box is wholly inside the shape. */
export function holds(rings: Point[][], box: Box): boolean {
  const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  let inside = false;
  for (const r of rings)
    for (let i = 0; i < r.length; i++) {
      const [a, b] = [r[(i || r.length) - 1], r[i]];
      if (through(a, b, box)) return false;
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
        inside = !inside;
    }
  return inside;
}

const boxOf = (text: string, [x, y]: Point, size: number): Box => {
  const [w, h] = [(text.length * ADVANCE * size) / 2 + ROOM, (HEIGHT * size) / 2 + ROOM];
  return [x - w, y - h, x + w, y + h];
};
const meets = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const apart = ([x0, y0, x1, y1]: Box, p: { x: number; y: number }): number =>
  Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1));

/** The points tried for a name: its commune's own, then others over it, the nearest first. */
function tries({ at, rings }: Ground, fine: number): Point[] {
  const [x0, y0, x1, y1] = boundsOf(rings);
  // A wide commune's own point may be past what shows: brought back near the middle.
  const far = Math.hypot(at[0] - MIDDLE, at[1] - MIDDLE);
  const k = Math.min(1, 90 / Math.max(far, 1));
  const from: Point = [MIDDLE + (at[0] - MIDDLE) * k, MIDDLE + (at[1] - MIDDLE) * k];
  const step = Math.max(2, Math.max(x1 - x0, y1 - y0) / fine);
  const out: Point[] = [];
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) out.push([to2(x), to2(y)]);
  const d = (p: Point) => Math.hypot(p[0] - from[0], p[1] - from[1]);
  return [from, ...out.sort((a, b) => d(a) - d(b))];
}

/** The names on the ground: each inside its own commune and clear of the others, none where it
 * does not hold. The commune's own first, then the nearest around it. Each as
 * far as it can be from what stands there, which passes over the ground behind it as the plan
 * turns: a name it still reaches is hidden meanwhile (planview.ts), so the size is the one seen
 * the longest, or nearly. */
export function names(
  d: Drawn,
  standing: Standing[],
  side: number,
): { own: Label | null; next: Label[] } {
  const taken: Box[] = [];
  const clear = standing.map((s) => sweep(s, side));
  // The share of a turn during which nothing passes over a name.
  const shown = (box: Box): number => {
    let n = 0;
    for (let i = 0; i < TURNS; i++)
      if (!standing.some((s) => covers(s, box, (i / TURNS) * 2 * Math.PI, side))) n++;
    return n / TURNS;
  };
  const at = (g: Ground, size: number, points: Point[]): Label | null => {
    let best: Label | null = null;
    let most = 0;
    for (const [x, y] of points) {
      const box = boxOf(g.text, [x, y], size);
      // Its share of the way out of reach of the nearest thing: 1 when never hidden.
      const free = standing.reduce((f, s, i) => Math.min(f, apart(box, s) / clear[i]), 1);
      if (free <= most || taken.some((b) => meets(b, box)) || !holds(g.rings, box)) continue;
      best = { text: g.text, x, y, size, box };
      most = free;
      if (free === 1) break;
    }
    return best;
  };
  // Of the sizes that hold, the one seen the longest, a larger one worth a little less of the
  // turn (from the largest to the smallest, a quarter).
  const place = (g: Ground, sizes: number[], fine: number): Label | null => {
    const [x0, , x1] = boundsOf(g.rings);
    let points: Point[] | null = null;
    let best: Label | null = null;
    let most = 0;
    for (const size of sizes) {
      if (g.text.length * ADVANCE * size + 2 * ROOM > x1 - x0) continue;
      points ??= tries(g, fine);
      const label = at(g, size, points);
      const seen = label ? shown(label.box) : 0;
      if (!label || !seen || seen + size / 10 <= most) continue;
      best = label;
      most = seen + size / 10;
      if (seen === 1) break;
    }
    if (best) taken.push(best.box);
    return best;
  };
  const own = place(d.own, [NAME, 5.2, 4.55, 3.95, NAME_MIN], 36);
  const away = (g: Ground) => Math.hypot(g.at[0] - MIDDLE, g.at[1] - MIDDLE);
  const next = [...d.next].sort((a, b) => away(a) - away(b));
  return { own, next: next.flatMap((g) => place(g, [NEXT], 12) ?? []) };
}
