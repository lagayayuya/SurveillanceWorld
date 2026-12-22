// What the commune's and the département's panels do to the map (its framing: framing.ts): the area
// outlined, its tile's properties read (folded over a city's
// arrondissements), and the last changes' cameras marked while the history tab is open (C-Histo:
// a filled dot for an added camera, a ring for a changed one). The map's layers are layers.ts's;
// the marks are a source and a layer of their own, removed with the panel.
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import {
  AREA_SELECTED_LAYERS,
  DETAIL_MIN,
  NEAR_LAYERS,
  NEAR_SCALE,
  VEIL_LAYERS,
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
/** The areas' names and bounds (tiles/areas.json), read once per page; empty when the read
 * failed, and asked again by the next panel (kept, no area was framed nor outlined any more). */
export const areaIndex = (): Promise<AreaIndex> => {
  index ??= fetch(`${window.location.origin}/tiles/areas.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json() as Promise<AreaIndex>;
    })
    .catch(() => {
      index = null;
      return {};
    });
  return index;
};

/** The open area outlined, a département's communes drawn at every zoom and its neighbours veiled (a
 * commune's stay whole: the boards), until the function given back is called. The map draws its layers with
 * its first frame, which a page opened in a hidden tab waits for: a panel sooner than them has its
 * outline as they come (it was lost for good, 2026-12-22). */
export function outline(map: MlMap, units: string[], dep: boolean): () => void {
  const ready = () => AREA_SELECTED_LAYERS.every((id) => map.getLayer(id));
  const draw = (codes: string[]) => {
    for (const id of AREA_SELECTED_LAYERS) {
      const own = codes.length > 0 && id.startsWith("deps") === dep;
      map.setFilter(id, ["in", ["get", "c"], ["literal", codes]]);
      map.setLayoutProperty(id, "visibility", own ? "visible" : "none");
    }
  };
  // « admin-near »'s tiles asked for sooner than their size says (layers.ts NEAR_SCALE): the source
  // reads its size at each frame, and has it again from its archive once.
  const near = () => {
    const source = map.getSource("admin-near") as { tileSize?: number } | undefined;
    if (source) source.tileSize = 512 / NEAR_SCALE;
  };
  const around = (code: string | null) => {
    for (const id of [...NEAR_LAYERS, ...VEIL_LAYERS])
      map.setLayoutProperty(id, "visibility", code ? "visible" : "none");
    if (!code) return;
    near();
    map.setFilter(VEIL_LAYERS[0], ["!=", ["get", "c"], code]);
    map.setFilter(VEIL_LAYERS[1], ["!=", ["get", "d"], code]);
  };
  const late = () => {
    if (!ready()) return;
    map.off("styledata", late);
    draw(units);
    if (dep) around(units[0]);
  };
  if (dep) map.on("sourcedata", near);
  if (ready()) late();
  else map.on("styledata", late);
  return () => {
    map.off("styledata", late);
    map.off("sourcedata", near);
    if (!ready()) return;
    draw([]);
    around(null);
  };
}

/** The area's tile properties as the map holds them (null until its tiles are in). */
export function tileOf(map: MlMap, code: string, units: string[], dep: boolean, name: string) {
  const want = new Set(units);
  const pieces = map
    .querySourceFeatures(dep ? "admin-deps" : "admin", {
      sourceLayer: dep ? "departements" : "communes",
    })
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
