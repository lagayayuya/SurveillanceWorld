// What the commune's and the département's panels do to the map (its framing: framing.ts): the area
// outlined, its tile's properties read (folded over a city's arrondissements), and the last changes' cameras marked while the history tab is open (C-Histo:
// a filled dot for an added camera, a ring for a changed one). The map's layers are layers.ts's;
// the marks are a source and a layer of their own, removed with the panel.
import type { FilterSpecification, GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { nearOnly } from "../../areafilter.ts";
import { holdColours } from "../../handover.ts";
import {
  AREA_FADE,
  AREA_SELECTED_LAYERS,
  AROUND_LAYERS,
  CITY_FADE,
  CITY_UNITS,
  DEPS_TILES_MAX,
  DETAIL_MIN,
  NEAR_LAYERS,
  NEAR_SCALE,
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

type Extent = [number, number, number, number];
type Open = { units: string[]; dep: boolean; bounds: Extent | null };
/** What is open on the map. */
let open: Open | null = null;
/** The open département's code: its communes are the areas drawn, at every zoom (layers.ts nearLayers). */
export const openDep = (): string | null => (open?.dep ? (open.units[0] ?? null) : null);
export const communesOnly = (): boolean => openDep() !== null;
/** Is it the open commune's own code? A city open whole is its arrondissements, each of them named and
 * opened by a click as a commune beside is (2026-12-27: none answered). */
export const isOpen = (code: string): boolean =>
  !!open && !open.dep && open.units.length === 1 && open.units[0] === code;
/** The open commune's codes, a city's arrondissements'; none: no commune open. */
export const openUnits = (): readonly string[] => (open && !open.dep ? open.units : NONE);
const NONE: readonly string[] = [];
const told = new Set<() => void>();
/** Told each time what is open changes on the map. */
export const onOpen = (l: () => void): void => void told.add(l);

type Tiled = {
  tileSize?: number;
  hasTile?: (id: { canonical: { z: number; x: number; y: number } }) => boolean;
};
/** `source` reads its tiles of level `z` for the map's present zoom, those over `bounds` alone:
 * MapLibre asks for the level its zoom and the source's tile size say. Read at each frame. */
function readAt(map: MlMap, source: Tiled, z: number, bounds: Extent | null): void {
  source.tileSize = 512 * 2 ** (Math.floor(map.getZoom()) - z);
  if (!bounds) return;
  const [w, s, e, n] = bounds;
  source.hasTile = ({ canonical }) => {
    const [x0, y0] = tileAt(w, n, canonical.z);
    const [x1, y1] = tileAt(e, s, canonical.z);
    return canonical.x >= x0 && canonical.x <= x1 && canonical.y >= y0 && canonical.y <= y1;
  };
}

/** The tiles an open territory needs below their own zoom. A département's communes, from
 * « admin-near »'s z8: the flight there had it read a hundred tiles and more before the ones it was
 * going to, 5 s of an empty département (2026-12-22). A commune's filmed streets, from the streets'
 * first zoom: a phone sees a large commune whole two zooms before it. */
function ownTiles(map: MlMap): void {
  const near = map.getSource("admin-near") as Tiled | undefined;
  if (near && open?.dep) readAt(map, near, DEPS_TILES_MAX, open.bounds);
  const streets = map.getSource("streets") as Tiled | undefined;
  if (!streets) return;
  if (open && !open.dep && open.bounds && map.getZoom() < CITY_FADE[0])
    readAt(map, streets, CITY_FADE[0], open.bounds);
  else {
    streets.tileSize = 512;
    // The source's own is under it (its bounds): not written over by none.
    delete streets.hasTile;
  }
}

/** The size a tile comes in is the size its patterns and its lines are drawn for: one for all the
 * hatching (layers.ts NEAR_SCALE), the usual one for the streets, times what MapLibre enlarges it
 * past the source's last zoom: without that, a street was twice too wide at each zoom past 17, once
 * a commune had been opened (2026-12-28). */
type Sized = { tileSize: number; tileID: { overscaleFactor(): number } };
function sized(e: { sourceId?: string; tile?: Sized }): void {
  if (!e.tile) return;
  if (e.sourceId === "admin-near") e.tile.tileSize = 512 / NEAR_SCALE;
  if (e.sourceId === "streets") e.tile.tileSize = 512 * e.tile.tileID.overscaleFactor();
}

/** Past the communes' own zoom « near » stays until those are in, once: a view moved later has its
 * own. */
let held = true;
function hold(map: MlMap): void {
  if (!openDep()) return;
  const next = map.getZoom() < AREA_FADE[1] || (held && !map.isSourceLoaded("admin"));
  if (next !== held) showNear(map, next);
}
function showNear(map: MlMap, on: boolean): void {
  held = on;
  for (const id of ["near-none", "near"]) map.setPaintProperty(id, "fill-opacity", on ? 1 : 0);
  map.setPaintProperty("near-line", "line-opacity", on ? 1 : 0);
}

const ready = (map: MlMap) => AREA_SELECTED_LAYERS.every((id) => map.getLayer(id));

/** What is open, drawn: its outline, a département's communes at every zoom and what answers around
 * it, a commune's streets in place of its colour. Only what changes is set: MapLibre reads the tiles
 * of a layer's source again for a filter or a visibility. */
function show(map: MlMap): void {
  if (!ready(map)) return;
  const dep = openDep();
  ownTiles(map);
  // A city's arrondissements in thin lines, its outer edge names.ts's; else the area's outline.
  const kind = !open
    ? null
    : open.dep
      ? "deps-selected"
      : open.units.length > 1
        ? CITY_UNITS
        : "communes-selected";
  for (const id of [CITY_UNITS, ...AREA_SELECTED_LAYERS]) {
    const codes = open && kind && id.startsWith(kind) ? open.units : [];
    const filter = ["in", ["get", "c"], ["literal", codes]] as FilterSpecification;
    // (Nothing of its kind open: hidden is enough.)
    if (codes.length && JSON.stringify(map.getFilter(id)) !== JSON.stringify(filter))
      map.setFilter(id, filter);
    seen(map, id, codes.length > 0);
  }
  if (dep) {
    nearOnly(map, dep);
    showNear(map, true);
  }
  for (const id of [...NEAR_LAYERS, ...AROUND_LAYERS]) seen(map, id, dep !== null);
  holdColours(map, open && (open.dep ? [] : open.units));
  for (const l of told) l();
}

function seen(map: MlMap, id: string, on: boolean): void {
  const to = on ? "visible" : "none";
  if (map.getLayoutProperty(id, "visibility") !== to) map.setLayoutProperty(id, "visibility", to);
}

const watched = new WeakSet<MlMap>();
function watch(map: MlMap): void {
  if (watched.has(map)) return;
  watched.add(map);
  map.on("sourcedata", () => ownTiles(map));
  map.on("zoom", () => ownTiles(map));
  map.on("sourcedataloading", sized);
  map.on("render", () => hold(map));
}

/** How long a territory that closes waits for the next one, in ms: its panel's code is there, its
 * frame read. */
const NEXT_MS = 60;
/** And how long the legend waits for it, saying nothing: its panel may come later than that. */
const SILENT_MS = 2000;
let waiting = 0;
/** One has closed and the address has another already, on its way. */
export const betweenTwo = (): boolean => waiting > 0;
function wait(on: boolean): void {
  clearTimeout(waiting);
  waiting = 0;
  if (!on) return;
  waiting = Number(
    setTimeout(() => {
      waiting = 0;
      for (const l of told) l();
    }, SILENT_MS),
  );
}

/** The territory open on the map, outlined, until the function given back is called or another one
 * opens: from one to the next everything changes at once, the first one's colour with the second
 * one's. The map draws its layers with its first frame, which a page opened in a hidden tab waits
 * for: a panel sooner than them has its outline as they come (it was lost for good, 2026-12-22). */
export function outline(
  map: MlMap,
  units: string[],
  dep: boolean,
  bounds: Extent | null,
): () => void {
  const mine: Open = { units, dep, bounds };
  open = mine;
  wait(false);
  watch(map);
  const late = () => {
    if (!ready(map)) return;
    map.off("styledata", late);
    show(map);
  };
  if (ready(map)) show(map);
  else map.on("styledata", late);
  return () => {
    map.off("styledata", late);
    // The next one, opened from this one, is a few ms behind: the colours began to leave, and the
    // legend said the streets.
    if (open !== mine) return;
    open = null;
    wait(/[?&](insee|dep)=/.test(globalThis.location?.search ?? ""));
    setTimeout(() => {
      if (!open) show(map);
    }, NEXT_MS);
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

/** The tile once the map has it: now, as soon as the areas' tiles of the view are in, or at one of
 * the next settled views (given up after eight). Waited for at rest alone it came after the streets
 * of the open commune, and moved the panel under the finger. */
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
  const off = () => {
    map.off("idle", idle);
    map.off("sourcedata", loaded);
  };
  const look = () => {
    const p = read();
    if (p) {
      off();
      done(p);
    }
    return p !== null;
  };
  const idle = () => {
    if (!look() && ++tries >= 8) off();
  };
  const loaded = (e: { sourceId?: string; tile?: unknown }) => {
    const id = e.sourceId;
    if (e.tile && (id === "admin" || id === "admin-deps") && map.isSourceLoaded(id)) look();
  };
  map.on("idle", idle);
  map.on("sourcedata", loaded);
  return off;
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
