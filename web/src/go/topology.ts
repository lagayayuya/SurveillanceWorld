// The country's shapes as lacarte_jeu.france writes them (jeu/places/france.json,
// france-public.json, border.json): borders drawn once, their numbers in letters. Pure
// (tests/go-topology.test.ts).

export type Topology = {
  bits: number;
  arcs: string;
  lengths: string;
  shapes: Record<string, string>;
};
type Point = [number, number];
/** A polygon's rings, the outer one first, lon and lat. */
export type Polygons = Point[][][];

/** The numbers of a text: five bits a letter, the lowest first, the sign in the lowest. */
export function numbers(text: string): number[] {
  const out: number[] = [];
  let v = 0;
  let shift = 0;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i) - 63;
    v |= (k & 31) << shift;
    shift += 5;
    if (k & 32) continue;
    out.push(v & 1 ? ~(v >>> 1) : v >>> 1);
    v = 0;
    shift = 0;
  }
  return out;
}

/** A point of the square cut in 2**`bits` steps, lon and lat. */
export function placeAt(x: number, y: number, bits: number): Point {
  const side = 2 ** bits;
  return [
    (x / side) * 360 - 180,
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / side))) * 180) / Math.PI,
  ];
}

/** Every shape of a file, by its key. */
export function shapesOf(file: Topology): Map<string, Polygons> {
  const steps = numbers(file.arcs);
  const arcs: Point[][] = [];
  let at = 0;
  let x = 0;
  let y = 0;
  for (const n of numbers(file.lengths)) {
    const arc: Point[] = [];
    for (let i = 0; i < n; i++) {
      x += steps[at++];
      y += steps[at++];
      arc.push(placeAt(x, y, file.bits));
    }
    arcs.push(arc);
  }
  const out = new Map<string, Polygons>();
  for (const [key, text] of Object.entries(file.shapes)) {
    const list = numbers(text);
    let i = 0;
    let last = 0;
    const ringOf = (): Point[] => {
      const ring: Point[] = [];
      for (let left = list[i++]; left > 0; left--) {
        last += list[i++];
        const arc = arcs[last >> 1];
        // Its first point is the last one's end.
        const n = arc.length;
        for (let k = ring.length ? 1 : 0; k < n; k++) ring.push(arc[last & 1 ? n - 1 - k : k]);
      }
      return ring;
    };
    const polygons = Array.from({ length: list[i++] }, () =>
      Array.from({ length: list[i++] }, ringOf),
    );
    out.set(key, polygons);
  }
  return out;
}

/** The world, but for `land`: each of its holes too. */
export function outside(land: Polygons): Polygons {
  const world: Point[] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  return [[world, ...land.map((p) => p[0])], ...land.flatMap((p) => p.slice(1).map((h) => [h]))];
}

/** Whether `land` holds the point. */
export function holds(land: Polygons, [x, y]: Point): boolean {
  let inside = false;
  for (const ring of land.flat())
    for (let i = 1; i < ring.length; i++) {
      const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
}
