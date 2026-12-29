// The account's plan without DOM (tests/go-plan.test.ts): the towns the account has cameras in,
// what stands on them, the arithmetic of the tilted view, and whose turn a wheel is. Places are
// points of the world's square (Web Mercator, 0 to 1), as the map draws them. Nothing here reads
// the map, the network or the catalogue: planmap.ts and planview.ts do.
import type { InvCamera } from "./model.ts";

/** [west, south, east, north], degrees (tiles/areas.json's order). */
export type Bounds = [number, number, number, number];
export type Point = [number, number];

/** The share of the plane the town's longer side fills (the board's: 87 %). */
const FIT = 0.87;
/** The world's side at zoom 0, px (MapLibre's). */
const WORLD = 512;

/** lon, lat → the world's square (x right, y down). */
export const world = ([lon, lat]: Point): Point => {
  const r = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
};
/** And back. */
export const lngLat = ([x, y]: Point): Point => [
  x * 360 - 180,
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
];
/** The world's side at `zoom`, px. */
export const sizeAt = (zoom: number): number => WORLD * 2 ** zoom;

/** Bounds drawn from points (no outline, no index of areas): their box with a tenth around,
 * never thinner than a few hundred metres; null without a point. */
export function boundsAround(points: Point[]): Bounds | null {
  if (!points.length) return null;
  const lon = points.map((p) => p[0]);
  const lat = points.map((p) => p[1]);
  const [w, s, e, n] = [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)];
  const padLon = Math.max((e - w) * 0.1, 0.003);
  const padLat = Math.max((n - s) * 0.1, 0.002);
  return [w - padLon, s - padLat, e + padLon, n + padLat];
}

/** The plane's side on the screen, from its column's: the board's 580 px in 648 × 860, and
 * 348 px in the phone's block of 390 × 420. */
export const sideFor = (width: number, height: number): number =>
  Math.round(Math.max(240, Math.min(width * 0.895, Math.max(height * 0.675, 348))));

const corners = (b: Bounds): [Point, Point] => [world([b[0], b[3]]), world([b[2], b[1]])];
/** The bounds' middle, as the map has it. */
export function middle(b: Bounds): Point {
  const [[x0, y0], [x1, y1]] = corners(b);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

/** The zoom that shows the whole town on a plane of `side` px. */
export function wholeZoom(b: Bounds, side: number): number {
  const [[x0, y0], [x1, y1]] = corners(b);
  return Math.log2((FIT * side) / (Math.max(x1 - x0, y1 - y0, 1e-9) * WORLD));
}

/** The nearest view that keeps the town under the eye: whole, it is in the middle; closer, the
 * middle goes up to the town's edges. */
export function held(
  center: Point,
  zoom: number,
  whole: number,
  closest: number,
  b: Bounds,
): { center: Point; zoom: number } {
  const z = Math.min(closest, Math.max(whole, zoom));
  const free = 1 - 2 ** (whole - z);
  const [[x0, y0], [x1, y1]] = corners(b);
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const [x, y] = world(center);
  const near = (v: number, m: number, half: number) =>
    Math.min(m + half * free, Math.max(m - half * free, v));
  const at: Point = [near(x, mx, (x1 - x0) / 2), near(y, my, (y1 - y0) / 2)];
  return { center: at[0] === x && at[1] === y ? center : lngLat(at), zoom: z };
}

// --- the towns and their pins -----------------------------------------------------------

/** A camera of the account's list. */
export type PlanCamera = { id: string; name: string | null; kind: string; at: Point | null };
export type Place = {
  code: string;
  name: string;
  /** How many cameras the account has there (the dashboard's), the list's page apart. */
  cameras: number;
  items: PlanCamera[];
};

/** The towns the account has cameras in (Paris, Lyon and Marseille are one each, as in its
 * figures), most cameras first, then by name, each with the cameras of the inventory's page that
 * stand in it. A camera of the page with no commune (no game tables on the server) belongs to
 * none; a town the page names and the dashboard does not is added at its own count. */
export function places(
  towns: { code: string; name: string; cameras: number }[],
  inventory: InvCamera[],
): Place[] {
  const out = new Map<string, Place>();
  for (const { code, name, cameras } of towns) out.set(code, { code, name, cameras, items: [] });
  for (const c of inventory) {
    if (!c.commune) continue;
    const { town: code, town_name: name } = c.commune;
    const p = out.get(code) ?? { code, name, cameras: 0, items: [] };
    out.set(code, p);
    p.items.push({ id: c.camera, name: c.name, kind: c.kind, at: c.at ?? null });
  }
  const all = [...out.values()];
  for (const p of all) p.cameras = Math.max(p.cameras, p.items.length);
  return all.sort((a, b) => b.cameras - a.cameras || a.name.localeCompare(b.name, "fr"));
}

/** What stands on the plan: one of the account's cameras, or a thing to do (its letter). */
export type Pin = {
  id: string;
  kind: string;
  name: string | null;
  /** « B » for what is to do, null for the account's camera. */
  letter: string | null;
  /** Where it stands, in the world's square. */
  at: Point;
};

/** The account's cameras of a place at their positions; one without a position has no pin. */
export const cameraPins = (place: Place): Pin[] =>
  place.items.flatMap(({ at, ...c }) => (at ? [{ ...c, letter: null, at: world(at) }] : []));

/** What is to do nearby (the list's rows, lettered as it letters them) standing over the town
 * drawn; one of the account's own cameras has its pin already. */
export const todoPins = (
  rows: { id: string; kind: string; lngLat: Point; letter: string }[],
  b: Bounds,
): Pin[] =>
  rows
    .filter(({ lngLat: [x, y] }) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])
    .map(({ id, kind, letter, lngLat: at }) => ({ id, kind, letter, name: null, at: world(at) }));

// --- the tilted view --------------------------------------------------------------------

/** How the ground is seen: tilted by TILT, from EYE times the plane's side (the boards'). */
export const TILT_DEG = 58;
const TILT = (TILT_DEG * Math.PI) / 180;
export const EYE = 2.586;
/** Nearer the eye than this share of its distance, nothing is drawn. */
const NEAREST = 0.2;

/** A point of the ground on the screen, `dx`, `dy` px from the view's middle on the plane, the
 * plane turned by `a` radians, seen from `eye` px: px from the middle, and how much larger or
 * smaller things are there. Null behind the eye. */
export function seen(
  dx: number,
  dy: number,
  a: number,
  eye: number,
): [x: number, y: number, scale: number] | null {
  const deep = dx * Math.sin(a) + dy * Math.cos(a);
  const left = eye - deep * Math.sin(TILT);
  if (left < eye * NEAREST) return null;
  const s = eye / left;
  return [(dx * Math.cos(a) - dy * Math.sin(a)) * s, deep * Math.cos(TILT) * s, s];
}

/** How tall a thing lying on the ground looks, for its height there. */
export const LYING = Math.cos(TILT);

// --- the pins that stand together -------------------------------------------------------

/** A pin, px (plan.css): its frame's side, the stem it stands on, and what its count or its letter
 * is, that far out of the frame's corner. */
export const PIN = 30;
export const STEM = 26;
const MARK = 17;
export const MARK_OUT = 7.5;
/** Two pins are one when less than this is seen of the one behind, px on the screen. */
export const SEEN = 14;
/** Behind several others, a pin still shows a square of this side, px, or it joins one of them. */
const PEEP = 10;
/** How much larger or smaller a pin is drawn where things are `s` times their size. */
export const grown = (s: number): number => Math.min(1.25, Math.max(0.85, s));

/** Where the plan is looked at from: the point in its middle, the zoom, its turn (radians), the
 * eye's distance, and how far the screen goes over and under the middle, px. */
export type Seat = {
  center: Point;
  zoom: number;
  turn: number;
  eye: number;
  up: number;
  down: number;
};
/** The same place at every moment of a turn. */
export const around = (seat: Seat): Seat[] =>
  Array.from({ length: 36 }, (_, i) => ({ ...seat, turn: (i * Math.PI) / 18 }));

type Box = { left: number; top: number; right: number; bottom: number };
type Frame = Box & { foot: number; k: number };

/** Each pin's frame as it is seen from `seat`. Past the screen's edges the ground goes on at the
 * scale it has there: what comes into sight is gathered as it will be. */
function frames(pins: Pin[], seat: Seat): Frame[] {
  const size = sizeAt(seat.zoom);
  const [sin, cos] = [Math.sin(seat.turn), Math.cos(seat.turn)];
  const lean = Math.sin(TILT);
  /** How deep on the ground what is seen `y` px from the middle is. */
  const depth = (y: number) => (y * seat.eye) / Math.max(1, LYING * seat.eye + y * lean);
  const [far, near] = [depth(-seat.up), depth(seat.down)];
  return pins.map(({ at }) => {
    const [dx, dy] = [(at[0] - seat.center[0]) * size, (at[1] - seat.center[1]) * size];
    const deep = dx * sin + dy * cos;
    const d = Math.min(near, Math.max(far, deep));
    const s = seat.eye / (seat.eye - d * lean);
    const foot = LYING * (d * s + (deep - d) * s * s);
    const k = grown(s);
    const x = (dx * cos - dy * sin) * s;
    const [half, bottom] = [(PIN / 2) * k, foot - STEM * k];
    return { left: x - half, right: x + half, top: bottom - PIN * k, bottom, foot, k };
  });
}

/** How much of the one behind is seen beside the other, px. */
function beside(a: Frame, b: Frame): number {
  const [back, front] = a.foot <= b.foot ? [a, b] : [b, a];
  return Math.max(
    front.left - back.left,
    back.right - front.right,
    front.top - back.top,
    back.bottom - front.bottom,
  );
}

const meet = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Pins that stand as one: at one of them, `foot`; all of them in the order they were given. `left`:
 * the count or the letter at the frame's other corner, a pin in front hiding the usual one. */
export type Stand = { at: Point; foot: Pin; pins: Pin[]; left: boolean };

/** The pins as they stand, seen from every one of `seats` (the one looked from, or a whole turn):
 * each group at one of its own cameras, never between them, with those of which too little would be
 * seen beside it and no others: a pin does not join it for being near one that did. The camera with
 * the fewest around it first, then the first listed: the most of them stand apart. Seen from one
 * seat, a pin that several hide between them joins the one that hides it most. `closest`: nothing
 * parts them any more, so only those at the same spot are one, others may cover one another. */
export function gather(pins: Pin[], seats: Seat[], closest = false): Stand[] {
  const seen = seats.map((s) => frames(pins, s));
  const px = sizeAt(seats[0].zoom);
  const spot = (a: Pin, b: Pin) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) * px < SEEN;
  const near = pins.map((_, i) => new Set([i]));
  for (let i = 0; i < pins.length; i++)
    for (let j = i + 1; j < pins.length; j++)
      if ((!closest || spot(pins[i], pins[j])) && seen.some((f) => beside(f[i], f[j]) < SEEN)) {
        near[i].add(j);
        near[j].add(i);
      }
  const groups: Group[] = [];
  let left = pins.map((_, i) => i);
  while (left.length) {
    let all = left;
    let foot = left[0];
    for (const i of left) {
      const close = left.filter((j) => near[i].has(j));
      if (close.length < all.length) [foot, all] = [i, close];
    }
    groups.push({ foot, all });
    left = left.filter((i) => !all.includes(i));
  }
  // Read in the list's order, whichever was gathered first.
  for (const g of groups) g.all.sort((a, b) => a - b);
  groups.sort((a, b) => a.all[0] - b.all[0]);
  if (seats.length === 1 && !closest) uncover(groups, pins, seen[0]);
  const aside = seats.length === 1 ? moved(groups, pins, seen[0]) : null;
  return groups.map((g) => ({
    at: pins[g.foot].at,
    foot: pins[g.foot],
    pins: g.all.sort((a, b) => a - b).map((i) => pins[i]),
    left: aside?.has(g) ?? false,
  }));
}

type Group = { foot: number; all: number[] };
/** What is at a frame's corner. */
const mark = (f: Frame, left = false): Box => {
  const [top, out, side] = [f.top - MARK_OUT * f.k, MARK_OUT * f.k, MARK * f.k];
  const x = left ? f.left - out : f.right + out - side;
  return { left: x, right: x + side, top, bottom: top + side };
};
const marked = (g: Group, pins: Pin[]): boolean => g.all.length > 1 || pins[g.foot].letter !== null;

/** Those whose count a pin in front hides, and would not at their other corner. */
function moved(groups: Group[], pins: Pin[], seen: Frame[]): Set<Group> {
  const left = new Set<Group>();
  const front: Box[] = [];
  const order = new Map(groups.map((g, i) => [g, i]));
  const depth = (a: Group, b: Group) =>
    seen[b.foot].foot - seen[a.foot].foot || (order.get(b) ?? 0) - (order.get(a) ?? 0);
  for (const g of [...groups].sort(depth)) {
    const f = seen[g.foot];
    if (marked(g, pins)) {
      const [usual, other] = [mark(f), mark(f, true)];
      const hidden = (box: Box) => front.some((b) => meet(b, box));
      if (hidden(usual) && !hidden(other)) left.add(g);
      front.push(left.has(g) ? other : usual);
    }
    front.push(f);
  }
  return left;
}

/** The groups hidden by several others join one of them, until each shows PEEP px square. */
function uncover(groups: Group[], pins: Pin[], seen: Frame[]): void {
  const boxes = (g: Group): Box[] => {
    const f = seen[g.foot];
    return marked(g, pins) ? [f, mark(f)] : [f];
  };
  for (let i = 0; i < groups.length; i++) {
    const back = seen[groups[i].foot];
    const fronts = groups.filter((g) => {
      const f = seen[g.foot];
      // One seen as deep as the other: the last to stand is in front.
      const over = f.foot > back.foot || (f.foot === back.foot && groups.indexOf(g) > i);
      return over && boxes(g).some((b) => meet(b, back));
    });
    if (fronts.length < 2) continue;
    const hiding = fronts.flatMap(boxes);
    const shows = [back.left, ...hiding.map((b) => b.right)].some((x) =>
      [back.top, ...hiding.map((b) => b.bottom)].some((y) => {
        const part = { left: x, top: y, right: x + PEEP, bottom: y + PEEP };
        return (
          x >= back.left &&
          y >= back.top &&
          part.right <= back.right &&
          part.bottom <= back.bottom &&
          !hiding.some((b) => meet(b, part))
        );
      }),
    );
    if (shows) continue;
    const most = fronts.reduce((a, b) =>
      beside(back, seen[b.foot]) < beside(back, seen[a.foot]) ? b : a,
    );
    most.all.push(...groups[i].all);
    groups.splice(i, 1);
    // Its count is new, and may hide another.
    i = -1;
  }
}

/** A name on the ground: the room its commune gives it, in the world's square. */
export type Label = { text: string; at: Point; own: boolean; room: number };
/** Whether a name `px` wide holds in its commune at `zoom`. */
export const fits = (l: Label, px: number, zoom: number): boolean => l.room * sizeAt(zoom) >= px;

// --- the wheel --------------------------------------------------------------------------

/** Without a turn for this long, ms, the next one is another gesture. */
const REST = 250;

/** Whose a wheel's turn is. A gesture belongs to one of the two from its first turn to its last,
 * a trackpad's run with it: begun over the page, it scrolls the page even when the plan comes
 * under the pointer; begun over the plan, it zooms, and come to the last zoom it does not start
 * scrolling the page. Begun with nothing left to zoom, it is the page's. */
export class Wheel {
  private last = Number.NEGATIVE_INFINITY;
  private way = 0;
  private owner: "map" | "page" = "page";

  /** A turn outside the plan. */
  outside(now: number): void {
    this.last = now;
    this.way = 0;
    this.owner = "page";
  }

  /** A turn over the plan, one way or the other (its sign); `more`: that way there is some zoom
   * left. */
  turn(now: number, way: number, more: boolean): "map" | "page" {
    const same = now - this.last < REST && (this.way === 0 || Math.sign(way) === this.way);
    this.last = now;
    if (!same) this.owner = more ? "map" : "page";
    this.way = Math.sign(way);
    return this.owner;
  }
}
