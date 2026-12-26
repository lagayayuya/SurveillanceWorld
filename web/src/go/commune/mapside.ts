// What the commune's and the département's panels do to the map (its framing: framing.ts): the area
// outlined, its tile's properties read (folded over a city's arrondissements), and the last changes' cameras marked while the history tab is open (C-Histo:
// a filled dot for an added camera, a ring for a changed one). The map's layers are layers.ts's;
// the marks are a source and a layer of their own, removed with the panel.
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import {
  AREA_FADE,
  AREA_SELECTED_LAYERS,
  AROUND_LAYERS,
  DEPS_TILES_MAX,
  DETAIL_MIN,
  NEAR_LAYERS,
  NEAR_SCALE,
  VEIL_LAYER,
} from "../../layers.ts";
import { tileOf as tileAt } from "../../prefetch.ts";
import { onTheme } from "../../theme.ts";
import { type AreaIndex, type AreaTile, boundsOf, foldTiles } from "./model.ts";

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
let read: AreaIndex | null = null;
/** An area's bounds, once the index is read (a panel was open). */
export const areaFrame = (code: string) => (read ? boundsOf(read, code) : null);
/** The areas' names and bounds (tiles/areas.json), read once per page; empty when the read
 * failed, and asked again by the next panel (kept, no area was framed nor outlined any more). */
export const areaIndex = (): Promise<AreaIndex> => {
  index ??= fetch(`${window.location.origin}/tiles/areas.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json() as Promise<AreaIndex>;
    })
    .then((idx) => {
      read = idx;
      return idx;
    })
    .catch(() => {
      index = null;
      return {};
    });
  return index;
};

let depOpen: string | null = null;
/** The open département's code: its communes are the areas drawn, at every zoom (layers.ts nearLayers). */
export const openDep = (): string | null => depOpen;
export const communesOnly = (): boolean => depOpen !== null;

/** The open area outlined, a département's communes drawn at every zoom and its neighbours without
 * their colours (a commune's keep them: the boards), until the function given back is called. The map
 * draws its layers with its first frame, which a page opened in a hidden tab waits for: a panel
 * sooner than them has its outline as they come (it was lost for good, 2026-12-22). A département
 * changes no layer of « admin », whose tiles MapLibre would read again. */
export function outline(
  map: MlMap,
  units: string[],
  dep: boolean,
  bounds: [number, number, number, number] | null,
): () => void {
  const own = AREA_SELECTED_LAYERS.filter((id) => id.startsWith("deps") === dep);
  const ready = () => own.every((id) => map.getLayer(id));
  const draw = (codes: string[]) => {
    for (const id of own) {
      map.setFilter(id, ["in", ["get", "c"], ["literal", codes]]);
      map.setLayoutProperty(id, "visibility", codes.length ? "visible" : "none");
    }
  };
  // « admin-near »'s z8 tiles, the département's own alone, whatever the zoom: MapLibre asks for the
  // level its zoom and the source's tile size say, and cuts a tile into smaller ones at each zoom past
  // its archive's. The flight there had it read a hundred tiles and more before the ones it was going
  // to, 5 s of an empty département (2026-12-22). Read by the source at each frame.
  const near = () => {
    const source = map.getSource("admin-near") as
      | {
          tileSize?: number;
          hasTile?: (id: { canonical: { z: number; x: number; y: number } }) => boolean;
        }
      | undefined;
    if (!source) return;
    source.tileSize = 512 * 2 ** (Math.floor(map.getZoom()) - DEPS_TILES_MAX);
    if (!bounds) return;
    const [w, s, e, n] = bounds;
    source.hasTile = ({ canonical: { z, x, y } }) => {
      const [x0, y0] = tileAt(w, n, z);
      const [x1, y1] = tileAt(e, s, z);
      return x >= x0 && x <= x1 && y >= y0 && y <= y1;
    };
  };
  // Their hatching is drawn by the size its tile came in: one for all (layers.ts NEAR_SCALE).
  const sized = (e: { sourceId?: string; tile?: { tileSize: number } }) => {
    if (e.sourceId === "admin-near" && e.tile) e.tile.tileSize = 512 / NEAR_SCALE;
  };
  // Past the communes' own zoom they stay until those are in, once: a view moved later has its own.
  let held = true;
  const show = (on: boolean) => {
    for (const id of ["near-none", "near"]) map.setPaintProperty(id, "fill-opacity", on ? 1 : 0);
    map.setPaintProperty("near-line", "line-opacity", on ? 1 : 0);
  };
  const hold = () => {
    const next = map.getZoom() < AREA_FADE[1] || (held && !map.isSourceLoaded("admin"));
    if (next === held) return;
    held = next;
    show(held);
  };
  const around = (code: string | null) => {
    depOpen = code;
    if (code) {
      near();
      map.setFilter(VEIL_LAYER, ["!=", ["get", "c"], code]);
    }
    for (const id of [...NEAR_LAYERS, ...AROUND_LAYERS])
      map.setLayoutProperty(id, "visibility", code ? "visible" : "none");
  };
  const late = () => {
    if (!ready()) return;
    map.off("styledata", late);
    draw(units);
    if (!dep) return;
    around(units[0]);
    map.on("render", hold);
  };
  if (dep) {
    map.on("sourcedata", near);
    map.on("zoom", near);
    map.on("sourcedataloading", sized);
  }
  if (ready()) late();
  else map.on("styledata", late);
  return () => {
    map.off("styledata", late);
    map.off("sourcedata", near);
    map.off("zoom", near);
    map.off("sourcedataloading", sized);
    map.off("render", hold);
    if (!ready()) return;
    draw([]);
    if (!dep) return;
    around(null);
    show(true);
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

/** The name the map's own tiles give an area, its index not read. */
export function drawnName(map: MlMap, code: string, dep: boolean): string | null {
  const [found] = map.querySourceFeatures(dep ? "admin-deps" : "admin", {
    sourceLayer: dep ? "departements" : "communes",
    filter: ["==", ["get", "c"], code],
  });
  const name = found?.properties.nm;
  return name ? String(name) : null;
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

/** Once the map is at rest, `then`, unless the function given back is called first. */
export function whenStill(map: MlMap, then: () => void): () => void {
  map.once("idle", then);
  return () => map.off("idle", then);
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
