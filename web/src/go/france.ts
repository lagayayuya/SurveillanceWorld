// The country from afar (board 2.26): below the communes' zoom the map is France and nothing else,
// on the page's ground. Its communes in their colours, its départements' outlines and its towns
// come from one small file (jeu/places/france.json, lacarte_jeu.france), read when the map goes
// there; the basemap is neither drawn nor asked for (layers.ts BASEMAP_MIN). Past that zoom the
// communes' own tiles take over, and what is not France is veiled (jeu/places/border.json, read
// at rest on the country, or where a border may be in view).
//
// Without its file the map keeps what it had before it, the basemap and the départements' outlines
// (layers.ts basemapFor), and says that some of it does not come (tilewatch.ts, which asks again);
// without the public cameras' own, the legend shows no class: a country without a colour would say
// that no commune has a public camera.
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import {
  ABROAD,
  AREA_FADE,
  atBorder,
  BASEMAP_MIN,
  basemapFor,
  CITY_FADE,
  FRANCE,
  FRANCE_CLASSES,
  FRANCE_GROUND,
  franceOpacity,
  knowCountry,
  LOST_LAYERS,
} from "../layers.ts";
import { lite } from "../lite.ts";
import { need } from "../tilewatch.ts";
import { onOpen, openDep, openUnits } from "./commune/mapside.ts";
import { border, drawnFrom, type FranceFile, france, francePublic } from "./data.ts";
import { holds, outside, type Polygons, placeAt, shapesOf, type Topology } from "./topology.ts";

/** Read from here down: a zoom out has it before it is needed. */
const ASK_BELOW = 12;
/** Where the map stands is meant: not so before it first moves or rests, on its way to an area's link
 * (main.ts), which may well be closer. */
let placed = false;
/** The light map reads it once it serves. */
const askBelow = (): number => (lite() || !placed ? AREA_FADE[1] : ASK_BELOW);
/** The border from here up, just before the basemap shows beyond it; below, once at rest. */
const ASK_BORDER = BASEMAP_MIN - 0.5;

/** Parts of the country with no border and no foreign coast (west, south, east, north), checked
 * against the build's country.geojson: a view within one has nothing to veil. */
const INLAND = [
  [-1, 43.35, 3, 48.7],
  [-2, 46.4, 3, 48.7],
  [-4.4, 47.8, 2, 48.5],
  [0.2, 43, 2.9, 49.6],
  [2, 43.35, 5.6, 48.9],
  [3.2, 45, 5.4, 49.45],
  [5, 43.2, 6.6, 45.9],
  [5, 47.2, 6.7, 48.9],
  [-1.6, 48, 1.6, 49.5],
];
export const inland = ([w, s, e, n]: number[]): boolean =>
  INLAND.some((b) => w >= b[0] && s >= b[1] && e <= b[2] && n <= b[3]);

type Feature = GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Point>;
const feature = (coordinates: Polygons, properties: Record<string, unknown>): Feature => ({
  type: "Feature",
  properties,
  geometry: { type: "MultiPolygon", coordinates },
});
const collection = (features: Feature[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

/** The country's outline and what is around it, its départements with their figures, its towns
 * (`i`: the most populous first). */
export function countryOf(file: FranceFile): GeoJSON.FeatureCollection {
  const shapes = shapesOf(file);
  const land = shapes.get("land") ?? [];
  return collection([
    feature(outside(land), { k: "out" }),
    feature(land, { k: "land" }),
    ...Object.entries(file.departements).map(([c, figures]) =>
      feature(shapes.get(c) ?? [], { k: "dep", c, ...figures }),
    ),
    ...file.towns.map(
      ([nm, x, y], i): Feature => ({
        type: "Feature",
        properties: { k: "town", nm, i },
        geometry: { type: "Point", coordinates: placeAt(x, y, file.bits) },
      }),
    ),
  ]);
}

/** The communes of a class together, as the tiles' own figures say it (layers.ts areaColour): its
 * first share, the cameras counted in one of the two ways alone. */
export function classesOf(file: FranceFile, pub: Topology | null): GeoJSON.FeatureCollection {
  const from = [0, ...file.breaks];
  const of = (shapes: Map<string, Polygons>, mine: (hi: number) => object) =>
    from.flatMap((hi, i) => {
      const some = shapes.get(String(i + 1));
      return some ? [feature(some, { n: 0, n_pub: 0, hi: 0, hi_pub: 0, ...mine(hi) })] : [];
    });
  return collection([
    ...of(shapesOf(file), (hi) => ({ n: 1, hi })),
    ...(pub ? of(shapesOf(pub), (hi_pub) => ({ n_pub: 1, hi_pub })) : []),
  ]);
}

/** What the filters ask of it (filters.ts apply). */
let asked = { publicOnly: false, coloured: true };
let drawn: { file: FranceFile; pub: boolean } | null = null;
let country: Polygons | null = null;
let seen = false;
const told = new Set<() => void>();
/** The files that did not come. */
const lost = new Set<string>();

/** Below the communes' zoom, whether the colours the map should have are there: `coming`, on their
 * way; `lost`, their file did not come (asked again). */
export function franceColours(): "there" | "coming" | "lost" {
  if (!drawn) return lost.has("france") ? "lost" : "coming";
  if (!asked.publicOnly || drawn.pub) return "there";
  return lost.has("france-public") ? "lost" : "coming";
}
const heard = new Set<() => void>();
/** Told each time that may have changed, the communes' zoom crossed too, until the function given
 * back is called. */
export function onFrance(l: () => void): () => void {
  heard.add(l);
  return () => heard.delete(l);
}
/** What the legend says of the communes' colours: `far`, the country's own, a commune without a
 * camera plain; whether they are drawn (franceColours). An open département keeps its communes'. */
export function coloursOf(map: MlMap): { far: boolean; colours: ReturnType<typeof franceColours> } {
  const far = map.getZoom() < AREA_FADE[0] && openDep() === null;
  return { far, colours: far ? franceColours() : "there" };
}
const tellFrance = (): void => {
  for (const l of heard) l();
};

/** Once the map's style is in. */
function styled(map: MlMap, f: () => void): void {
  if (map.getSource(FRANCE)) f();
  else map.once("style.load", f);
}

/** `also`: done with it. A file the browser kept may be read before the map's style is in. */
function put(map: MlMap, source: string, data: GeoJSON.FeatureCollection, also?: () => void): void {
  const set = () => {
    (map.getSource(source) as GeoJSONSource).setData(data);
    also?.();
  };
  if (map.getSource(source)) set();
  else map.once("style.load", set);
}

/** The file `name` read and used, once at a time; asked again while the map is where it serves. */
function ask<T extends object>(
  map: MlMap,
  name: string,
  read: () => Promise<T | null>,
  use: (x: T) => void,
  wanted: () => boolean,
  shown: () => boolean,
): Promise<void> {
  const file = {
    ask: async () => {
      const came = await drawnFrom(read, use);
      if (came) lost.delete(name);
      else lost.add(name);
      plain(map, lost.has("france"));
      tellFrance();
      return came;
    },
    wanted,
    shown,
  };
  return need(name, file);
}

/** Without the country's own drawing, what the map had before it. */
let bare = false;
function plain(map: MlMap, on: boolean): void {
  if (on === bare) return;
  bare = on;
  styled(map, () => {
    for (const [id, from] of basemapFor(on)) {
      const layer = map.getLayer(id);
      if (layer) map.setLayerZoomRange(id, from, layer.maxzoom ?? 24);
    }
    for (const id of LOST_LAYERS) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  });
}

/** `still`: the map at rest. The country seen whole, its border is read then, before it serves:
 * painting the names with it takes the map's workers a moment, which stopped the way in. */
function want(map: MlMap, still = false): Promise<void> | undefined {
  const zoom = map.getZoom();
  const near =
    zoom >= ASK_BORDER
      ? !inland(map.getBounds().toArray().flat())
      : still && !lite() && zoom < BASEMAP_MIN;
  const below = (z: number) => () => map.getZoom() < z;
  if (near && !country)
    void ask(
      map,
      "border",
      border,
      (file) => {
        const land = shapesOf(file).get("land") ?? [];
        const veil = collection([feature(outside(land), {})]);
        country = land;
        knowCountry(land);
        // With the veil, the names beyond it (a change of mode has them from layers.ts).
        put(map, ABROAD, veil, () => {
          const { layers } = map.getStyle();
          for (const [i, l] of layers.entries()) {
            const [beyond, own, great] = atBorder(l);
            if (!own || map.getLayer(beyond.id)) continue;
            map.addLayer(beyond, l.id);
            if (great) map.addLayer(great, layers[i + 1]?.id);
            map.setFilter(l.id, "filter" in own ? own.filter : null);
          }
        });
        look(map);
      },
      () => true,
      // What it would hide is there: nothing misses.
      () => false,
    );
  if (zoom >= askBelow()) return;
  if (!drawn)
    return ask(
      map,
      "france",
      france,
      (file) => {
        const [whole, classes] = [countryOf(file), classesOf(file, null)];
        drawn = { file, pub: false };
        put(map, FRANCE, whole);
        put(map, FRANCE_CLASSES, classes);
        void want(map);
      },
      () => map.getZoom() < askBelow(),
      below(AREA_FADE[1]),
    );
  if (asked.publicOnly && !drawn.pub)
    return ask(
      map,
      "france-public",
      francePublic,
      (pub) => {
        if (!drawn) return;
        const classes = classesOf(drawn.file, pub);
        drawn.pub = true;
        put(map, FRANCE_CLASSES, classes);
      },
      () => asked.publicOnly && map.getZoom() < askBelow(),
      () => asked.publicOnly && map.getZoom() < AREA_FADE[1],
    );
}

/** Its colours stay whole under the communes' until those are in: on a slow network the way in had
 * a moment of neither. Not over an open commune's streets, nor under a filter's bare ground. */
let held = false;
function hold(map: MlMap): void {
  const zoom = map.getZoom();
  const may = asked.coloured && !openUnits().length && zoom < CITY_FADE[0];
  const next = may && (zoom < AREA_FADE[1] || (held && !map.isSourceLoaded("admin")));
  if (next === held || !map.getLayer(FRANCE)) return;
  held = next;
  for (const id of FRANCE_GROUND) map.setPaintProperty(id, "fill-opacity", franceOpacity(next));
}

/** The filters in force: the public cameras' own classes, or no colour at all. */
export function franceUnder(map: MlMap, now: typeof asked): void {
  asked = now;
  void want(map);
  hold(map);
  tellFrance();
}

/** A neighbour is on the screen, or the country alone where its neighbours should be: the legend
 * says it (go/filtres/legende.ts). */
export const isBeyond = (): boolean => seen;
export function onBeyond(l: () => void): () => void {
  told.add(l);
  return () => told.delete(l);
}

/** Land that is not France, looked for on a grid of the view at rest. */
const GRID = [12, 8];
function look(map: MlMap): void {
  const ground = map.getLayer("earth") && country && !inland(map.getBounds().toArray().flat());
  const canvas = map.getCanvas();
  const { clientWidth: w, clientHeight: h } = canvas;
  const { left, top } = canvas.getBoundingClientRect();
  const abroad = (i: number): boolean => {
    const [x, y] = [
      ((i % GRID[0]) + 0.5) * (w / GRID[0]),
      (Math.floor(i / GRID[0]) + 0.5) * (h / GRID[1]),
    ];
    // Not under a panel nor a box.
    if (document.elementFromPoint(left + x, top + y) !== canvas) return false;
    const at = map.unproject([x, y]);
    if (holds(country ?? [], [at.lng, at.lat])) return false;
    return map.queryRenderedFeatures([x, y], { layers: ["earth"] }).length > 0;
  };
  const next =
    (map.getZoom() < BASEMAP_MIN && !bare) ||
    (!!ground && Array.from({ length: GRID[0] * GRID[1] }, (_, i) => i).some(abroad));
  if (next === seen) return;
  seen = next;
  for (const l of told) l();
}

/** Follows the map; resolves once the country is drawn, at once where the map does not open on it. */
export function watchFrance(map: MlMap): Promise<void> {
  const opens = map.getZoom() < BASEMAP_MIN;
  // Said with the legend's first words, which would grow under it at the map's first rest.
  seen = opens;
  const first = want(map);
  map.on("move", () => {
    placed = true;
    void want(map);
  });
  let far = opens;
  map.on("zoom", () => {
    if (far === map.getZoom() < AREA_FADE[0]) return;
    far = !far;
    tellFrance();
  });
  map.on("render", () => hold(map));
  map.on("idle", () => {
    placed = true;
    void want(map, true);
    look(map);
  });
  onOpen(() => hold(map));
  if (!opens || !first) return Promise.resolve();
  return first.then(() => new Promise((done) => (drawn ? map.once("idle", () => done()) : done())));
}
