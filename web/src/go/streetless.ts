// What the cameras film that the tiles do not hold, from the zoom the streets take over from the
// communes' colours. Of the cameras that colour no street there: the pieces of way in their field
// that are no axis (a footpath beside a road, a sidewalk) or too short for the tiles, until the tiles
// have them. Of every camera: the ways the map does not measure (lanes.ts), at every zoom. Never a
// street guessed beside a camera; one with no way at all in its field is a dot, up to the cameras'
// own zoom, unless that field is so small that nobody knows what the camera films (it stands in a
// wall, or looks at its own: the file has nothing of it, the living layer says it, live.ts isUnread):
// it appears with the others, its sheet says why (user decisions, 2026-12-29). From one file made with the build
// (/data/jeu/places/streetless.json, lacarte_jeu.streetless) and one per département in view, asked
// for from just below that zoom, never by an opening farther out.
//
// Below z15, where the streets are: in the open commune alone while one is open (its neighbours keep
// their colours), nowhere while a département is. Under a filter, those of the cameras it keeps,
// whose dots are the filter's own (go/filtres/points.ts). A camera changed since the build has none
// here: what it films now is worked out on the page from its field (filters.ts drawSince), its
// streets on their own layer, its dot here. They count in no share nor figure; a click on a dot
// opens its camera, on a way it does what it does on any filmed street. Without a network, those of
// the communes kept alone: nothing says of the others whether they are still there.
import type {
  ExpressionSpecification,
  GeoJSONSource,
  LayerSpecification,
  Map as MlMap,
} from "maplibre-gl";
import { idsOf } from "../cameratable.ts";
import { CITY_FADE, DETAIL_MIN, levelColour } from "../layers.ts";
import { onNet, pointKept } from "../offline/index.ts";
import { areaCodeAt } from "../participate/place.ts";
import { palette } from "../theme.ts";
import { need } from "../tilewatch.ts";
import { onOpen, openDep, openUnits } from "./commune/mapside.ts";
import { drawnFrom, lanes, streetless } from "./data.ts";
import { type Around, type Lane, type LaneCamera, lanesIn, lanesOf } from "./lanes.ts";

/** places/streetless.json (lacarte_jeu.streetless). */
export type StreetlessFile = {
  build_id: string;
  scale: number;
  /** The first ones, that no estimate gives a street; then those « Prudent » gives one; then the
   * last ones, that « Standard » alone gives one (none in a file made before 2026-12-28). */
  always: number;
  last?: number;
  n: number[];
  id: (number | string)[];
  x: number[];
  y: number[];
  areas: string[];
  a: number[];
  /** Each one's pieces in « Standard » and in « Prudent »: the level (0: a dot, no point follows), then its points, each from the one before (the first from the
   * camera), in 1/(scale × fine) of a degree. None in a file made before 2026-12-29. */
  fine?: number;
  s?: number[][][];
  p?: number[][][];
  /** The drawn field, in m², under which a camera has no dot here and no reach in its sheet
   * (rules/reliability.yaml position_check). None in a file made before 2026-12-29. */
  least?: number;
  /** The départements with a file of lanes, and where these lie. */
  lanes?: Record<string, Around>;
};
/** A piece of way and its level. */
export type Piece = { lv: number; line: [number, number][] };
export type Camera = {
  id: string;
  /** Its number in the tiles, what the filters know it by. */
  n: number;
  at: [number, number];
  /** Its commune's (or municipal arrondissement's) code. */
  area: string | null;
  /** The estimates it has no street in. */
  in: "standard" | "prudent" | "both";
  /** What it films there, by estimate (1: « Standard »); « dot »: no way at all. */
  films: (est: number) => Piece[] | "dot";
};

export function camerasOf(f: StreetlessFile): Camera[] {
  let [n, x, y] = [0, 0, 0];
  const fine = f.fine ?? 1;
  const by = f.scale * fine;
  return idsOf(f.id).map((id, i) => {
    n += f.n[i];
    x += f.x[i];
    y += f.y[i];
    const [cx, cy] = [x * fine, y * fine];
    return {
      id,
      n,
      at: [x / f.scale, y / f.scale],
      area: f.areas[f.a[i]] ?? null,
      in: i < f.always ? "both" : i < f.id.length - (f.last ?? 0) ? "standard" : "prudent",
      films: (est) => {
        const said = (est > 1 ? f.p : f.s)?.[i] ?? [];
        return said[0]?.[0] === 0 ? "dot" : said.map((piece) => pieceAt(piece, cx, cy, by));
      },
    };
  });
}

function pieceAt([lv, ...moves]: number[], px: number, py: number, by: number): Piece {
  let [x, y] = [px, py];
  const line: [number, number][] = [];
  for (let k = 0; k + 1 < moves.length; k += 2) {
    x += moves[k];
    y += moves[k + 1];
    line.push([x / by, y / by]);
  }
  return { lv, line };
}

/** What the filters say: the estimate (1: « Standard »), the cameras they keep (null: no filter),
 * and the one in focus (its number), whose streets stand out of the others', dimmed. */
export type Asked = {
  est: number;
  keeps: ((c: { id: string; n: number }) => boolean) | null;
  focus?: number | null;
};

/** The cameras drawn: `gone`, those the living layer draws elsewhere or not at all; `units`, the
 * open commune's codes (none: all of them). */
export function camerasShown(
  all: readonly Camera[],
  asked: Asked,
  gone: ReadonlySet<string>,
  units: readonly string[],
): Camera[] {
  return all.filter(
    (d) =>
      d.in !== (asked.est > 1 ? "standard" : "prudent") &&
      !gone.has(d.id) &&
      (!units.length || (d.area !== null && units.includes(d.area))) &&
      (!asked.keeps || asked.keeps(d)),
  );
}

export const STREETLESS = "streetless";
/** The ways the map does not measure, at every zoom from FROM. */
const LANES = "streetless-lanes";
/** The cameras with no way in their field: a dot of 6 px, clicked before the ground (main.ts). */
export const ALONE = "streetless-alone";
const DOT_RADIUS = 3;
/** Closer in the tiles have the sidewalks and the footpaths beside a road (tiles.py). */
const NON_AXIS_MIN = 16;
const PORTIONS = "portions";
/** Drawn from here, asked for a little before. */
const FROM = CITY_FADE[1];
const ASK_FROM = FROM - 0.5;

let built: Camera[] | null = null;
/** A drawn field under this (m²) says nothing of what the camera films; 0: not known yet, or a file
 * of before it was said. */
let least = 0;
export const leastField = (): number => least;
/** Where each département's lanes lie, and those read, by estimate. */
let boxes: Record<string, Around> = {};
const lanesRead = new Map<string, Lane[]>();
const asking = new Set<string>();
/** The cameras' own zoom is reached: the streets are everyone's there. */
let near = false;
/** The style is there to be added to. */
let styled = false;
let asked: Asked = { est: 1, keeps: null };
let gone: ReadonlySet<string> = new Set();
/** The living layer's cameras with no way in their field. */
let bare: readonly { id: string; at: [number, number] }[] = [];
let drawn = "";
let drawnLanes = "";

/** The filters changed (filters.ts). */
export function streetlessUnder(map: MlMap, next: Asked): void {
  asked = next;
  wantLanes(map);
  draw(map);
}

/** From the living layer: the cameras the build no longer has as they are (their ids). */
export function streetlessSince(map: MlMap, ids: ReadonlySet<string>): void {
  gone = ids;
  draw(map);
}

/** The living layer's cameras with no way in their field. */
export function bareCameras(
  map: MlMap,
  now: readonly { id: string; at: [number, number] }[],
): void {
  bare = now;
  draw(map);
}

/** Whether what a camera of the living layer films is drawn below the cameras' own zoom: as the
 * build's, in the open commune alone, nowhere in an open département. */
export function drawnFar(map: MlMap): (at: [number, number]) => boolean {
  const units = openUnits();
  if (openDep() !== null) return () => false;
  if (!units.length) return () => true;
  const tiles = map.querySourceFeatures("admin", { sourceLayer: "communes" });
  return (at) => units.includes(areaCodeAt(tiles, at) ?? "");
}

function add(map: MlMap): void {
  const model = map.getStyle().layers.find((l) => l.id === PORTIONS);
  if (map.getSource(STREETLESS) || !model) return;
  const data: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  // Whole at every zoom: the shortest is a point of the screen at the first.
  map.addSource(STREETLESS, { type: "geojson", data, tolerance: 0 });
  map.addSource(LANES, { type: "geojson", data, buffer: 32 });
  const {
    "source-layer": _,
    filter: __,
    ...like
  } = model as LayerSpecification & { "source-layer"?: string; filter?: unknown };
  // Under the build's own filmed streets: a level these have stays seen.
  for (const [id, more] of [
    [LANES, {}],
    [STREETLESS, { maxzoom: NON_AXIS_MIN, filter: ["==", ["geometry-type"], "LineString"] }],
  ] as const)
    map.addLayer(
      {
        ...like,
        ...more,
        id,
        source: id,
        minzoom: FROM,
        layout: { ...like.layout, "line-sort-key": ["get", "lv"] },
        paint: { ...(like.paint as object), "line-opacity": 1, "line-color": colour() },
      } as LayerSpecification,
      PORTIONS,
    );
  map.addLayer(
    {
      id: ALONE,
      type: "circle",
      source: STREETLESS,
      minzoom: FROM,
      maxzoom: DETAIL_MIN,
      filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": DOT_RADIUS, "circle-color": palette().level[2] },
    },
    map.getLayer("focus-marker-edge") ? "focus-marker-edge" : undefined,
  );
  const cursor = (now: string) => () => {
    map.getCanvas().style.cursor = now;
  };
  map.on("mouseenter", ALONE, cursor("pointer"));
  map.on("mouseleave", ALONE, cursor(""));
}

/** The levels', or under a filter the colour of what it keeps; from the cameras' own zoom, with one
 * in focus, its own streets' and the others dimmed (layers.ts focusedPortionColour). */
function colour(): string | ExpressionSpecification {
  const p = palette();
  const all = asked.keeps ? p.kept : levelColour();
  const own = ["case", ["boolean", ["get", "own"], false], p.focusStreet, p.level[0]];
  // Always a step on the zoom (layers.ts portionColour).
  const one = asked.focus == null ? all : own;
  return ["step", ["zoom"], all, DETAIL_MIN, one] as unknown as ExpressionSpecification;
}

const line = (coordinates: [number, number][], properties: object): GeoJSON.Feature => ({
  type: "Feature",
  properties,
  geometry: { type: "LineString", coordinates },
});

function draw(map: MlMap): void {
  if (!map.getSource(STREETLESS)) return;
  near = map.getZoom() >= DETAIL_MIN;
  const none = !near && openDep() !== null;
  const units = near ? [] : openUnits();
  drawOwn(
    map,
    none
      ? []
      : camerasShown(
          (built ?? []).filter((c) => pointKept(c.at)),
          asked,
          gone,
          units,
        ),
  );
  drawLanes(map, none, units);
  // Set only when it changes: called at rest, the same one again would draw the map for good.
  const now = colour();
  for (const id of [STREETLESS, LANES])
    if (JSON.stringify(map.getPaintProperty(id, "line-color")) !== JSON.stringify(now))
      map.setPaintProperty(id, "line-color", now);
  const dot = palette().level[2];
  if (map.getPaintProperty(ALONE, "circle-color") !== dot)
    map.setPaintProperty(ALONE, "circle-color", dot);
}

function drawOwn(map: MlMap, own: Camera[]): void {
  const key = `${asked.est} ${!!asked.keeps} ${asked.focus} ${own.map((c) => c.id)} ${JSON.stringify(bare)}`;
  if (key === drawn) return;
  drawn = key;
  // Under a filter every camera kept has the filter's dot.
  const dots = asked.keeps
    ? []
    : [...own.filter((c) => c.films(asked.est) === "dot"), ...bare].map(
        ({ id, at }): GeoJSON.Feature => ({
          type: "Feature",
          properties: { id },
          geometry: { type: "Point", coordinates: at },
        }),
      );
  const ways = own.flatMap((c) => {
    const films = c.films(asked.est);
    return films === "dot"
      ? []
      : films.map((p) => line(p.line, { id: c.id, lv: p.lv, own: c.n === asked.focus }));
  });
  (map.getSource(STREETLESS) as GeoJSONSource).setData({
    type: "FeatureCollection",
    features: [...ways, ...dots],
  });
}

/** The pieces of way that a camera drawn films (not gone, in the open commune, kept), at the best
 * level of those alone. */
export function lanesShown(
  all: readonly Lane[],
  { keeps }: Asked,
  gone: ReadonlySet<string>,
  units: readonly string[],
): (Lane & { lv: number })[] {
  const shown = new Map<LaneCamera, boolean>();
  const drawn = (c: LaneCamera): boolean => {
    let yes = shown.get(c);
    if (yes === undefined) {
      yes =
        !gone.has(c.id) &&
        (!units.length || (c.area !== null && units.includes(c.area))) &&
        (!keeps || keeps(c));
      shown.set(c, yes);
    }
    return yes;
  };
  return all.flatMap((l) => {
    const lv = Math.max(0, ...l.cameras.filter((c) => drawn(c.of)).map((c) => c.lv));
    return lv ? [{ ...l, lv }] : [];
  });
}

function drawLanes(map: MlMap, none: boolean, units: readonly string[]): void {
  const read = none ? [] : [...lanesRead].filter(([key]) => key.startsWith(`${asked.est} `));
  const all = read
    .flatMap(([, l]) => lanesShown(l, asked, gone, units))
    .filter((l) => pointKept(l.line[0]));
  // A piece is in the file of each of its cameras' départements.
  const seen = new Map(all.map((l) => [`${l.lv} ${l.line[0]} ${l.line[1]} ${l.line.at(-1)}`, l]));
  const key = `${asked.focus} ${[...seen.keys()]}`;
  if (key === drawnLanes) return;
  drawnLanes = key;
  (map.getSource(LANES) as GeoJSONSource).setData({
    type: "FeatureCollection",
    features: [...seen.values()].map(({ lv, c, cameras, line: at }) =>
      line(at, { lv, ...(c ? { c } : {}), own: cameras.some((o) => o.of.n === asked.focus) }),
    ),
  });
}

const from = (map: MlMap, z: number) => map.getZoom() >= z;
/** The lanes of the départements in view. */
function wantLanes(map: MlMap): void {
  if (!built || !from(map, ASK_FROM)) return;
  const b = map.getBounds();
  for (const dep of lanesIn(boxes, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])) {
    const { est } = asked;
    const key = `${est} ${dep}`;
    if (lanesRead.has(key) || asking.has(key)) continue;
    asking.add(key);
    void drawnFrom(
      () => lanes(dep, est),
      (f) => {
        lanesRead.set(key, lanesOf(f));
        draw(map);
      },
    ).finally(() => asking.delete(key));
  }
}

/** The file, once the map comes to where it serves; said and asked again while it misses there
 * (tilewatch.ts). */
function want(map: MlMap): void {
  wantLanes(map);
  if (built || !styled || !from(map, ASK_FROM)) return;
  if (!map.getSource(STREETLESS)) {
    add(map);
    draw(map);
  }
  void need(STREETLESS, {
    ask: () =>
      drawnFrom(streetless, (f) => {
        built = camerasOf(f);
        least = f.least ?? 0;
        boxes = f.lanes ?? {};
        draw(map);
        wantLanes(map);
      }),
    wanted: () => from(map, ASK_FROM),
    // An open département has none.
    shown: () => from(map, FROM) && openDep() === null,
  });
}

export function watchStreetless(map: MlMap): void {
  map.once("style.load", () => {
    styled = true;
    want(map);
  });
  map.on("moveend", () => want(map));
  map.on("zoom", () => {
    if (!built) want(map);
    if (map.getZoom() >= DETAIL_MIN !== near) draw(map);
  });
  onOpen(() => draw(map));
  onNet(() => draw(map));
}
