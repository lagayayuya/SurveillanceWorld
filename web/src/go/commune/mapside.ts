// What the commune's and the département's panels do to the map: the area outlined, framed in
// the part the panels leave free, its tile's properties read (folded over a city's
// arrondissements), and the last changes' cameras marked while the history tab is open (C-Histo:
// a filled dot for an added camera, a ring for a changed one). The map's layers are layers.ts's;
// the marks are a source and a layer of their own, removed with the panel.
import type { GeoJSONSource, Map as MlMap, PaddingOptions } from "maplibre-gl";
import { AREA_SELECTED_LAYERS, DETAIL_MIN } from "../../layers.ts";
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

/** The open area outlined, until the function given back is called. The map draws its layers with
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
  const late = () => {
    if (!ready()) return;
    map.off("styledata", late);
    draw(units);
  };
  if (ready()) draw(units);
  else map.on("styledata", late);
  return () => {
    map.off("styledata", late);
    if (ready()) draw([]);
  };
}

/** The smallest communes stop short of the cameras' level. */
const FRAME_MAX = DETAIL_MIN - 0.5;
/** A little air around, in zoom levels (7 % of the area's size), for its outline's width. */
const FRAME_AIR = 0.1;

/** The area whole in the free part of the map, in its middle, as close as its size allows. */
export function frame(
  map: MlMap,
  bounds: [number, number, number, number],
  padding: Required<PaddingOptions>,
): void {
  const fits = map.cameraForBounds(bounds, { padding })?.zoom ?? 0;
  const zoom = Math.min(fits - FRAME_AIR, FRAME_MAX);
  // The middle set by an offset at that very zoom: cameraForBounds' own centre holds the
  // padding's offset at the zoom before a limit, and a capped area stood off by the panel's
  // width (2026-12-22; main.ts knows the same trap).
  const [w, s, e, n] = bounds;
  const to = {
    center: [(w + e) / 2, (s + n) / 2] as [number, number],
    zoom,
    offset: [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2] as [
      number,
      number,
    ],
  };
  // Under reduced motion MapLibre's flyTo jumps, and drops the offset; easeTo keeps it.
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) map.easeTo(to);
  else map.flyTo(to);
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
