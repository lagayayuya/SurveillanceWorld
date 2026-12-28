// The cameras that colour no street of the map (board 2.25, « caméra sans rue »): a dot each, from
// the zoom the streets take over from the communes' colours to the cameras' own pictograms. Without
// them nothing said that a camera is there: 4,242 of France's, all of them in 132 communes. From one
// file made with the build (/data/jeu/places/streetless.json, lacarte_jeu.streetless: 42 KB),
// asked for from just below that zoom, never by an opening farther out.
//
// Drawn over everything, the names too, and clicked before the ground. Where the streets are: in
// the open commune alone while one is open (its neighbours keep their colours), nowhere while a
// département is. Under a filter the dots of the cameras kept (go/filtres/points.ts) take their
// place; these still answer to a click, those the filter keeps. A camera taken away or moved since
// the build has none here (the living layer, livelayers.ts).
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from "maplibre-gl";
import { CITY_FADE, DETAIL_MIN } from "../layers.ts";
import { isTouch } from "../layout.ts";
import { palette } from "../theme.ts";
import { onOpen, openDep, openUnits } from "./commune/mapside.ts";
import { streetless } from "./data.ts";

/** places/streetless.json (lacarte_jeu.streetless). */
export type StreetlessFile = {
  build_id: string;
  scale: number;
  /** The first ones, that no estimate gives a street; the others have one in « Prudent ». */
  always: number;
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
  /** « Prudent » gives it a street. */
  prudent: boolean;
};

export function dotsOf(f: StreetlessFile): Dot[] {
  let [n, id, x, y] = [0, 0, 0, 0];
  return f.id.map((code, i) => {
    n += f.n[i];
    x += f.x[i];
    y += f.y[i];
    if (typeof code === "number") id += code;
    return {
      id: typeof code === "number" ? `n${id}` : code,
      n,
      at: [x / f.scale, y / f.scale],
      area: f.areas[f.a[i]] ?? null,
      prudent: i >= f.always,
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
      !(d.prudent && asked.est > 1) &&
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
let asking = false;
/** The style is there to be added to. */
let styled = false;
let asked: Asked = { est: 1, keeps: null };
let gone: ReadonlySet<string> = new Set();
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

/** The cameras no longer where the build has them (their ids), from the living layer. */
export function streetlessWithout(map: MlMap, ids: ReadonlySet<string>): void {
  gone = ids;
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

function draw(map: MlMap): void {
  if (!dots || !map.getSource(STREETLESS)) return;
  const here = openDep() === null ? dotsShown(dots, asked, gone, openUnits()) : [];
  const key = here.map((d) => d.n).join();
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
  map.setPaintProperty(STREETLESS, "circle-color", p.level[2]);
  map.setPaintProperty(STREETLESS, "circle-stroke-color", p.halo);
  map.setLayoutProperty(STREETLESS, "visibility", asked.keeps ? "none" : "visible");
  say(map);
}

function say(map: MlMap): void {
  const z = map.getZoom();
  const next = !!dots && !asked.keeps && openDep() === null && z >= FROM && z < DETAIL_MIN;
  if (next === said) return;
  said = next;
  for (const l of told) l();
}

/** The file, once the map comes to where it serves; asked again by a later move if it failed. */
function want(map: MlMap): void {
  if (dots || asking || !styled || map.getZoom() < ASK_FROM || map.getZoom() >= DETAIL_MIN) return;
  asking = true;
  void streetless().then((f) => {
    asking = false;
    if (!f) return;
    dots = dotsOf(f);
    add(map);
    draw(map);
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
}
