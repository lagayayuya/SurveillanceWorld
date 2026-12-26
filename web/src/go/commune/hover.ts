// The commune or the département under the mouse, below the streets' level: outlined on the map
// (layers.ts hoverLayers) and named in the legend with its class, before a click opens it. Nothing
// on a screen without a mouse: the first tap opens. What is named, what is outlined and what a click
// or a tap opens are read by one function (`areaAt`).
import type { MapGeoJSONFeature, Map as MlMap } from "maplibre-gl";
import { communesDrawn } from "../../handover.ts";
import { AREA_OVER, VEIL_LAYER } from "../../layers.ts";
import { openDep } from "./mapside.ts";
import { type AreaTile, depOf } from "./model.ts";

/** The colours that answer, whichever the map draws at its zoom. */
const COLOURS = ["communes", "communes-none", "near", "near-none", "deps", "deps-none"];

/** An area and the tiles that draw it (its outline's state is set there). */
export type Aimed = { code: string; tile: AreaTile; source: string; sourceLayer?: string };

const aimed = (f: MapGeoJSONFeature): Aimed => ({
  code: String(f.properties.c),
  tile: f.properties as AreaTile,
  source: f.source,
  sourceLayer: f.sourceLayer,
});

/** The area at `point`, null where there is none or once the streets have taken over. No
 * département open: the colour drawn there. One open: inside it, its communes; outside, a whole
 * département, never one of its communes. Those are in the tiles too, hidden under the page's ground
 * (`around`), and answered in its place (2026-12-26). */
export function areaAt(map: MlMap, point: { x: number; y: number }): Aimed | null {
  if (!communesDrawn()) return null;
  const open = openDep();
  const at = (layers: string[]) =>
    map.queryRenderedFeatures([point.x, point.y], {
      layers: layers.filter((l) => map.getLayer(l)),
    });
  if (open === null) {
    const [f] = at(COLOURS);
    return f ? aimed(f) : null;
  }
  const [f] = at([VEIL_LAYER, ...COLOURS]);
  if (!f) return null;
  const found = aimed(f);
  if (f.layer.id === VEIL_LAYER) return found;
  // Its own colour, its communes' tiles not there yet: nothing to aim at.
  if (found.code === open) return null;
  const dep = depOf(found.code);
  if (dep === open) return found;
  // A neighbour's commune a hair outside the veil, whose limits are simpler: its département.
  const [whole] = map.querySourceFeatures("admin-deps", {
    sourceLayer: "departements",
    filter: ["==", ["get", "c"], dep],
  });
  return whole
    ? {
        code: dep,
        tile: whole.properties as AreaTile,
        source: "admin-deps",
        sourceLayer: "departements",
      }
    : null;
}

let at: Aimed | null = null;
const listeners = new Set<() => void>();

/** The area under the mouse, its tile's properties; null when none. */
export const hovered = (): AreaTile | null => at?.tile ?? null;

/** Told at each change of area, until the function given back is called. */
export function onHover(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function watchHover(map: MlMap): void {
  if (!window.matchMedia("(hover: hover)").matches) return;
  const state = ({ source, sourceLayer, code: id }: Aimed) => ({ source, sourceLayer, id });
  const set = (next: Aimed | null) => {
    // The same area from other tiles (the communes' own, come since) is outlined on those.
    if (next?.code === at?.code && next?.source === at?.source) return;
    if (at) map.removeFeatureState(state(at), AREA_OVER);
    at = next;
    if (at) map.setFeatureState(state(at), { [AREA_OVER]: true });
    for (const l of listeners) l();
  };
  map.on("mousemove", (e) => set(map.isMoving() ? null : areaAt(map, e.point)));
  map.on("mouseout", () => set(null));
  map.on("movestart", () => set(null));
}
