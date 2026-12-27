// The communes' outlines (jeu/places/<dép>-outlines.json, lacarte_jeu.outlines) read for the
// account's plan: a town's ground and the communes around it, their borders told apart (the town's
// edge, the lines between its arrondissements, the others') by the arcs they share, and the names
// to write on it. Pure (tests/go-plan.test.ts).
import { isArrondissement, parentCommune, shortPlace } from "../../arrondissements.ts";
import { type Bounds, type Label, type Point, world } from "./plan.ts";

/** A commune in the file: its name, its label's point, its rings (arc numbers, `~i` the arc i
 * from its end). */
type Entry = [name: string, x: number, y: number, rings: number[][]];
export type Outlines = { scale: number; arcs: number[][]; communes: Record<string, Entry> };

export type Drawn = {
  bounds: Bounds;
  /** The communes' ground; `own`: the town's. */
  areas: GeoJSON.FeatureCollection;
  /** `kind`: edge, the town's; in, between its arrondissements; border, the others'. */
  lines: GeoJSON.FeatureCollection;
  labels: Label[];
};

/** An arc's points, lon and lat. */
function arcPoints(file: Outlines, i: number): Point[] {
  const steps = file.arcs[i] ?? [];
  const out: Point[] = [];
  let x = 0;
  let y = 0;
  for (let k = 0; k + 1 < steps.length; k += 2) {
    x += steps[k];
    y += steps[k + 1];
    out.push([x / file.scale, y / file.scale]);
  }
  return out;
}

/** A ring's points, the closing one with them. */
function ringPoints(file: Outlines, ring: number[]): Point[] {
  const out: Point[] = [];
  for (const i of ring) {
    const arc = arcPoints(file, i < 0 ? ~i : i);
    if (i < 0) arc.reverse();
    // Its first point is the last one's end.
    for (let k = out.length ? 1 : 0; k < arc.length; k++) out.push(arc[k]);
  }
  return out;
}

/** Whether the ring goes around the point. */
function around(ring: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** A commune's rings as surfaces: each with the holes it goes around (an enclave), an island or
 * an exclave one of its own. */
function surfaces(rings: Point[][]): Point[][][] {
  const within = (r: Point[]) => rings.filter((o) => o !== r && r[0] && around(o, r[0]));
  const out = rings.filter((r) => within(r).length % 2 === 0).map((r) => [r]);
  for (const r of rings) {
    const [shell] = within(r);
    if (within(r).length % 2) out.find(([o]) => o === shell)?.push(r);
  }
  return out;
}

const boundsOf = (points: Point[]): Bounds => {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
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

const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

/** The town `code`, a commune or the arrondissements of Paris, Lyon or Marseille together, with
 * the file's other communes around it; null when the file does not hold it. */
export function drawn(file: Outlines, code: string): Drawn | null {
  const mine = (c: string) => parentCommune(c) === code || c === code;
  const areas: GeoJSON.Feature[] = [];
  const labels: Label[] = [];
  const points: Point[] = [];
  /** How many of the town's own communes each arc bounds. */
  const sides = new Map<number, number>();
  for (const [c, [name, x, y, rings]] of Object.entries(file.communes)) {
    const own = mine(c);
    const outline = rings.map((r) => ringPoints(file, r));
    if (own) for (const r of outline) for (const p of r) points.push(p);
    areas.push({
      type: "Feature",
      properties: { own },
      geometry: { type: "MultiPolygon", coordinates: surfaces(outline) },
    });
    for (const r of rings)
      for (const i of r) {
        const arc = i < 0 ? ~i : i;
        sides.set(arc, (sides.get(arc) ?? 0) + Number(own));
      }
    const b = boundsOf(outline.flat());
    const [x0, y0] = world([b[0], b[3]]);
    const [x1, y1] = world([b[2], b[1]]);
    labels.push({
      text: groundName(c, name),
      at: world([x / file.scale, y / file.scale]),
      own,
      room: Math.min(x1 - x0, y1 - y0),
    });
  }
  if (!points.length) return null;
  const lines = [...sides].map(
    ([arc, own]): GeoJSON.Feature => ({
      type: "Feature",
      properties: { kind: own > 1 ? "in" : own ? "edge" : "border" },
      geometry: { type: "LineString", coordinates: arcPoints(file, arc) },
    }),
  );
  return { bounds: boundsOf(points), areas: collection(areas), lines: collection(lines), labels };
}

/** A town whose outline is not known: its bounds, as a frame. */
export function framed(b: Bounds): Drawn {
  const [w, s, e, n] = b;
  const ring = [
    [w, s],
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ];
  const of = (properties: object, geometry: GeoJSON.Geometry) =>
    collection([{ type: "Feature", properties, geometry }]);
  return {
    bounds: b,
    areas: of({ own: true }, { type: "Polygon", coordinates: [ring] }),
    lines: of({ kind: "edge" }, { type: "LineString", coordinates: ring }),
    labels: [],
  };
}
