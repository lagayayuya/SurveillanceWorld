// Every camera of the build, by its compact number (the tiles' `n`), without the tiles: what the
// filters test (tiles/cameras.json: who films, shape, flags, operator; streetfilter.ts reads it
// too) and where it stands (/data/jeu/places/positions.json, lacarte_jeu.positions). Below the
// street level the tiles hold no camera: from these two files the filters count the cameras in
// view and the map draws each one a filter keeps, exactly, at every zoom (2026-12-22: the counts
// were the communes', which know one filter, « publiques »). About 460 KB compressed, asked for
// when a filter or the filters' panel needs them. Pure apart from the reads
// (tests/cameratable.test.ts).
import { drawnFrom, positions } from "./go/data.ts";

export type CameraTable = {
  ops: string[];
  kinds: string[];
  o: number[];
  k: number[];
  fl: number[];
  op: number[];
};
/** jeu/places/positions.json (lacarte_jeu.positions). */
export type PositionsFile = {
  build_id: string;
  scale: number;
  /** Longitudes and latitudes in 1/scale of a degree, each less the one before. */
  x: number[];
  y: number[];
  /** The numbers of no camera (on no map), and of the cameras verified gone. */
  skip: number[];
  gone: number[];
  /** The numbers (each less the one before) and the ids (idsOf) of the cameras whose place is
   * another's too; files made before 2026-12-28 have none. */
  shared?: number[];
  id?: (number | string)[];
};
/** Camera ids as lacarte_jeu.positions.id_steps writes them. */
export function idsOf(steps: readonly (number | string)[]): string[] {
  let id = 0;
  return steps.map((s) => {
    if (typeof s === "string") return s;
    id += s;
    return `n${id}`;
  });
}
/** A camera as the filters see it (the same keys as on camera features; `n` its compact
 * number, the table's index; `gm` set when it is verified gone). */
export type CameraProps = {
  o: string;
  k: string;
  fl: number;
  op?: number;
  n?: number;
  gm?: string;
};

export function propsOf(t: CameraTable, n: number): CameraProps {
  const p: CameraProps = { o: t.ops[t.o[n]], k: t.kinds[t.k[n]], fl: t.fl[n], n };
  if (t.op[n] >= 0) p.op = t.op[n];
  return p;
}

let table: Promise<CameraTable> | null = null;
/** tiles/cameras.json, asked once (again after a failure, which the caller is told). */
export function cameraTable(base = window.location.origin): Promise<CameraTable> {
  table ??= fetch(`${base}/tiles/cameras.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`cameras.json ${r.status}`);
      return r.json() as Promise<CameraTable>;
    })
    .then((t) => {
      if (!Array.isArray(t?.o)) throw new Error("cameras.json: not the file expected");
      return t;
    })
    .catch((e) => {
      table = null;
      throw e;
    });
  return table;
}

/** Longitude and latitude to the unit square of Web Mercator, x to the east, y to the south. */
export function mercator(lng: number, lat: number): [number, number] {
  const s = Math.sin((lat * Math.PI) / 180);
  return [lng / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

/** Is a point (unit square) inside a convex outline, its corners in order, either way round? */
export function inside(outline: readonly [number, number][]): (x: number, y: number) => boolean {
  const xs = outline.map((p) => p[0]);
  const ys = outline.map((p) => p[1]);
  const [w, e] = [Math.min(...xs), Math.max(...xs)];
  const [n, s] = [Math.min(...ys), Math.max(...ys)];
  const turn = Math.sign(
    outline.reduce((a, [x, y], i) => {
      const [u, v] = outline[(i + 1) % outline.length];
      return a + x * v - u * y;
    }, 0),
  );
  return (x, y) =>
    x >= w &&
    x <= e &&
    y >= n &&
    y <= s &&
    outline.every(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length];
      return ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * turn >= 0;
    });
}

/** A place this near the middle of two steps is looked for on both (lacarte_jeu.positions EDGE,
 * twice as far: what is found here always has its id there). */
const EDGE = 0.01;

/** The build's cameras, placed. */
export class Cameras {
  readonly size: number;
  readonly lng: Float64Array;
  readonly lat: Float64Array;
  private x: Float64Array;
  private y: Float64Array;
  /** 0: a camera on the map; 1: verified gone; 2: no camera. */
  private state: Uint8Array;

  readonly table: CameraTable;
  private at: PositionsFile;
  /** The cameras by place, and the ids of those that share one: made when first asked for. */
  private places: Map<string, number[]> | null = null;
  private ids = new Map<number, string>();
  constructor(table: CameraTable, at: PositionsFile) {
    this.table = table;
    this.at = at;
    const size = table.o.length;
    if (at.x.length !== size || at.y.length !== size)
      throw new Error(`positions: ${at.x.length} for ${size} cameras`);
    this.size = size;
    this.lng = new Float64Array(size);
    this.lat = new Float64Array(size);
    this.x = new Float64Array(size);
    this.y = new Float64Array(size);
    this.state = new Uint8Array(size);
    let [i, j] = [0, 0];
    for (let n = 0; n < size; n++) {
      i += at.x[n];
      j += at.y[n];
      this.lng[n] = i / at.scale;
      this.lat[n] = j / at.scale;
      [this.x[n], this.y[n]] = mercator(this.lng[n], this.lat[n]);
    }
    for (const n of at.gone) this.state[n] = 1;
    for (const n of at.skip) this.state[n] = 2;
  }

  /** What the filters test of camera `n`; null for what is no camera. */
  props(n: number): CameraProps | null {
    if (this.state[n] === 2) return null;
    const p = propsOf(this.table, n);
    if (this.state[n] === 1) p.gm = "1";
    return p;
  }

  /** The number of the camera `id` that the build puts at `at` (its true place, a rounding aside);
   * null: none there, or several and not known which (a file without their ids). */
  numberOf(id: string, at: readonly [number, number]): number | null {
    const { scale } = this.at;
    if (!this.places) {
      this.places = new Map();
      for (let n = 0; n < this.size; n++) {
        if (this.state[n] === 2) continue;
        const key = `${Math.round(this.lng[n] * scale)} ${Math.round(this.lat[n] * scale)}`;
        const there = this.places.get(key);
        if (there) there.push(n);
        else this.places.set(key, [n]);
      }
      const names = idsOf(this.at.id ?? []);
      let n = 0;
      (this.at.shared ?? []).forEach((step, i) => {
        n += step;
        this.ids.set(n, names[i]);
      });
    }
    const near = (v: number) =>
      new Set([Math.round(v * scale - EDGE), Math.round(v * scale + EDGE)]);
    const found: number[] = [];
    for (const x of near(at[0]))
      for (const y of near(at[1])) found.push(...(this.places.get(`${x} ${y}`) ?? []));
    // One that shares its place is known by its id alone.
    const named = found.find((n) => this.ids.get(n) === id);
    if (named !== undefined) return named;
    return found.length === 1 && !this.ids.has(found[0]) ? found[0] : null;
  }

  isGone(n: number): boolean {
    return this.state[n] === 1;
  }

  /** The cameras (gone ones too) inside `outline` (inside()'s corners, in the unit square). */
  in(outline: readonly [number, number][]): number[] {
    const test = inside(outline);
    const out: number[] = [];
    for (let n = 0; n < this.size; n++)
      if (this.state[n] !== 2 && test(this.x[n], this.y[n])) out.push(n);
    return out;
  }
}

/** The build's cameras, both files read; null when one of them does not come (asked again at the
 * next call). */
export async function readCameras(): Promise<Cameras | null> {
  try {
    const [t, at] = await Promise.all([cameraTable(), positions()]);
    let cameras: Cameras | null = null;
    // Two files that do not go together: both again.
    if (
      !(await drawnFrom(
        async () => at,
        (file) => {
          cameras = new Cameras(t, file);
        },
      )) &&
      at
    )
      table = null;
    return cameras;
  } catch {
    return null;
  }
}
