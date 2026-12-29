// The streets a field films, worked out on the page: the build cuts them for the cameras where it
// had them (the tiles' portions, layers.ts focus-streets); a camera being moved, or changed since,
// has its field elsewhere, and its streets are the parts of the tiles' segments inside it. Pure
// geometry in the coordinates given: a cut is where a segment crosses the field's edge, whatever
// the scale of each axis.

type Point = [number, number];
export type Ring = Point[];
/** A field's pieces: each a polygon's rings (the outer one, then its holes); pieces may overlap (a
 * tile's edge cuts a field in two, each with its margin). */
export type Pieces = Ring[][];
export type Box = [west: number, south: number, east: number, north: number];

export function boxOf(points: Iterable<number[]>): Box {
  const b: Box = [
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ];
  for (const [x, y] of points) {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }
  return b;
}
export const meets = (a: Box, b: Box): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Even and odd: the outer ring in, its holes out. */
function within([x, y]: Point, rings: Ring[]): boolean {
  let odd = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[j];
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) odd = !odd;
    }
  return odd;
}

/** Where a → b crosses the rings' edges, as shares of the way. */
function crossings(a: Point, b: Point, pieces: Pieces): number[] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const at: number[] = [];
  for (const rings of pieces)
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [px, py] = ring[j];
        const [ex, ey] = [ring[i][0] - px, ring[i][1] - py];
        const den = dx * ey - dy * ex;
        if (!den) continue;
        const t = ((px - a[0]) * ey - (py - a[1]) * ex) / den;
        const u = ((px - a[0]) * dy - (py - a[1]) * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) at.push(t);
      }
  return at.sort((p, q) => p - q);
}

/** The parts of `line` inside `pieces`, each whole from where it comes in to where it goes out. */
export function filmedParts(line: Point[], pieces: Pieces): Point[][] {
  const parts: Point[][] = [];
  let part: Point[] = [];
  const end = () => {
    if (part.length > 1) parts.push(part);
    part = [];
  };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const point = (t: number): Point =>
      t === 0 ? a : t === 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const cuts = [0, ...crossings(a, b, pieces), 1];
    for (let k = 1; k < cuts.length; k++) {
      const [s, e] = [cuts[k - 1], cuts[k]];
      if (e - s < 1e-9) continue;
      const mid = point((s + e) / 2);
      if (!pieces.some((rings) => within(mid, rings))) {
        end();
        continue;
      }
      if (!part.length) part.push(point(s));
      part.push(point(e));
    }
  }
  end();
  return parts;
}

/** A polygon's area, its holes taken off, on a plane tangent to the ground there. */
export function squareMetres(rings: GeoJSON.Position[][]): number {
  const [lng0, lat0] = rings[0][0];
  const [kx, ky] = [111_320 * Math.cos((lat0 * Math.PI) / 180), 111_320];
  const at = ([lng, lat]: GeoJSON.Position) => [(lng - lng0) * kx, (lat - lat0) * ky];
  const ring = (r: GeoJSON.Position[]) =>
    Math.abs(
      r.reduce((sum, p, i) => {
        const [[ax, ay], [bx, by]] = [at(p), at(r[(i + 1) % r.length])];
        return sum + ax * by - bx * ay;
      }, 0),
    ) / 2;
  return ring(rings[0]) - rings.slice(1).reduce((m2, r) => m2 + ring(r), 0);
}
