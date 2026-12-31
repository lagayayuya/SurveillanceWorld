// A camera's field worked out on the device: what the server answers (POST /api/modify/preview,
// pipeline/lacarte camerafield, viewshed and optics, which stay the reference), drawn at once, for
// anyone, without a request. Same plane (metres, Lambert-93's axes, relative to a point near the
// camera), same figures (optics.json, written from the rules by `lacarte-jeu fields-json`), the
// buildings those of the basemap's tiles (buildings.ts).
//
// In every direction, what is seen goes to the nearest wall: rays are cast at the buildings' corners
// and a hair to each side of them, at the edges of the lenses' angles, and along the free arcs. A
// level is then, ray by ray, the distances where enough of the shape's lenses reach it, cut at the
// wall: no polygon is ever intersected with another. Frozen cases shared with pytest:
// tests/fixtures/field-cases.json. Pure: no map, no DOM.
import {
  clearance,
  contains,
  nearestOnOutline,
  type Poly,
  wayOut,
  type XY,
} from "../../participate/magnet.ts";
import type { Draft } from "./draft.ts";
import table from "./optics.json" with { type: "json" };

/** Horizontal resolution (px), horizontal field of view (deg), weight. */
type Lens = number[];
type Kind = { around: boolean; opening_deg: number; range_m: number; samples: Lens[] };
const KINDS = table.kinds as Record<string, Kind>;

export type FieldCamera = {
  kind: string;
  /** Bearings (deg), none: all around. */
  directions: readonly number[];
  /** Height (m) and downward tilt (deg), only when both are known: the blind zone at its foot. */
  mount: { height: number; tilt: number } | null;
  /** Put there by hand (an add, a move): inside a building it stands under a roof; one from the map
   * is brought out to the front of the wall. */
  placed: boolean;
};
/** A level (1 to 3) of an estimate: its reach (m, rounded up), its polygons (rings, outer first). */
export type Band = { lv: number; b: number; r: number; polygons: XY[][][] };
export type LocalField = { origin: XY; inside: boolean; bands: Band[] };

const TAU = 2 * Math.PI;
const RAD = Math.PI / 180;
const HAIR = 1e-4;
const ARC = table.arc_step_deg * RAD;
/** A tile's points are on a grid of about 20 cm. */
const ON_WALL = 0.25;
const WEIGHT_TIE = 1e-6;
/** A gap between two buildings narrower than this lets nothing through (buildings.prepare). */
const GAP = 2 * table.closing_m;
const turn = (a: number): number => ((a % TAU) + TAU) % TAU;

// --- the buildings around -----------------------------------------------------------------------

/** The buildings of a place, ready for any camera there: their walls (x1, y1, x2, y2), whose each
 * is (-1: what closes a gap between two of them). */
export type Obstacles = { polys: Poly[]; walls: Float64Array; of: Int32Array };

const CELL = 8;
export function obstacles(polys: Poly[]): Obstacles {
  const walls: number[] = [];
  const of: number[] = [];
  const cells = new Map<string, number[]>();
  const put = (i: number, x: number, y: number) => {
    const key = `${x} ${y}`;
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  };
  polys.forEach((poly, p) => {
    for (const ring of poly)
      for (let i = 0; i + 1 < ring.length; i++) {
        const [a, b] = [ring[i], ring[i + 1]];
        const n = of.push(p) - 1;
        walls.push(a[0], a[1], b[0], b[1]);
        const [x0, x1] = [Math.min(a[0], b[0]) - GAP, Math.max(a[0], b[0]) + GAP];
        const [y0, y1] = [Math.min(a[1], b[1]) - GAP, Math.max(a[1], b[1]) + GAP];
        for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++)
          for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) put(n, x, y);
      }
  });
  // Mappers leave a few centimetres between adjoining houses: closed from corner to wall.
  const own = of.length;
  polys.forEach((poly, p) => {
    for (const ring of poly)
      for (let i = 0; i + 1 < ring.length; i++) {
        const [x, y] = ring[i];
        const near = cells.get(`${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`) ?? [];
        for (const w of near) {
          if (of[w] === p || w >= own) continue;
          const k = 4 * w;
          const [qx, qy, d] = foot(x, y, walls[k], walls[k + 1], walls[k + 2], walls[k + 3]);
          if (d < 1e-3 || d >= GAP) continue;
          of.push(-1);
          walls.push(x, y, qx, qy);
        }
      }
  });
  return { polys, walls: Float64Array.from(walls), of: Int32Array.from(of) };
}

/** Nearest point of a wall, and its distance. */
function foot(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): [number, number, number] {
  const [dx, dy] = [bx - ax, by - ay];
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
  const [qx, qy] = [ax + t * dx, ay + t * dy];
  return [qx, qy, Math.hypot(x - qx, y - qy)];
}

/** Whether `poly` comes within `m` of `p`, by its box first. */
function within(poly: Poly, [x, y]: XY, m: number): boolean {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [a, b] of poly[0]) {
    x0 = Math.min(x0, a);
    x1 = Math.max(x1, a);
    y0 = Math.min(y0, b);
    y1 = Math.max(y1, b);
  }
  if (x < x0 - m || x > x1 + m || y < y0 - m || y > y1 + m) return false;
  return contains(poly, [x, y]) || nearestOnOutline(poly, [x, y])[1] <= m;
}

/** The buildings one block with those `p` is in, as far as `m`: the server's are merged. */
function block(obs: Obstacles, p: XY, m: number): Set<number> {
  const near = obs.polys.flatMap((poly, i) => (within(poly, p, m) ? [i] : []));
  const out = new Set(near.filter((i) => contains(obs.polys[i], p)));
  if (!out.size) return out;
  const touch = (a: Poly, b: Poly) =>
    a.some((ring) => ring.some((c) => nearestOnOutline(b, c)[1] < GAP || contains(b, c)));
  for (let grown = true; grown; ) {
    grown = false;
    for (const i of near) {
      if (out.has(i)) continue;
      const a = obs.polys[i];
      if (![...out].some((j) => touch(a, obs.polys[j]) || touch(obs.polys[j], a))) continue;
      out.add(i);
      grown = true;
    }
  }
  return out;
}

/** Where the lens is: half a metre in front of the wall a mapped camera is drawn on or behind
 * (buildings.snap_origin); as it is when too deep inside. */
function front(p: XY, obs: Obstacles, max: number): XY {
  const offset = table.snap_offset_m;
  const near = obs.polys.filter((poly) => within(poly, p, max + offset));
  const clear = clearance(p, near);
  if (clear >= offset) return p;
  const inside = clear < 0;
  const tries: [XY, number][] = [];
  for (const poly of near)
    for (const ring of poly)
      for (let i = 0; i + 1 < ring.length; i++) {
        const [qx, qy, d] = foot(...p, ...ring[i], ...ring[i + 1]);
        if (d <= max) tries.push([[qx, qy], d]);
      }
  tries.sort((a, b) => a[1] - b[1]);
  for (const [[qx, qy], d] of tries) {
    const k = inside ? 1 : -1;
    // On the outline, as near as the tiles say it: a corner's way out is between its two walls.
    if (d >= ON_WALL) {
      const c: XY = [qx + ((k * (qx - p[0])) / d) * offset, qy + ((k * (qy - p[1])) / d) * offset];
      const room = clearance(c, near);
      if (room >= offset * 0.99) return c;
      // A wall two buildings share is no front.
      if (inside && room < 0) continue;
    }
    return wayOut(qx, qy, near, offset);
  }
  return p;
}

// --- what is seen -------------------------------------------------------------------------------

/** Every ray, clockwise from the north, and how far it goes. */
type View = { at: number[]; far: number[] };

const BINS = 720;
/** The walls a camera at `o` may see within `range` (none behind another), as rays read them. */
function facing(o: XY, range: number, obs: Obstacles, roof: Set<number>, under: number) {
  type Wall = {
    x: number;
    y: number;
    ex: number;
    ey: number;
    from: number;
    span: number;
    near: number;
    skip: number;
  };
  const walls: Wall[] = [];
  const { walls: w, of } = obs;
  for (let i = 0; i < of.length; i++) {
    const k = 4 * i;
    const [x, y] = [w[k] - o[0], w[k + 1] - o[1]];
    const [u, v] = [w[k + 2] - o[0], w[k + 3] - o[1]];
    if (Math.min(x, u) > range || Math.max(x, u) < -range) continue;
    if (Math.min(y, v) > range || Math.max(y, v) < -range) continue;
    const near = foot(0, 0, x, y, u, v)[2];
    if (near > range) continue;
    const [a, b] = [turn(Math.atan2(x, y)), turn(Math.atan2(u, v))];
    const d = turn(b - a);
    // Under a roof, what is nearer than its depth stops nothing.
    const skip = roof.has(of[i]) || (of[i] < 0 && roof.size) ? under : 0;
    walls.push({
      x,
      y,
      ex: u - x,
      ey: v - y,
      from: turn((d <= Math.PI ? a : b) - 1e-9),
      span: (d <= Math.PI ? d : TAU - d) + 2e-9,
      near,
      skip,
    });
  }
  // By sectors of half a degree: past a wall that fills one, nothing is seen in it.
  const bin = TAU / BINS;
  const shut = new Float64Array(BINS).fill(range);
  walls.sort((a, b) => a.near - b.near);
  const seen: Wall[] = [];
  const by: Wall[][] = Array.from({ length: BINS }, () => []);
  for (const s of walls) {
    const first = Math.floor(s.from / bin);
    const last = Math.floor((s.from + s.span) / bin);
    let shows = false;
    for (let i = first; i <= last; i++)
      if (s.near <= shut[i % BINS]) {
        shows = true;
        by[i % BINS].push(s);
      }
    if (!shows) continue;
    seen.push(s);
    if (s.skip) continue;
    for (let i = first + 1; i < last; i++) {
      const far = Math.max(hit(s, i * bin), hit(s, (i + 1) * bin));
      if (far < shut[i % BINS]) shut[i % BINS] = far;
    }
  }
  return { seen, by, bin };
}

/** How far along the ray `a` the wall is hit; Infinity: it is not. */
function hit(s: { x: number; y: number; ex: number; ey: number }, a: number): number {
  const [dx, dy] = [Math.sin(a), Math.cos(a)];
  const den = dx * s.ey - dy * s.ex;
  if (Math.abs(den) < 1e-15) return Infinity;
  const t = (s.x * s.ey - s.y * s.ex) / den;
  const u = (s.x * dy - s.y * dx) / den;
  return t >= 0 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}

/** What is seen from `o`: `extra` the bearings to have a ray at, `needed` those anything is drawn
 * at (null: all around), `radii` the distances a level stops at. */
function look(
  o: XY,
  range: number,
  obs: Obstacles,
  roof: Set<number>,
  extra: number[],
  needed: ((a: number) => boolean) | null,
  radii: number[],
): View {
  const under = table.under_roof_m;
  const { seen, by, bin } = facing(o, range, obs, roof, under);
  const roofs = [...roof].map((i) => obs.polys[i]);
  const cast = (a: number): number => {
    let far = range;
    for (const s of by[Math.floor(a / bin) % BINS]) {
      if (s.near > far) break;
      const t = hit(s, a);
      if (t < far && t >= s.skip) far = t;
    }
    if (roofs.length && far > under) {
      const p: XY = [o[0] + under * Math.sin(a), o[1] + under * Math.cos(a)];
      if (roofs.some((r) => contains(r, p))) return under;
    }
    return far;
  };
  const rays: [number, number][] = [];
  const ray = (a: number) => {
    if (!needed || needed(a)) rays.push([a, cast(a)]);
  };
  for (const a of extra) ray(turn(a));
  for (let a = 0; a < TAU - 1e-9; a += ARC) ray(a);
  const met = new Set<string>();
  for (const s of seen)
    for (const [x, y] of [
      [s.x, s.y],
      [s.x + s.ex, s.y + s.ey],
    ]) {
      const d = Math.hypot(x, y);
      const key = `${x.toFixed(3)} ${y.toFixed(3)}`;
      if (d > range || met.has(key)) continue;
      met.add(key);
      const a = turn(Math.atan2(x, y));
      if (needed && !needed(a)) continue;
      // A corner behind another wall changes nothing.
      if (cast(a) < d - 0.02) continue;
      for (const b of [a - HAIR, a, a + HAIR]) ray(turn(b));
    }
  rays.sort((a, b) => a[0] - b[0]);
  const at: number[] = [];
  const far: number[] = [];
  for (const [a, r] of rays) {
    if (at.length && a - at[at.length - 1] < 1e-10) continue;
    at.push(a);
    far.push(r);
  }
  return crossed({ at, far }, radii);
}

/** A ray more wherever a wall crosses one of `radii` between two of them. */
function crossed({ at, far }: View, radii: number[]): View {
  const out: View = { at: [], far: [] };
  for (let i = 0; i < at.length; i++) {
    out.at.push(at[i]);
    out.far.push(far[i]);
    const [r0, r1] = [far[i], far[(i + 1) % at.length]];
    const gap = i + 1 < at.length ? at[i + 1] - at[i] : at[0] + TAU - at[i];
    if (gap < 2 * HAIR || gap > 2 * ARC) continue;
    const between = radii.filter((r) => (r0 - r) * (r1 - r) < 0);
    if (!between.length) continue;
    const [x0, y0] = [r0 * Math.sin(at[i]), r0 * Math.cos(at[i])];
    const [ex, ey] = [r1 * Math.sin(at[i] + gap) - x0, r1 * Math.cos(at[i] + gap) - y0];
    const more: [number, number][] = [];
    for (const r of between) {
      const [a, b, c] = [ex * ex + ey * ey, 2 * (x0 * ex + y0 * ey), r0 * r0 - r * r];
      const root = Math.sqrt(Math.max(0, b * b - 4 * a * c));
      for (const u of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
        if (u <= 0 || u >= 1) continue;
        const d = turn(Math.atan2(x0 + u * ex, y0 + u * ey) - at[i]);
        if (d > 0 && d < gap) more.push([at[i] + d, r]);
      }
    }
    more.sort((a, b) => a[0] - b[0]);
    for (const [a, r] of more) {
      if (a >= TAU) continue;
      out.at.push(a);
      out.far.push(r);
    }
  }
  return out;
}

// --- what the lenses reach ----------------------------------------------------------------------

type Span = [from: number, to: number];
/** By widening angle off the direction (radians), the distances where enough lenses reach a level. */
type Slice = { to: number; spans: Span[] };

function reachOf(px: number, deg: number, ppm: number): number {
  if (deg > table.fisheye_from_deg) return px / (ppm * Math.min(deg, 180) * RAD);
  return px / (2 * ppm * Math.tan((deg * RAD) / 2));
}

/** The ground one lens reaches `ppm` on (optics.sample_extent). */
function extent(px: number, deg: number, ppm: number, mount: FieldCamera["mount"]): Span {
  const cap = table.max_range_m;
  const reach = reachOf(px, deg, ppm);
  if (!mount) return [0, Math.min(reach, cap)];
  const { height: h, tilt } = mount;
  const half = Math.atan(Math.tan((deg * RAD) / 2) * table.aspect_ratio) / RAD;
  const ground = Math.sqrt(Math.max(reach * reach - h * h, 0));
  const near = tilt + half < 90 ? h / Math.tan((tilt + half) * RAD) : 0;
  const far = tilt - half > 0 ? h / Math.tan((tilt - half) * RAD) : Infinity;
  return [near, Math.min(ground, far, cap)];
}

function profile(
  cam: FieldCamera,
  lenses: Lens[],
  ppm: number,
  share: number,
  all: boolean,
): Slice[] {
  const list = lenses.map(([px, deg, w]) => ({
    half: all ? 180 : Math.min(deg / 2, 180),
    span: extent(px, deg, ppm, cam.mount),
    w,
  }));
  const need = Math.max(share * list.reduce((n, l) => n + l.w, 0) - WEIGHT_TIE, 1e-12);
  const halves = [...new Set(list.map((l) => l.half))].sort((a, b) => a - b);
  return halves.map((half) => {
    const on = list.filter((l) => l.half >= half);
    const ends = [...new Set(on.flatMap((l) => l.span))].sort((a, b) => a - b);
    const spans: Span[] = [];
    for (let i = 0; i + 1 < ends.length; i++) {
      const mid = (ends[i] + ends[i + 1]) / 2;
      const w = on.reduce((n, l) => (l.span[0] <= mid && mid <= l.span[1] ? n + l.w : n), 0);
      if (w < need) continue;
      const last = spans[spans.length - 1];
      if (last && ends[i] - last[1] < 1e-9) last[1] = ends[i + 1];
      else spans.push([ends[i], ends[i + 1]]);
    }
    return { to: half * RAD, spans };
  });
}

function merged(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

// --- the field ----------------------------------------------------------------------------------

/** The field of `cam` at `at` among `obs`, metres in, metres out. */
export function fieldAt(cam: FieldCamera, at: XY, obs: Obstacles): LocalField {
  const kind = KINDS[cam.kind] ?? KINDS.unknown;
  const dirs = kind.opening_deg >= 360 ? [] : cam.directions.map((d) => turn(d * RAD));
  const all = kind.around || !dirs.length;
  const roof = cam.placed ? block(obs, at, table.under_roof_m) : new Set<number>();
  const o = cam.placed && roof.size ? at : front(at, obs, table.max_snap_m);
  const inside = !roof.size && obs.polys.some((p) => within(p, o, 0) && contains(p, o));
  if (inside) return { origin: o, inside, bands: [] };

  const drawn = table.levels_ppm.flatMap((ppm, i) =>
    table.estimates.map(({ b, share }) => ({
      lv: i + 1,
      b,
      slices: profile(cam, kind.samples, ppm, share, all),
    })),
  );
  const wide = (kind.opening_deg / 2) * RAD;
  const halves = [...new Set([wide, ...drawn.flatMap((d) => d.slices.map((s) => s.to))])];
  const radii = [...new Set(drawn.flatMap((d) => d.slices.flatMap((s) => s.spans.flat())))];
  const off = (a: number, d: number) => Math.min(turn(a - d), turn(d - a));
  const view = look(
    o,
    Math.min(kind.range_m, Math.max(...radii, 1)),
    obs,
    roof,
    dirs.flatMap((d) => halves.flatMap((h) => [d - h, d + h])),
    dirs.length ? (a) => dirs.some((d) => off(a, d) <= wide + 1e-9) : null,
    radii.filter((r) => r > 0),
  );
  const bands = drawn.flatMap(({ lv, b, slices }): Band[] => {
    const spansAt = (a: number): Span[] => {
      if (all && (!dirs.length || dirs.some((d) => off(a, d) <= wide))) return slices[0].spans;
      if (all) return [];
      const found = dirs.flatMap((d) => slices.find((s) => off(a, d) <= s.to)?.spans ?? []);
      return dirs.length > 1 ? merged(found.map(([p, q]): Span => [p, q])) : found;
    };
    const traced = trace(view, spansAt);
    const far = Math.max(0, ...traced.flat(2).map(([x, y]) => Math.hypot(x, y)));
    // Finer for the few metres of the strongest levels: a lens's edge there is a hand wide.
    const fine = Math.min(table.simplify_m, far / 400);
    const polygons = traced
      .map((p) => p.map((ring) => simplified(ring, fine)).filter((ring) => ring.length > 3))
      .filter((p) => p.length);
    const area = polygons.reduce((n, p) => n + p.reduce((m, ring) => m + areaOf(ring), 0), 0);
    if (Math.abs(area) <= 0.01) return [];
    const there = polygons.map((p) =>
      p.map((ring) => ring.map(([x, y]): XY => [x + o[0], y + o[1]])),
    );
    return [{ lv, b, r: Math.ceil(Math.round(far * 1e6) / 1e6), polygons: there }];
  });
  return { origin: o, inside, bands };
}

/** The outlines of what is drawn: between two rays, each span cut at what is seen on both. A piece
 * of ray with drawing on one side alone is an edge. Rings from the camera, the outer first. */
function trace({ at, far }: View, spansAt: (mid: number) => Span[]): XY[][][] {
  const n = at.length;
  if (n < 2) return [];
  const left: Span[][] = Array.from({ length: n }, () => []);
  const right: Span[][] = Array.from({ length: n }, () => []);
  type End = { key: string; at: XY };
  const end = (i: number, r: number): End =>
    r < 1e-6
      ? { key: "o", at: [0, 0] }
      : { key: `${i} ${r.toFixed(5)}`, at: [r * Math.sin(at[i]), r * Math.cos(at[i])] };
  const edges = new Map<string, { from: XY; to: End }[]>();
  const add = (a: End, b: End) => {
    if (a.key === b.key) return;
    const list = edges.get(a.key);
    if (list) list.push({ from: a.at, to: b });
    else edges.set(a.key, [{ from: a.at, to: b }]);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const gap = j ? at[j] - at[i] : at[0] + TAU - at[i];
    if (gap > 2 * ARC) continue;
    for (const [r0, r1] of spansAt(turn(at[i] + gap / 2))) {
      const a: Span = [Math.min(r0, far[i]), Math.min(r1, far[i])];
      const b: Span = [Math.min(r0, far[j]), Math.min(r1, far[j])];
      if (a[1] - a[0] < 1e-6 && b[1] - b[0] < 1e-6) continue;
      add(end(i, a[1]), end(j, b[1]));
      add(end(j, b[0]), end(i, a[0]));
      right[i].push(a);
      left[j].push(b);
    }
  }
  const covers = (spans: Span[], r: number) => spans.some(([p, q]) => p < r && r < q);
  for (let i = 0; i < n; i++) {
    const cuts = [...new Set([...left[i], ...right[i]].flat())].sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const mid = (cuts[k] + cuts[k + 1]) / 2;
      const [l, r] = [covers(left[i], mid), covers(right[i], mid)];
      if (r && !l) add(end(i, cuts[k]), end(i, cuts[k + 1]));
      if (l && !r) add(end(i, cuts[k + 1]), end(i, cuts[k]));
    }
  }
  const rings: XY[][] = [];
  for (const [start, list] of edges)
    while (list.length) {
      // Walked until it comes back on itself: each loop closed on the way is a ring of its own.
      let path: { key: string; at: XY }[] = [];
      let key = start;
      for (;;) {
        const back = path.findIndex((p) => p.key === key);
        if (back >= 0) {
          const loop = path.slice(back).map((p) => p.at);
          rings.push([...loop, loop[0]]);
          path = path.slice(0, back);
        }
        const next = edges.get(key)?.pop();
        if (!next) break;
        path.push({ key, at: next.from });
        key = next.to.key;
      }
    }
  const outer = rings.filter((r) => areaOf(r) < 0).map((r): XY[][] => [r]);
  for (const hole of rings.filter((r) => areaOf(r) > 0)) {
    const [a, b] = hole;
    const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    (outer.find((p) => contains([p[0]], mid)) ?? outer[0])?.push(hole);
  }
  return outer;
}

/** Twice nothing: the area on the left of a ring (negative: clockwise, an outer one). */
function areaOf(ring: XY[]): number {
  let sum = 0;
  for (let i = 0; i + 1 < ring.length; i++)
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return sum / 2;
}

/** Less points, none farther than `m` from what is left (Douglas and Peucker). */
function simplified(ring: XY[], m: number): XY[] {
  const last = ring.length - 1;
  if (last < 4) return ring;
  // Two halves, from the first point to the farthest from it: a ring has no ends.
  let far = 1;
  const from = (i: number) => Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
  for (let i = 2; i < last; i++) if (from(i) > from(far)) far = i;
  const keep = new Set([0, far, last]);
  const todo: [number, number][] = [
    [0, far],
    [far, last],
  ];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [a, b] = next;
    let [worst, at] = [m, -1];
    for (let i = a + 1; i < b; i++) {
      const d = foot(...ring[i], ...ring[a], ...ring[b])[2];
      if (d > worst) [worst, at] = [d, i];
    }
    if (at < 0) continue;
    keep.add(at);
    todo.push([a, at], [at, b]);
  }
  return ring.filter((_, i) => keep.has(i));
}

// --- the plane ----------------------------------------------------------------------------------

/** Lambert-93 (EPSG:2154), the plane the server measures and turns its bearings in. */
function lambert93(lon: number, lat: number): XY {
  const e = 0.0818191910428158;
  const s = Math.sin(lat * RAD);
  const iso = Math.atanh(s) - e * Math.atanh(e * s);
  const r = 11754255.426096 * Math.exp(-0.725607765053267 * iso);
  const g = 0.725607765053267 * (lon - 3) * RAD;
  return [700000 + r * Math.sin(g), 12655612.049876 - r * Math.cos(g)];
}

/** Metres around a point, along the server's axes, straight enough for a few hundred of them. */
export type Plane = { to: (lon: number, lat: number) => XY; back: (p: XY) => [number, number] };
export function planeAt(lon0: number, lat0: number): Plane {
  const d = 1e-4;
  const [x0, y0] = lambert93(lon0, lat0);
  const [ax, ay] = lambert93(lon0 + d, lat0).map((v, i) => (v - [x0, y0][i]) / d);
  const [bx, by] = lambert93(lon0, lat0 + d).map((v, i) => (v - [x0, y0][i]) / d);
  const det = ax * by - bx * ay;
  return {
    to: (lon, lat) => [
      ax * (lon - lon0) + bx * (lat - lat0),
      ay * (lon - lon0) + by * (lat - lat0),
    ],
    back: ([x, y]) => [lon0 + (by * x - bx * y) / det, lat0 + (ax * y - ay * x) / det],
  };
}

// --- the camera of a draft ----------------------------------------------------------------------

const said = <T>(v: T | "unknown" | undefined): T | undefined => (v === "unknown" ? undefined : v);

/** The camera a draft makes, as the server reads its answers (modified_camera): a bearing for a shape
 * that takes one, a tilt for one that takes it once its height is known. `moved`, `direction`: what
 * is being chosen. Null: one that films inside, no field. */
export function fieldCamera(
  d: Pick<Draft, "adding" | "cam" | "q" | "drawn" | "kindNow">,
  now: { moved?: boolean; direction?: number } = {},
): FieldCamera | null {
  const { props } = d.cam;
  if (!d.adding && props.o === "pri") return null;
  const c = d.drawn();
  const kind = d.kindNow();
  const deg = now.direction ?? (typeof c.direction === "number" ? c.direction : undefined);
  const own = d.adding ? [] : String(props.ds ?? props.d ?? "").split(";");
  const directions =
    deg !== undefined && d.q.direction_kinds.includes(kind)
      ? [deg]
      : own.filter((v) => v !== "" && Number(v) >= 0).map(Number);
  const answered = said(c.height);
  const height = answered
    ? d.q.height_m[answered]
    : !d.adding && Number(props.hc ?? 0) > 0
      ? Number(props.h)
      : undefined;
  const classes = table.tilt_deg as Record<string, number>;
  const lean = said(c.tilt);
  const takes = (d.q.editor_tilt_kinds ?? d.q.tilt_kinds).includes(kind);
  const tilt = classes[(takes && lean) || (d.adding ? "" : String(props.t ?? ""))];
  return {
    kind,
    directions,
    mount: height !== undefined && tilt !== undefined ? { height, tilt } : null,
    placed: Boolean(d.adding || now.moved || c.move || props.pm || props.am),
  };
}
