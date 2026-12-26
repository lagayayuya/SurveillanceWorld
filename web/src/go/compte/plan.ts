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
/** What the tilt and the perspective leave of a distance on the ground, at the worst of the
 * turn: one behind the other, at the far edge. */
const SHOWN = LYING * 0.87;
/** How far apart two pins stand on the ground, px, for `px` of the one behind to stay in sight
 * and in reach at every moment of the turn. */
export const apart = (px: number): number => px / SHOWN;

export type Stand = { at: Point; pins: Pin[] };

/** The pins as they stand at `zoom`: those closer than `gap` px gathered in one, at their middle
 * (the two nearest first, until no two are). */
export function gather(pins: Pin[], gap: number, zoom: number): Stand[] {
  const near = gap / sizeAt(zoom);
  const out: Stand[] = pins.map((p) => ({ at: p.at, pins: [p] }));
  for (;;) {
    let best = near;
    let pair: [number, number] | null = null;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const d = Math.hypot(out[i].at[0] - out[j].at[0], out[i].at[1] - out[j].at[1]);
        if (d < best) {
          best = d;
          pair = [i, j];
        }
      }
    if (!pair) return out;
    const [a, b] = [out[pair[0]], out[pair[1]]];
    const [n, m] = [a.pins.length, b.pins.length];
    const mid = (k: 0 | 1) => (a.at[k] * n + b.at[k] * m) / (n + m);
    out[pair[0]] = { at: [mid(0), mid(1)], pins: [...a.pins, ...b.pins] };
    out.splice(pair[1], 1);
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
