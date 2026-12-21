// The account page's commune « in 3D » without DOM (tests/go-compte.test.ts): the plane the
// board draws is a square of 100 units (its SVG's viewBox, and the percentages the pins sit
// at); a commune's bounds are projected into it (equirectangular at the bounds' middle
// latitude, the longer side filling FIT of the square), its outline simplified to a path, the
// account's cameras grouped by commune and given their numbers, what is to do nearby its
// letters. Nothing here reads the map, the network or the catalogue: planview.ts does.
import type { InvCamera } from "./model.ts";

/** [west, south, east, north], degrees (tiles/areas.json's order). */
export type Bounds = [number, number, number, number];

/** The plane's side, in the SVG's units and in percent. */
export const SIZE = 100;
/** The share of the plane the commune's longer side fills (the board's: 87 %). */
export const FIT = 0.87;
/** The simplification's tolerance, in plane units (a tenth of a percent of the plane). */
export const TOLERANCE = 0.12;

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

/** Ramer–Douglas–Peucker on an open polyline (iterative: a ring can be long). */
function simplify(pts: [number, number][], tol: number): [number, number][] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, z] = stack.pop() as [number, number];
    const [ax, ay] = pts[a];
    const [zx, zy] = pts[z];
    const dx = zx - ax;
    const dy = zy - ay;
    const len = Math.hypot(dx, dy) || 1e-9;
    let far = -1;
    let at = 0;
    for (let i = a + 1; i < z; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + zx * ay - zy * ax) / len;
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, z]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A ring (lon/lat points, closed or not) as a path's `M…L…Z` in the plane. */
export function ringPath(
  ring: [number, number][],
  proj: (lon: number, lat: number) => [number, number],
): string {
  let pts = ring.map(([lon, lat]) => proj(lon, lat));
  if (pts.length > 1) {
    const [a, z] = [pts[0], pts[pts.length - 1]];
    if (a[0] === z[0] && a[1] === z[1]) pts = pts.slice(0, -1);
  }
  pts = simplify(pts, TOLERANCE);
  if (pts.length < 3) return "";
  return `${pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("")}Z`;
}

/** Rings (an area's polygons, outer rings and holes) as one path `d`; "" when nothing is left
 * of them after simplifying. */
export function outlinePath(rings: [number, number][][], b: Bounds): string {
  const proj = projector(b);
  return rings
    .map((r) => ringPath(r, proj))
    .filter(Boolean)
    .join("");
}

/** The bounds as a plain frame (no outline known): the rectangle of their proportions. */
export function framePath(b: Bounds): string {
  const proj = projector(b);
  const [x0, y0] = proj(b[0], b[3]);
  const [x1, y1] = proj(b[2], b[1]);
  return `M${x0},${y0}L${x1},${y0}L${x1},${y1}L${x0},${y1}Z`;
}

/** Bounds drawn from points (no index of areas): their box with a tenth around, never
 * thinner than a few hundred metres; null without a point. */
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

// --- the communes and their pins --------------------------------------------------------

/** A camera of the account's list, numbered as that list shows them (from 1). */
export type PlanCamera = { id: string; n: number; kind: string };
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
  inventory.forEach((c, i) => {
    const at = c.commune;
    if (!at) return;
    const p = out.get(at.code) ?? { code: at.code, name: at.name, cameras: 0, items: [] };
    out.set(at.code, p);
    p.items.push({ id: c.camera, n: i + 1, kind: c.kind });
  });
  const all = [...out.values()];
  for (const p of all) p.cameras = Math.max(p.cameras, p.items.length);
  return all
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p.cameras - a.p.cameras || a.i - b.i)
    .map((x) => x.p);
}

export type Pin = {
  id: string;
  kind: string;
  /** « 3 » for the account's camera, « B » for what is to do. */
  mark: string;
  /** Where it stands on the plane, 0 to 100 from its top left corner (kept inside). */
  x: number;
  y: number;
};

const inPlane = (x: number): number => round(Math.min(98, Math.max(2, x)));

/** The account's cameras of a place at their positions: a camera whose position is not known
 * (the map's tiles do not hold it) has no pin. */
export function cameraPins(
  place: Place,
  at: (id: string) => [number, number] | null,
  b: Bounds,
): Pin[] {
  const proj = projector(b);
  const out: Pin[] = [];
  for (const c of place.items) {
    const p = at(c.id);
    if (!p) continue;
    const [x, y] = proj(p[0], p[1]);
    out.push({ id: c.id, kind: c.kind, mark: String(c.n), x: inPlane(x), y: inPlane(y) });
  }
  return out;
}

const inside = (b: Bounds, [lon, lat]: [number, number]): boolean =>
  lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];

/** What is to do nearby (the list's rows, lettered as it letters them) standing inside the
 * commune drawn. */
export function todoPins(
  rows: { id: string; kind: string; lngLat: [number, number]; letter: string }[],
  b: Bounds,
): Pin[] {
  const proj = projector(b);
  return rows
    .filter((r) => inside(b, r.lngLat))
    .map((r) => {
      const [x, y] = proj(r.lngLat[0], r.lngLat[1]);
      return { id: r.id, kind: r.kind, mark: r.letter, x: inPlane(x), y: inPlane(y) };
    });
}

// --- an outline read from the map's tiles ------------------------------------------------

/** A polygon's rings as the map's tiles give them (lon/lat), with the code of its area. */
export type Piece = { code: string; rings: [number, number][][] };

const extent = (rings: [number, number][][]): Bounds => {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings)
    for (const [lon, lat] of r) {
      w = Math.min(w, lon);
      e = Math.max(e, lon);
      s = Math.min(s, lat);
      n = Math.max(n, lat);
    }
  return [w, s, e, n];
};

/** How much of the bounds' width and height the extent covers (the smaller of the two). */
const covers = (have: Bounds, want: Bounds): number => {
  const cw = Math.min(have[2], want[2]) - Math.max(have[0], want[0]);
  const ch = Math.min(have[3], want[3]) - Math.max(have[1], want[1]);
  const fw = cw / Math.max(want[2] - want[0], 1e-9);
  const fh = ch / Math.max(want[3] - want[1], 1e-9);
  return Math.min(fw, fh);
};

/** The share of an area's bounds a piece must span to be taken for the whole area. */
export const WHOLE = 0.97;

/** The rings of an area read from the tiles, or null: the tiles clip a polygon at their
 * edges and give it once per tile, so a unit counts only when one piece spans its bounds (the
 * index's); the widest such piece wins. Anything less would draw a cut outline: null, and the
 * plan is the bounds' frame. `units` are the area's codes (an arrondissement city: several),
 * `of` their bounds. */
export function wholeOutline(
  pieces: Piece[],
  units: string[],
  of: (code: string) => Bounds | null,
): [number, number][][] | null {
  if (!units.length) return null;
  const rings: [number, number][][] = [];
  for (const u of units) {
    const want = of(u);
    if (!want) return null;
    let best: Piece | null = null;
    let bestCover = 0;
    for (const p of pieces) {
      if (p.code !== u) continue;
      const c = covers(extent(p.rings), want);
      if (c >= WHOLE && c >= bestCover) {
        best = p;
        bestCover = c;
      }
    }
    if (!best) return null;
    rings.push(...best.rings);
  }
  return rings;
}
