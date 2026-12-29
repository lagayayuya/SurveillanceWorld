// The cameras that colour no street of the map (board 2.25, « caméra sans rue »), or one too short
// for the tiles to hold it (265): a dot each, from
// the zoom the streets take over from the communes' colours to the cameras' own pictograms. Without
// them nothing said that a camera is there: 4,507 of France's, all of them in 145 communes. From one
// file made with the build (/data/jeu/places/streetless.json, lacarte_jeu.streetless: 45 KB),
// asked for from just below that zoom, never by an opening farther out.
//
// Drawn over everything, the names too, and clicked before the ground. Where the streets are: in
// the open commune alone while one is open (its neighbours keep their colours), nowhere while a
// département is. Under a filter the dots of the cameras kept (go/filtres/points.ts) take their
// place; these still answer to a click, those the filter keeps. A camera taken away or moved since
// the build has none here; one added or moved since has its own where it is now, the build knowing
// no street of it (the living layer, livelayers.ts). Without a network, those of the communes kept
// alone: nothing says of the others whether they are still there.
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from "maplibre-gl";
import { type CameraProps, idsOf } from "../cameratable.ts";
import { CITY_FADE, DETAIL_MIN } from "../layers.ts";
import { isTouch } from "../layout.ts";
import { onNet, pointKept } from "../offline/index.ts";
import { areaCodeAt } from "../participate/place.ts";
import { palette } from "../theme.ts";
import { need } from "../tilewatch.ts";
import { onOpen, openDep, openUnits } from "./commune/mapside.ts";
import { drawnFrom, streetless } from "./data.ts";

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
};
export type Dot = {
  id: string;
  /** Its number in the tiles, what the filters know it by. */
  n: number;
  at: [number, number];
  /** Its commune's (or municipal arrondissement's) code. */
  area: string | null;
  /** The estimates it has no street in. */
  in: "standard" | "prudent" | "both";
  /** Not of the build: added or moved since, what the filters test of it. */
  live?: CameraProps;
};

export function dotsOf(f: StreetlessFile): Dot[] {
  let [n, x, y] = [0, 0, 0];
  return idsOf(f.id).map((id, i) => {
    n += f.n[i];
    x += f.x[i];
    y += f.y[i];
    return {
      id,
      n,
      at: [x / f.scale, y / f.scale],
      area: f.areas[f.a[i]] ?? null,
      in: i < f.always ? "both" : i < f.id.length - (f.last ?? 0) ? "standard" : "prudent",
    };
  });
}

/** What the filters say: the estimate (1: « Standard »), and the cameras they keep (null: no
 * filter). */
export type Asked = { est: number; keeps: ((d: Dot) => boolean) | null };

/** The dots there are: `gone`, the cameras the living layer draws elsewhere or not at all;
 * `units`, the open commune's codes (none: all of them). */
export function dotsShown(
  dots: readonly Dot[],
  asked: Asked,
  gone: ReadonlySet<string>,
  units: readonly string[],
): Dot[] {
  return dots.filter(
    (d) =>
      d.in !== (asked.est > 1 ? "standard" : "prudent") &&
      !gone.has(d.id) &&
      (!units.length || (d.area !== null && units.includes(d.area))) &&
      (!asked.keeps || asked.keeps(d)),
  );
}

export const STREETLESS = "streetless";
/** Its target, unseen: a finger's (44 px) or a mouse's. */
export const STREETLESS_HIT = "streetless-hit";
/** Drawn from here, asked for a little before. */
const FROM = CITY_FADE[1];
const ASK_FROM = FROM - 0.5;
/** Board 2.25: a dot of 10 px, its edge of 2 px half over it. */
const RADIUS = 4;
const EDGE = 2;

let dots: Dot[] | null = null;
/** The style is there to be added to. */
let styled = false;
let asked: Asked = { est: 1, keeps: null };
let gone: ReadonlySet<string> = new Set();
let since: readonly Dot[] = [];
let drawn = "";
let said = false;
const told = new Set<() => void>();

/** The map shows them now, without a filter: the legend says what they are. */
export const streetlessSaid = (): boolean => said;
/** Told each time that changes, until the function given back is called. */
export function onStreetless(l: () => void): () => void {
  told.add(l);
  return () => told.delete(l);
}

/** The filters changed (filters.ts). */
export function streetlessUnder(map: MlMap, next: Asked): void {
  asked = next;
  draw(map);
}

/** From the living layer: the cameras no longer where the build has them (their ids), and those
 * added or moved since, where they are. */
export function streetlessSince(map: MlMap, ids: ReadonlySet<string>, now: readonly Dot[]): void {
  gone = ids;
  since = now;
  draw(map);
}

function add(map: MlMap): void {
  if (map.getSource(STREETLESS)) return;
  const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  map.addSource(STREETLESS, { type: "geojson", data: empty, maxzoom: DETAIL_MIN - 1, buffer: 32 });
  const layer = (id: string, paint: object) =>
    ({
      id,
      type: "circle",
      source: STREETLESS,
      minzoom: FROM,
      maxzoom: DETAIL_MIN,
      paint,
    }) as LayerSpecification;
  // Under the camera in focus only.
  const top = map.getLayer("focus-marker-edge") ? "focus-marker-edge" : undefined;
  map.addLayer(layer(STREETLESS, { "circle-radius": RADIUS, "circle-stroke-width": EDGE }), top);
  const target = isTouch() ? 22 : 12;
  map.addLayer(layer(STREETLESS_HIT, { "circle-radius": target, "circle-opacity": 0 }), top);
  map.on("mouseenter", STREETLESS_HIT, () => {
    map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", STREETLESS_HIT, () => {
    map.getCanvas().style.cursor = "";
  });
}

const NONE: ReadonlySet<string> = new Set();
/** The commune a camera of the living layer stands in, by the tiles in view. */
const placed = (map: MlMap, d: Dot): Dot => ({
  ...d,
  area: areaCodeAt(map.querySourceFeatures("admin", { sourceLayer: "communes" }), d.at) ?? null,
});

function draw(map: MlMap): void {
  if (!map.getSource(STREETLESS)) return;
  const units = openUnits();
  const here =
    openDep() === null
      ? [
          ...dotsShown(
            (dots ?? []).filter((d) => pointKept(d.at)),
            asked,
            gone,
            units,
          ),
          ...dotsShown(units.length ? since.map((d) => placed(map, d)) : since, asked, NONE, units),
        ]
      : [];
  const key = here.map((d) => `${d.id} ${d.live ? d.at : ""}`).join();
  if (key !== drawn) {
    drawn = key;
    (map.getSource(STREETLESS) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: here.map((d) => ({
        type: "Feature",
        properties: { id: d.id },
        geometry: { type: "Point", coordinates: d.at },
      })),
    });
  }
  const p = palette();
  // Set only when they change: called at rest, the same ones again would draw the map for good.
  for (const [prop, colour] of [
    ["circle-color", p.level[2]],
    ["circle-stroke-color", p.halo],
  ] as const)
    if (map.getPaintProperty(STREETLESS, prop) !== colour)
      map.setPaintProperty(STREETLESS, prop, colour);
  // Under a filter every camera kept has a dot already.
  const none = asked.keeps !== null;
  if (Boolean(map.getFilter(STREETLESS)) !== none)
    map.setFilter(STREETLESS, none ? ["literal", false] : null);
  say(map);
}

function say(map: MlMap): void {
  const z = map.getZoom();
  // Without the file, only when one added or moved since the build is drawn.
  const next =
    (!!dots || drawn !== "") && !asked.keeps && openDep() === null && z >= FROM && z < DETAIL_MIN;
  if (next === said) return;
  said = next;
  for (const l of told) l();
}

/** The file, once the map comes to where it serves; said and asked again while it misses there
 * (tilewatch.ts). The cameras added or moved since the build do not wait for it. */
function want(map: MlMap): void {
  const from = (z: number) => map.getZoom() >= z && map.getZoom() < DETAIL_MIN;
  if (dots || !styled || !from(ASK_FROM)) return;
  if (!map.getSource(STREETLESS)) {
    add(map);
    draw(map);
  }
  void need(STREETLESS, {
    ask: () =>
      drawnFrom(streetless, (f) => {
        dots = dotsOf(f);
        draw(map);
      }),
    wanted: () => from(ASK_FROM),
    // Under a filter its own dots say it (filters.ts); an open département has none.
    shown: () => from(FROM) && !asked.keeps && openDep() === null,
  });
}

export function watchStreetless(map: MlMap): void {
  map.once("style.load", () => {
    styled = true;
    want(map);
  });
  map.on("moveend", () => want(map));
  map.on("zoom", () => {
    want(map);
    say(map);
  });
  onOpen(() => draw(map));
  onNet(() => draw(map));
  // The communes' tiles, come since: whose commune the cameras added stand in.
  map.on("idle", () => {
    if (since.length && openUnits().length) draw(map);
  });
}
