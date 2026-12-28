// The commune or the département under the mouse, below the cameras' level: outlined on the map
// (layers.ts hoverLayers) and named in the legend, before a click opens it, whether the map draws the
// areas' colours there or the streets. On a phone a first tap does the same (ground.ts). What is named, what is
// outlined and what a click or a tap opens are read by one function (`areaAt`).
import type { MapGeoJSONFeature, Map as MlMap } from "maplibre-gl";
import { AREA_OVER, AROUND_LAYER, DETAIL_MIN, LOST_GROUND } from "../../layers.ts";
import { STREETLESS_HIT } from "../streetless.ts";
import { isOpen, openDep } from "./mapside.ts";
import { type AreaTile, depOf } from "./model.ts";

/** What answers for a commune: a layer that no filter nor open territory changes, then, below the
 * communes' own zoom, an open département's. */
const COMMUNES = ["communes-count", "near", "near-none"];
const DEPS = ["france-land", LOST_GROUND];

/** An area and the tiles that draw it (its outline's state is set there). */
export type Aimed = { code: string; tile: AreaTile; source: string; sourceLayer?: string };

const aimed = (f: MapGeoJSONFeature): Aimed => ({
  code: String(f.properties.c),
  tile: f.properties as AreaTile,
  source: f.source,
  sourceLayer: f.sourceLayer,
});

/** The area at `point`, null where there is none and from the cameras' level on. No département
 * open: the commune there, or the département where those are drawn. One open: inside it, its
 * communes; outside, a whole département, never one of its communes. */
export function areaAt(map: MlMap, point: { x: number; y: number }): Aimed | null {
  if (map.getZoom() >= DETAIL_MIN) return null;
  const at = (layers: string[]) => {
    const [f] = map.queryRenderedFeatures([point.x, point.y], {
      layers: layers.filter((l) => map.getLayer(l)),
    });
    return f ? aimed(f) : null;
  };
  const dep = openDep();
  const commune = at(COMMUNES);
  if (dep === null) return commune ?? at(DEPS);
  if (commune && depOf(commune.code) === dep) return commune;
  const whole = at([AROUND_LAYER]);
  if (whole && whole.code !== dep) return whole;
  // A neighbour's commune a hair inside the département's own limits, which are simpler: its
  // département. No commune: its tiles are not there yet, nothing to aim at.
  if (!commune) return null;
  const code = depOf(commune.code);
  const [found] = map.querySourceFeatures("admin-deps", {
    sourceLayer: "departements",
    filter: ["==", ["get", "c"], code],
  });
  return found
    ? {
        code,
        tile: found.properties as AreaTile,
        source: "admin-deps",
        sourceLayer: "departements",
      }
    : null;
}

let at: Aimed | null = null;
const listeners = new Set<() => void>();

/** The area under the mouse, its tile's properties; null when none. */
export const hovered = (): AreaTile | null => at?.tile ?? null;
let camera = false;
/** The mouse is on a camera without a street (go/streetless.ts), which its click opens: no area is
 * then aimed at. */
export const onCamera = (): boolean => camera;

/** Told at each change of area, until the function given back is called. */
export function onHover(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

const state = ({ source, sourceLayer, code: id }: Aimed) => ({ source, sourceLayer, id });
/** The area aimed at, outlined and told; null: none. A phone's first tap shows it so (ground.ts). */
export function aim(map: MlMap, next: Aimed | null, over = false): void {
  // The same area from other tiles (the communes' own, come since) is outlined on those.
  if (next?.code === at?.code && next?.source === at?.source && over === camera) return;
  camera = over;
  if (at) map.removeFeatureState(state(at), AREA_OVER);
  at = next;
  if (at) map.setFeatureState(state(at), { [AREA_OVER]: true });
  for (const l of listeners) l();
}

export function watchHover(map: MlMap): void {
  if (!window.matchMedia("(hover: hover)").matches) return;
  let still: { x: number; y: number } | null = null;
  const look = () => {
    if (still && map.getLayer(STREETLESS_HIT)) {
      const { x, y } = still;
      if (map.queryRenderedFeatures([x, y], { layers: [STREETLESS_HIT] }).length)
        return aim(map, null, true);
    }
    const next = still && areaAt(map, still);
    // The open commune itself: outlined and named already.
    aim(map, next && isOpen(next.code) ? null : next);
  };
  const leave = () => {
    still = null;
    look();
  };
  map.on("mousemove", (e) => {
    still = map.isMoving() ? null : e.point;
    look();
  });
  // The mouse was there before the areas were drawn, and has not moved since, nor the map.
  map.on("idle", () => {
    if (still) look();
  });
  map.on("mouseout", leave);
  map.on("movestart", leave);
}
