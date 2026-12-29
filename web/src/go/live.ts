// The living layer's client (GET /api/live, docs/interface/map.md « The living layer »): the
// cameras whose drawn appearance differs from the tiles' since a contribution was published —
// added, moved, reshaped, removed — fetched by view from the proposals' zoom, kept by camera
// id. go/livelayers.ts draws them as the tiles draw a camera and masks the tiles' own.
//
// Fetched on a settled view (debounced on `moveend`), a superseded request aborted; each
// tile-like cell (a z14 tile) answered stays fresh for CELL_TTL_MS, so that a pan back does
// not ask again at once; `refresh()` (after a send, an undo, a « Rétablir » of this session)
// and the tab shown again ask the whole view now. A failure is silent: the tiles' map stays,
// the next move asks again. No polling.
//
// Pure apart from LiveClient's `call` and timers (tests/live.test.ts): no MapLibre here.

import type { CameraProps } from "../cameratable.ts";

/** What GET /api/live says of a camera (spec « Real JSON shapes »). */
export type LiveProps = {
  /** The camera's id, as the tiles' `id` (`n…`/`w…`/`r…` OSM, `c` + 12 hex digits added). */
  c: string;
  /** Its kind (the tiles' `k`). */
  k: string;
  added: boolean;
  moved: boolean;
  reshaped: boolean;
  removed: boolean;
  name: string | null;
  /** Who films, in the tiles' code (`pub`, `pro`, `pri`, `unk`), as its published answers say. */
  o?: string;
  /** A moved camera's position in the tiles. */
  from?: [number, number];
  /** Its field as the tiles draw one: polygons with `lv` (1-3), `b` (the estimate), `r`. */
  bands?: GeoJSON.FeatureCollection;
  /** From afar (`points=1`), its field simplified: [estimate, level, a polygon's rings]. */
  far?: [number, number, [number, number][][]][];
  /** The estimates in which its field is too small to say what it films: it stands in a wall or
   * looks at its own (rules/reliability.yaml position_check). None indoors, nor from an API of
   * before 2026-12-29. */
  unread?: number[];
};
export type LiveFeature = { at: [number, number]; p: LiveProps };
export type LiveState = "added" | "moved" | "reshaped" | "removed";
/** west, south, east, north (degrees). */
export type Box = [number, number, number, number];

/** The cells' zoom: a z14 tile, about 1.6 km wide in France — a street-level view needs one
 * to four of them. */
export const CELL_Z = 14;
/** How long an answered cell is not asked again (a pan back, a zoom in it). */
export const CELL_TTL_MS = 30_000;
/** The wait after a settled move before asking (a fling settles in several moveends). */
export const DEBOUNCE_MS = 200;
/** The API's bound on a box (api.BBOX_MAX_DEG2: 422 beyond). */
export const MAX_DEG2 = 0.2;

// --- ids -----------------------------------------------------------------------------------

const OSM_TYPE_CODE: Record<string, number> = { n: 0, w: 1, r: 2 };
/** tiles.ADDED_ID_BASE: an added camera's feature id is 2^52 + its 48 bits. */
const ADDED_ID_BASE = 2 ** 52;

/** The tiles' feature id of camera `id` (tiles.numeric_id): an OSM camera's osm id * 3 + its
 * type's code, an added one's 2^52 + its 12 hex digits — the id the cameras' layers filter
 * on (`["id"]`) and their bands carry as `i`. null for an id of neither form. */
export function numericId(id: string): number | null {
  if (/^c[0-9a-f]{12}$/.test(id)) return ADDED_ID_BASE + Number.parseInt(id.slice(1), 16);
  const m = /^([nwr])([0-9]{1,15})$/.exec(id);
  return m ? Number(m[2]) * 3 + OSM_TYPE_CODE[m[1]] : null;
}

/** What a camera's live state is, in one word: removed first, then added, moved, reshaped. */
export function stateOf(p: LiveProps): LiveState | null {
  if (p.removed) return "removed";
  if (p.added) return "added";
  if (p.moved) return "moved";
  if (p.reshaped) return "reshaped";
  return null;
}

// --- cells ---------------------------------------------------------------------------------

const lonToX = (lon: number, n: number) => Math.floor(((lon + 180) / 360) * n);
const latToY = (lat: number, n: number) => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
};
const xToLon = (x: number, n: number) => (x / n) * 360 - 180;
const yToLat = (y: number, n: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;

/** The cells (`x/y` of zoom `z`) a box touches. */
export function cellsOf(box: Box, z = CELL_Z): string[] {
  const n = 2 ** z;
  const [x0, x1] = [lonToX(box[0], n), lonToX(box[2], n)];
  const [y0, y1] = [latToY(box[3], n), latToY(box[1], n)];
  const out: string[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${x}/${y}`);
  return out;
}

/** A cell's box. */
export function cellBox(key: string, z = CELL_Z): Box {
  const n = 2 ** z;
  const [x, y] = key.split("/").map(Number);
  return [xToLon(x, n), yToLat(y + 1, n), xToLon(x + 1, n), yToLat(y, n)];
}

/** The box holding every cell of `keys`. */
export function unionBox(keys: string[], z = CELL_Z): Box {
  const boxes = keys.map((k) => cellBox(k, z));
  return [
    Math.min(...boxes.map((b) => b[0])),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ];
}

export const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
const inside = (b: Box, [lon, lat]: [number, number]) =>
  lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];

/** The requests for `keys`: one box holding them all, or its halves, as many times as the API's
 * bound asks (a wide screen at the lowest zoom served: one per cell were hundreds). */
export function requestBoxes(keys: string[], z = CELL_Z): Box[] {
  return keys.length ? halves(unionBox(keys, z)) : [];
}
function halves(b: Box): Box[] {
  if (area(b) <= MAX_DEG2) return [b];
  const [w, s, e, n] = b;
  const [x, y] = [(w + e) / 2, (s + n) / 2];
  const two: Box[] =
    e - w > n - s
      ? [
          [w, s, x, n],
          [x, s, e, n],
        ]
      : [
          [w, s, e, y],
          [w, y, e, n],
        ];
  return two.flatMap(halves);
}

// --- the state -----------------------------------------------------------------------------

/** The state after an answer for `box`: every camera it lists, as it says; a known camera
 * whose position or tiles' position lies in the box and that it no longer lists is gone (an
 * undo, a deletion refused): back to the tiles'. Kept by camera id, not by cell: the API
 * lists a camera whose contribution or tiles' position is in the box, its point may lie
 * outside. */
export function merge(
  state: ReadonlyMap<string, LiveFeature>,
  box: Box,
  answer: LiveFeature[],
): Map<string, LiveFeature> {
  const listed = new Set(answer.map((f) => f.p.c));
  const out = new Map<string, LiveFeature>();
  for (const [c, f] of state) {
    if (listed.has(c)) continue;
    if (inside(box, f.at) || (f.p.from && inside(box, f.p.from))) continue;
    out.set(c, f);
  }
  for (const f of answer) out.set(f.p.c, keepBands(state.get(f.p.c), f));
  return out;
}

/** An answer from afar (`points=1`) says no whole field: the one known for the same camera at the
 * same place, of the same kind, is kept. */
function keepBands(was: LiveFeature | undefined, f: LiveFeature): LiveFeature {
  if (f.p.bands || f.p.removed || !was?.p.bands) return f;
  const same = was.p.k === f.p.k && was.at[0] === f.at[0] && was.at[1] === f.at[1];
  return same ? { at: f.at, p: { ...f.p, bands: was.p.bands } } : f;
}

/** An answer's features, read defensively (a point and an id, else skipped). */
export function readAnswer(fc: unknown): LiveFeature[] {
  const features = (fc as { features?: unknown[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: LiveFeature[] = [];
  for (const raw of features) {
    const f = raw as GeoJSON.Feature;
    const p = f?.properties as LiveProps | null;
    if (f?.geometry?.type !== "Point" || !p || typeof p.c !== "string") continue;
    const [lon, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    out.push({ at: [lon, lat], p });
  }
  return out;
}

/** Whether a camera's field, in estimate `est`, is too small to say what it films: the tiles' word
 * (`pv`: in both), the living layer's own for the cameras it draws. None of a camera indoors, which
 * has no field to check. */
export function isUnread(
  tile: Record<string, unknown> | null,
  live: LiveProps | null,
  est: number,
): boolean {
  if (live) return Array.isArray(live.unread) && live.unread.includes(est);
  return tile?.pv === 1 && tile.o !== "pri";
}

/** The field told from afar, as features like `bands`' own. */
export const farBands = (f: LiveFeature): GeoJSON.Feature[] =>
  (Array.isArray(f.p.far) ? f.p.far : []).map(([b, lv, coordinates]) => ({
    type: "Feature",
    properties: { b, lv },
    geometry: { type: "Polygon", coordinates },
  }));

/** The tiles' cameras to mask: every camera the state holds, by feature id (cameras: `["id"]`,
 * bands: `i`). A moved, reshaped or removed one is drawn again (or not at all) by the living
 * layer; an added one has no tiles' feature until a build applies it — masked too, so that a
 * build applying it never draws it twice. */
export function maskedIds(state: ReadonlyMap<string, LiveFeature>): number[] {
  const out: number[] = [];
  for (const c of state.keys()) {
    const n = numericId(c);
    if (n !== null) out.push(n);
  }
  return out.sort((a, b) => a - b);
}

/** What the build's files (cameratable.ts, streetless.json) say that is no longer so: `left`, the
 * cameras not where they have them, with the place they have; `here`, those added or moved since,
 * where they are and what the filters test of them. */
export type SinceBuild = {
  left: { id: string; at: [number, number]; removed: boolean }[];
  here: { id: string; at: [number, number]; props: CameraProps & { id: string } }[];
};
export function sinceBuild(state: ReadonlyMap<string, LiveFeature>): SinceBuild {
  const all = [...state.values()];
  return {
    left: all
      .filter((f) => f.p.removed || f.p.moved)
      .map((f) => ({ id: f.p.c, at: f.p.from ?? f.at, removed: f.p.removed })),
    here: all
      .filter((f) => !f.p.removed && (f.p.added || f.p.moved))
      .map((f) => ({ id: f.p.c, at: f.at, props: liveProps(f) })),
  };
}
/** What the filters test of a camera of the living layer. */
export const liveProps = (f: LiveFeature): CameraProps & { id: string } => ({
  o: f.p.o ?? "unk",
  k: f.p.k || "unknown",
  fl: 0,
  id: f.p.c,
});

type Filter = unknown[] | boolean | null | undefined;
/** `filter` with the masked ids left out (`key`: `["id"]` for cameras, `["get", "i"]` for
 * bands): composed, never replacing the layer's own filter (the filters' panel sets it). */
export function withMask(filter: Filter, key: unknown[], ids: readonly number[]): Filter {
  if (!ids.length) return filter;
  const mask = ["!", ["in", key, ["literal", [...ids]]]];
  return filter ? ["all", mask, filter] : mask;
}

// --- the features the layers draw ------------------------------------------------------------

/** The tiles' properties a live camera keeps from its tiles' feature: who films and the
 * filters' flags (the filters keep it as they kept it), the sheet's facts. Not its compact
 * number `n` (its filmed streets are the build's, at its old place or shape: none in focus),
 * its extents (computed from the live field) nor whether that place was to be checked (`pv`:
 * `unread` says it of the field it has now), nor, once reshaped (a new shape, direction,
 * height or tilt published), its direction. */
const DROPPED = new Set(["n", "x0", "x1", "x2", "pv"]);
const RESHAPED_DROPPED = new Set(["d", "ds", "dc"]);
/** An added camera's defaults where the tiles would say: who films unknown, no flag. */
const ADDED_DEFAULTS = { o: "unk", fl: 0, kc: 1 };

/** The live camera's properties, in the tiles' shape (layers.ts reads `k`, `o`, `fl`, `gm`;
 * the sheet `id`, `k`, `o`…): the tiles' feature's when it is known, the live answer's over
 * them (`k`, `name`), `n` -1 (no compact number: no filmed street in focus), and `x<est>` the
 * field's extent around the camera as tiles.field_extents writes it. */
export function cameraProps(
  f: LiveFeature,
  tile?: Record<string, unknown> | null,
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(tile ?? ADDED_DEFAULTS)) {
    if (DROPPED.has(k) || (f.p.reshaped && RESHAPED_DROPPED.has(k))) continue;
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  out.id = f.p.c;
  out.k = f.p.k || "unknown";
  if (f.p.o) out.o = f.p.o;
  out.n = -1;
  if (f.p.name) out.name = f.p.name;
  out.live = stateOf(f.p) ?? "";
  for (const [b, box] of extents(f)) out[`x${b}`] = box;
  return out;
}

/** Per estimate, the display floor's band (lv 1) extent around the camera in whole metres,
 * "west,south,east,north" (tiles.field_extents, focus.ts fieldBounds reads it). */
export function extents(f: LiveFeature): [number, string][] {
  const [lon0, lat0] = f.at;
  const mLat = 111_320;
  const mLon = mLat * Math.cos((lat0 * Math.PI) / 180);
  const boxes = new Map<number, [number, number, number, number]>();
  for (const band of f.p.bands?.features ?? []) {
    const b = Number(band.properties?.b);
    if (Number(band.properties?.lv) !== 1 || !Number.isInteger(b)) continue;
    const g = band.geometry;
    const rings =
      g?.type === "Polygon"
        ? g.coordinates
        : g?.type === "MultiPolygon"
          ? g.coordinates.flat()
          : [];
    const box = boxes.get(b) ?? [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings)
      for (const [lon, lat] of ring) {
        const x = (lon - lon0) * mLon;
        const y = (lat - lat0) * mLat;
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
    if (Number.isFinite(box[0])) boxes.set(b, box);
  }
  return [...boxes].map(([b, [w, s, e, n]]) => [
    b,
    // Within a micrometre of a whole metre: that metre (the degrees' rounding).
    [Math.floor(w + 1e-6), Math.floor(s + 1e-6), Math.ceil(e - 1e-6), Math.ceil(n - 1e-6)].join(
      ",",
    ),
  ]);
}

/** The cameras and their bands as the tiles' layers read them (a GeoJSON feature id = the
 * tiles' feature id; bands with `i` and the camera's `o`, `k`, `fl`, as tiles._band_features
 * writes them, so that the same filters keep them). A removed camera draws nothing. */
export function drawn(
  state: ReadonlyMap<string, LiveFeature>,
  tiles: ReadonlyMap<string, Record<string, unknown>>,
): { cameras: GeoJSON.FeatureCollection; bands: GeoJSON.FeatureCollection } {
  const cameras: GeoJSON.Feature[] = [];
  const bands: GeoJSON.Feature[] = [];
  for (const f of state.values()) {
    const id = numericId(f.p.c);
    if (f.p.removed || id === null) continue;
    const props = cameraProps(f, tiles.get(f.p.c));
    cameras.push({
      type: "Feature",
      id,
      geometry: { type: "Point", coordinates: f.at },
      properties: props,
    });
    for (const band of f.p.bands?.features ?? []) {
      bands.push({
        type: "Feature",
        geometry: band.geometry,
        properties: {
          ...band.properties,
          i: id,
          o: props.o,
          k: props.k,
          fl: props.fl ?? 0,
          ...(props.op !== undefined ? { op: props.op } : {}),
        },
      });
    }
  }
  return {
    cameras: { type: "FeatureCollection", features: cameras },
    bands: { type: "FeatureCollection", features: bands },
  };
}

// --- GET /api/camera, for a camera out of the fetched views --------------------------------------

const OP_CODE: Record<string, string> = {
  public: "pub",
  private_outdoor: "pro",
  private_indoor: "pri",
  unknown: "unk",
};
type Line = { value: unknown; status: string };
/** A camera's tiles-like properties from GET /api/camera (a link to a camera no fetched view
 * holds): its id, kind, who films, height, direction; null when the answer has no position. */
export function fromCamera(
  json: unknown,
): { at: [number, number]; props: Record<string, string | number> } | null {
  const j = json as { camera?: string; kind?: string; lines?: Record<string, Line> } | null;
  const at = j?.lines?.position?.value as [number, number] | undefined;
  if (!j?.camera || !Array.isArray(at) || !at.every(Number.isFinite)) return null;
  const props: Record<string, string | number> = {
    id: j.camera,
    k: j.kind ?? "unknown",
    n: -1,
    fl: 0,
  };
  const owner = j.lines?.owner?.value as string | { class?: string } | undefined;
  const cls = typeof owner === "string" ? owner : owner?.class;
  props.o = OP_CODE[cls ?? ""] ?? "unk";
  const h = j.lines?.height?.value;
  if (typeof h === "number") props.h = h;
  const dirs = j.lines?.direction?.value;
  if (Array.isArray(dirs) && dirs.length) {
    props.d = Math.round(Number(dirs[0]));
    props.ds = dirs.map((d) => Math.round(Number(d))).join(";");
  } else props.d = -1;
  return { at, props };
}

// --- the client -----------------------------------------------------------------------------

export type View = { zoom: number; box: Box };
export type Call = <T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
) => Promise<T>;
export type ClientOptions = {
  call: Call;
  /** The map's view now (null: not ready). */
  view: () => View | null;
  /** The lowest zoom the API serves the living layer at (the proposals' zoom). */
  minZoom: number;
  /** From this zoom to `minZoom`, where they stand is asked for, with their fields simplified
   * (`points=1`): none when not given. */
  pointsFrom?: number;
  now?: () => number;
  /** Told when a fetch ends, whatever its answer (the map draws again: a link waiting for it
   * tries again at the next idle). */
  settled?: () => void;
  ttl?: number;
  debounce?: number;
};

const fixed = (b: Box) => b.map((v) => v.toFixed(6)).join(",");

export class LiveClient {
  state: ReadonlyMap<string, LiveFeature> = new Map();
  /** A camera ever listed in this page: the API publishes on receipt (live mode). */
  seen = false;
  private fresh = new Map<string, number>();
  /** The cells answered without the whole fields. */
  private freshPoints = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abort: AbortController | null = null;
  private running: Promise<void> | null = null;
  private runs = 0;
  private listeners = new Set<() => void>();
  private now: () => number;

  private o: ClientOptions;

  constructor(o: ClientOptions) {
    this.o = o;
    this.now = o.now ?? (() => Date.now());
  }

  /** A fetch scheduled or under way: the state may be about to change. */
  busy(): boolean {
    return this.timer !== null || this.running !== null;
  }

  /** The view settled (`moveend`): its stale cells asked after the debounce. */
  moved(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.load(false);
    }, this.o.debounce ?? DEBOUNCE_MS);
  }

  /** Everything asked again for the view now (a send, an undo, a « Rétablir », the tab shown
   * again); resolves once the answer is drawn (or failed). */
  refresh(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.fresh.clear();
    this.freshPoints.clear();
    return this.load(true);
  }

  /** Told after each change of the state; returns what stops it. */
  on(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Stop the scheduled and running fetches. */
  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.abort?.abort();
  }

  private load(all: boolean): Promise<void> {
    const view = this.o.view();
    const least = this.o.pointsFrom ?? this.o.minZoom;
    if (!view || view.zoom < least) return this.running ?? Promise.resolve();
    const points = view.zoom < this.o.minZoom;
    const t = this.now();
    const ttl = this.o.ttl ?? CELL_TTL_MS;
    const answered = points ? [this.fresh, this.freshPoints] : [this.fresh];
    const known = (k: string) => answered.some((m) => t - (m.get(k) ?? -Infinity) < ttl);
    const cells = cellsOf(view.box).filter((k) => all || !known(k));
    if (!cells.length) return this.running ?? Promise.resolve();
    // A newer request supersedes the one under way: its cells are asked again in this one.
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    const id = ++this.runs;
    const run = (async () => {
      try {
        const boxes = requestBoxes(cells);
        const answers = await Promise.all(
          boxes.map((b) =>
            this.o.call<unknown>(
              "GET",
              `/api/live?bbox=${fixed(b)}${points ? "&points=1" : ""}`,
              undefined,
              abort.signal,
            ),
          ),
        );
        if (abort.signal.aborted) return;
        let state = new Map(this.state);
        boxes.forEach((b, i) => {
          state = merge(state, b, readAnswer(answers[i]));
        });
        const at = this.now();
        for (const k of cells) (points ? this.freshPoints : this.fresh).set(k, at);
        if (state.size) this.seen = true;
        const changed = !sameState(this.state, state);
        this.state = state;
        if (changed) for (const l of this.listeners) l();
      } catch {
        // Offline, refused, aborted: the tiles' map stays; the next move asks again.
      } finally {
        if (this.runs === id) this.running = null;
        if (this.abort === abort) this.abort = null;
        this.o.settled?.();
      }
    })();
    this.running = run;
    return run;
  }
}

/** Two states that draw the same (an answer repeating the last one draws nothing). */
function sameState(
  a: ReadonlyMap<string, LiveFeature>,
  b: ReadonlyMap<string, LiveFeature>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [c, f] of a) {
    const g = b.get(c);
    if (!g || JSON.stringify(f) !== JSON.stringify(g)) return false;
  }
  return true;
}
