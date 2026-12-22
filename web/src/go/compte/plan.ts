// The account page's commune « in 3D » without DOM (tests/go-plan.test.ts): the plane the
// board draws is a square of 100 units (its SVG's viewBox, and the percentages the pins sit
// at); a commune's bounds are projected into it (equirectangular at the bounds' middle
// latitude, the longer side filling FIT of the square), the account's cameras grouped by
// commune, what is to do nearby its letters, the pins too close to be told apart gathered in
// one. Nothing here reads the map, the network or the catalogue: planview.ts does.
import type { InvCamera } from "./model.ts";

/** [west, south, east, north], degrees (tiles/areas.json's order). */
export type Bounds = [number, number, number, number];

/** The plane's side, in the SVG's units and in percent. */
export const SIZE = 100;
/** The share of the plane the commune's longer side fills (the board's: 87 %). */
export const FIT = 0.87;

const round = (x: number, digits = 2): number => {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};

/** lon/lat → the plane (x right, y down), the bounds' middle at the plane's. */
export function projector(b: Bounds): (lon: number, lat: number) => [number, number] {
  const [w, s, e, n] = b;
  const lat0 = (s + n) / 2;
  const lon0 = (w + e) / 2;
  const cos = Math.cos((lat0 * Math.PI) / 180);
  const side = Math.max((e - w) * cos, n - s, 1e-9);
  const k = (SIZE * FIT) / side;
  return (lon, lat) => [
    round(SIZE / 2 + (lon - lon0) * cos * k),
    round(SIZE / 2 - (lat - lat0) * k),
  ];
}

/** The bounds as a plain frame (no outline served): the rectangle of their proportions. */
export function framePath(b: Bounds): string {
  const proj = projector(b);
  const [x0, y0] = proj(b[0], b[3]);
  const [x1, y1] = proj(b[2], b[1]);
  return `M${x0},${y0}L${x1},${y0}L${x1},${y1}L${x0},${y1}Z`;
}

/** Bounds drawn from points (no outline, no index of areas): their box with a tenth around,
 * never thinner than a few hundred metres; null without a point. */
export function boundsAround(points: [number, number][]): Bounds | null {
  if (!points.length) return null;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of points) {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  const padLon = Math.max((e - w) * 0.1, 0.003);
  const padLat = Math.max((n - s) * 0.1, 0.002);
  return [w - padLon, s - padLat, e + padLon, n + padLat];
}

/** The plane's side on the screen, from its column's: the board's 580 px in 648 × 860, and
 * 348 px in the phone's block of 390 × 420. */
export const sideFor = (width: number, height: number): number =>
  Math.round(Math.max(240, Math.min(width * 0.895, Math.max(height * 0.675, 348))));

// --- the communes and their pins --------------------------------------------------------

/** A camera of the account's list. */
export type PlanCamera = {
  id: string;
  name: string | null;
  kind: string;
  created: boolean;
  at: [number, number] | null;
};
export type Place = {
  code: string;
  name: string;
  /** How many cameras the account has there (the dashboard's), the list's page apart. */
  cameras: number;
  items: PlanCamera[];
};

/** The communes the account has cameras in, most cameras first (ties: the API's order), each
 * with the cameras of the inventory's page that stand in it. A camera of the page with no
 * commune (no game tables on the server) belongs to none; a commune the page names and the
 * dashboard does not is added at its own count. */
export function places(
  communes: { code: string; name: string; cameras: number }[],
  inventory: InvCamera[],
): Place[] {
  const out = new Map<string, Place>();
  for (const c of communes)
    out.set(c.code, { code: c.code, name: c.name, cameras: c.cameras, items: [] });
  for (const c of inventory) {
    const at = c.commune;
    if (!at) continue;
    const p = out.get(at.code) ?? { code: at.code, name: at.name, cameras: 0, items: [] };
    out.set(at.code, p);
    p.items.push({
      id: c.camera,
      name: c.name,
      kind: c.kind,
      created: c.created,
      at: c.at ?? null,
    });
  }
  const all = [...out.values()];
  for (const p of all) p.cameras = Math.max(p.cameras, p.items.length);
  return all
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p.cameras - a.p.cameras || a.i - b.i)
    .map((x) => x.p);
}

/** What stands on the plane: one of the account's cameras, or a thing to do (its letter). */
export type Pin = {
  id: string;
  kind: string;
  name: string | null;
  created: boolean;
  /** « B » for what is to do, null for the account's camera. */
  letter: string | null;
  /** Where it stands on the plane, 0 to 100 from its top left corner (kept inside). */
  x: number;
  y: number;
};

const inPlane = (x: number): number => round(Math.min(98, Math.max(2, x)));

/** The account's cameras of a place at their positions; one without a position has no pin. */
export function cameraPins(place: Place, b: Bounds): Pin[] {
  const proj = projector(b);
  const out: Pin[] = [];
  for (const { at, ...c } of place.items) {
    if (!at) continue;
    const [x, y] = proj(at[0], at[1]);
    out.push({ ...c, letter: null, x: inPlane(x), y: inPlane(y) });
  }
  return out;
}

const inside = (b: Bounds, [lon, lat]: [number, number]): boolean =>
  lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];

/** What is to do nearby (the list's rows, lettered as it letters them) standing inside the
 * commune drawn; one of the account's own cameras has its pin already. */
export function todoPins(
  rows: { id: string; kind: string; lngLat: [number, number]; letter: string }[],
  b: Bounds,
): Pin[] {
  const proj = projector(b);
  return rows
    .filter((r) => inside(b, r.lngLat))
    .map((r) => {
      const [x, y] = proj(r.lngLat[0], r.lngLat[1]);
      const { id, kind, letter } = r;
      return { id, kind, letter, name: null, created: false, x: inPlane(x), y: inPlane(y) };
    });
}

/** How the ground is seen (plan.css): tilted by TILT, from EYE times the plane's side. */
const TILT = (58 * Math.PI) / 180;
const EYE = 2.586;

/** How far from its middle the ground is drawn, in the plane's units. A ground without end
 * would go behind the eye (at EYE / sin TILT = 305): Chromium then loses where the drawing is
 * on the screen, takes the buttons under the plan for apart from it and paints them beneath.
 * It reckons with the drawing's box: the corners too stay in front, REACH × √2. */
export const REACH = 165;
export const EYE_REACH = (EYE / Math.sin(TILT)) * SIZE;

/** What stands on the ground: its foot in the plane's units, then px from that foot, as if at
 * the plane's middle: how far it goes left and right, where it begins above its stem, its top. */
export type Standing = {
  x: number;
  y: number;
  left: number;
  right: number;
  low: number;
  top: number;
};
/** Half its stem, and the room kept around it all (the turn goes on meanwhile), px. */
const STEM = 1;
const CLEAR = 5;

/** About how far around its foot a thing can hide the ground in its turn, in the plane's units:
 * the tilt draws the ground's depth short, the perspective a fifth more. */
export const sweep = (s: Standing, side: number): number =>
  (1.2 * Math.hypot(Math.max(s.left, s.right) + CLEAR, (s.top + CLEAR) / Math.cos(TILT)) * SIZE) /
  side;

/** A point of the plane on the screen, the plane turned by `a` radians: px from its middle, and
 * how much larger or smaller things are there. */
export function seen(x: number, y: number, a: number, side: number): [number, number, number] {
  const [px, py] = [((x - SIZE / 2) * side) / SIZE, ((y - SIZE / 2) * side) / SIZE];
  const deep = px * Math.sin(a) + py * Math.cos(a);
  const s = (EYE * side) / (EYE * side - deep * Math.sin(TILT));
  return [(px * Math.cos(a) - py * Math.sin(a)) * s, deep * Math.cos(TILT) * s, s];
}

/** A box of the ground, in the plane's units; a rectangle of the screen, px from the plane's
 * middle. Both: left, top, right, bottom. */
type Box = readonly [number, number, number, number];
export type Rect = Box;

/** The box's corners on the screen, the plane turned by `a`. */
const quadOf = ([x0, y0, x1, y1]: Box, a: number, side: number) =>
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([x, y]) => seen(x, y, a, side));

function meets(quad: ReturnType<typeof quadOf>, [l, t, r, b]: Rect): boolean {
  const xs = quad.map((q) => q[0]);
  const ys = quad.map((q) => q[1]);
  if (Math.max(...xs) < l || Math.min(...xs) > r) return false;
  if (Math.max(...ys) < t || Math.min(...ys) > b) return false;
  // Apart when one of the box's sides has the whole of it on its outside.
  for (let i = 0; i < 4; i++) {
    const [p, q, o] = [quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]];
    const out = (x: number, y: number) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const way = Math.sign(out(o[0], o[1]));
    if ([out(l, t), out(r, t), out(r, b), out(l, b)].every((d) => d * way < 0)) return false;
  }
  return true;
}

/** Whether the box shows whole, the plane turned by `a`: within the plan's frame, under none of
 * the `over` (its switcher, its buttons, a group's list). */
export function whole(box: Box, a: number, side: number, frame: Rect, over: Rect[]): boolean {
  const quad = quadOf(box, a, side);
  return (
    quad.every(([x, y]) => x >= frame[0] && y >= frame[1] && x <= frame[2] && y <= frame[3]) &&
    !over.some((r) => meets(quad, r))
  );
}

/** Whether `s` hides a part of the box of the ground, the plane turned by `a`. */
export function covers(s: Standing, box: Box, a: number, side: number): boolean {
  const [fx, fy, k] = seen(s.x, s.y, a, side);
  const quad = quadOf(box, a, side);
  const rect = (l: number, low: number, r: number, top: number) =>
    meets(quad, [
      fx - (l + CLEAR) * k,
      fy - (top + CLEAR) * k,
      fx + (r + CLEAR) * k,
      fy - (low - CLEAR) * k,
    ]);
  return rect(s.left, s.low, s.right, s.top) || rect(STEM, 0, STEM, s.low);
}

/** The tilt and the perspective take from a distance on the ground what they leave of it on the
 * screen, at the worst of the turn: one behind the other, at the far edge (plan.css: 58°, a
 * perspective of 2.6 times the side). */
const SHOWN = Math.cos(TILT) * 0.87;

/** How far apart two pins stand on the plane, in its units, for `px` of the one behind to stay
 * in sight and in reach at every moment of the turn. */
export const apart = (px: number, side: number): number => (px / SHOWN / side) * SIZE;

export type Stand = { x: number; y: number; pins: Pin[] };

/** The pins as they stand: those closer than `gap` gathered in one, at their middle (the two
 * nearest first, until no two are), the furthest back first. */
export function gather(pins: Pin[], gap: number): Stand[] {
  const out: Stand[] = pins.map((p) => ({ x: p.x, y: p.y, pins: [p] }));
  for (;;) {
    let best = gap;
    let pair: [number, number] | null = null;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const d = Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y);
        if (d < best) {
          best = d;
          pair = [i, j];
        }
      }
    if (!pair) break;
    const [a, b] = [out[pair[0]], out[pair[1]]];
    const n = a.pins.length + b.pins.length;
    out[pair[0]] = {
      x: round((a.x * a.pins.length + b.x * b.pins.length) / n),
      y: round((a.y * a.pins.length + b.y * b.pins.length) / n),
      pins: [...a.pins, ...b.pins],
    };
    out.splice(pair[1], 1);
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}
