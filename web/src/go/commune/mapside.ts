// What the commune's and the département's panels do to the map: the area outlined, framed in
// the part the panels leave free, its tile's properties read (folded over a city's
// arrondissements), and the last changes' cameras marked while the history tab is open (C-Histo:
// a filled dot for an added camera, a ring for a changed one). The map's layers are layers.ts's;
// the marks are a source and a layer of their own, removed with the panel.
import type { GeoJSONSource, Map as MlMap, PaddingOptions } from "maplibre-gl";
import {
  AREA_SELECTED_LAYERS,
  CITY_FADE,
  COMMUNES_MIN,
  DEP_SELECTED_LAYERS,
  DEPS_TILES_MAX,
  DETAIL_MIN,
} from "../../layers.ts";
import { onTheme } from "../../theme.ts";
import { type AreaIndex, type AreaTile, foldTiles } from "./model.ts";

export { type AreaIndex, boundsOf, unitsOf } from "./model.ts";

/** « + Ajouter une caméra » of the register's block: the map's own add (« ＋ Ajouter »,
 * participate/index.ts), started at the street level in the middle of the area's bounds (the
 * panel closed first); none while the add is not offered. */
export function addInside(
  map: MlMap,
  close: () => void,
  bounds: [number, number, number, number] | null,
): (() => void) | undefined {
  const fab = document.getElementById("fab-add");
  if (!fab || fab.hidden) return undefined;
  return () => {
    const centre: [number, number] = bounds
      ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
      : map.getCenter().toArray();
    close();
    map.once("moveend", () => fab.click());
    map.easeTo({ center: centre, zoom: DETAIL_MIN + 0.5, duration: 600 });
  };
}

let index: Promise<AreaIndex> | null = null;
export const areaIndex = (): Promise<AreaIndex> => {
  index ??= fetch(`${window.location.origin}/tiles/areas.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return index;
};

/** The open area outlined (null: none). */
export function outline(map: MlMap, units: string[] | null, dep: boolean): void {
  const filter = ["in", ["get", "c"], ["literal", units ?? []]];
  for (const id of AREA_SELECTED_LAYERS) if (map.getLayer(id)) map.setFilter(id, filter as never);
  for (const id of DEP_SELECTED_LAYERS)
    if (map.getLayer(id))
      map.setLayoutProperty(id, "visibility", units && dep ? "visible" : "none");
}

/** The area in the free part of the map, at a zoom where its level is drawn. A département
 * first at most at its tiles' last zoom (admin.pmtiles, so that its tile loads), then, once read
 * (`close`), as close as its whole allows over its communes. */
export function frame(
  map: MlMap,
  bounds: [number, number, number, number],
  dep: boolean,
  padding: PaddingOptions | number,
  animate: boolean,
  close = false,
): void {
  map.fitBounds(bounds, {
    padding,
    maxZoom: dep && !close ? DEPS_TILES_MAX + 0.9 : CITY_FADE[0] - 0.5,
    minZoom: dep ? 0 : COMMUNES_MIN,
    animate,
  });
}

/** The area's tile properties as the map holds them (null until its tiles are in). */
export function tileOf(map: MlMap, code: string, units: string[], dep: boolean, name: string) {
  const want = new Set(units);
  const pieces = map
    .querySourceFeatures("admin", { sourceLayer: dep ? "departements" : "communes" })
    .map((f) => f.properties as AreaTile)
    .filter((p) => want.has(String(p.c)));
  return foldTiles(pieces, code, name);
}

/** The tile once the map has it: now, or at one of the next settled views (given up after
 * eight). */
export function whenTile(
  map: MlMap,
  read: () => AreaTile | null,
  done: (p: AreaTile) => void,
): () => void {
  const now = read();
  if (now) {
    done(now);
    return () => {};
  }
  let tries = 0;
  const idle = () => {
    const p = read();
    if (p) done(p);
    if (p || ++tries >= 8) map.off("idle", idle);
  };
  map.on("idle", idle);
  return () => map.off("idle", idle);
}

// --- the last changes' marks (C-Histo) -------------------------------------------------------

const SOURCE = "go-area-changes";
const LAYER = "go-area-changes";

const token = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";

export type Mark = { camera: string; at: [number, number]; added: boolean };

/** Draw the marks (an empty list removes them). */
export function showMarks(map: MlMap, marks: Mark[]): void {
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: marks.map((m) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: m.at },
      properties: { id: m.camera, added: m.added ? 1 : 0 },
    })),
  };
  if (!marks.length) {
    clearMarks(map);
    return;
  }
  const src = map.getSource(SOURCE) as GeoJSONSource | undefined;
  if (src) src.setData(data);
  else map.addSource(SOURCE, { type: "geojson", data });
  if (!map.getLayer(LAYER)) {
    map.addLayer({
      id: LAYER,
      type: "circle",
      source: SOURCE,
      paint: {
        "circle-radius": 5,
        "circle-stroke-width": 2,
        "circle-stroke-color": token("--text"),
        "circle-color": ["case", ["==", ["get", "added"], 1], token("--text"), token("--bg")],
      },
    });
    onTheme(
      () => {
        if (!map.getLayer(LAYER)) return;
        map.setPaintProperty(LAYER, "circle-stroke-color", token("--text"));
        map.setPaintProperty(LAYER, "circle-color", [
          "case",
          ["==", ["get", "added"], 1],
          token("--text"),
          token("--bg"),
        ]);
      },
      () => !!map.getLayer(LAYER),
    );
  }
}

export function clearMarks(map: MlMap): void {
  if (map.getLayer(LAYER)) map.removeLayer(LAYER);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
