// The commune or the département under the mouse, below the streets' level: outlined on the map
// (layers.ts hoverLayers) and named in the legend with its class, before a click opens it. Nothing
// on a screen without a mouse: the first tap opens.
import type { MapGeoJSONFeature, Map as MlMap } from "maplibre-gl";
import { communesDrawn } from "../../handover.ts";
import { AREA_OVER } from "../../layers.ts";
import type { AreaTile } from "./model.ts";

let at: AreaTile | null = null;
const listeners = new Set<() => void>();

/** The area under the mouse, its tile's properties; null when none. */
export const hovered = (): AreaTile | null => at;

/** Told at each change of area, until the function given back is called. */
export function onHover(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function watchHover(map: MlMap, layers: string[]): void {
  if (!window.matchMedia("(hover: hover)").matches) return;
  let marked: { source: string; sourceLayer?: string; id: string } | null = null;
  const set = (f: MapGeoJSONFeature | undefined) => {
    const next = f ? (f.properties as AreaTile) : null;
    if ((next?.c ?? null) === (at?.c ?? null)) return;
    at = next;
    if (marked) map.removeFeatureState(marked, AREA_OVER);
    marked = f
      ? { source: f.source, sourceLayer: f.sourceLayer, id: String(f.properties.c) }
      : null;
    if (marked) map.setFeatureState(marked, { [AREA_OVER]: true });
    for (const l of listeners) l();
  };
  map.on("mousemove", (e) => {
    if (map.isMoving() || !communesDrawn()) return set(undefined);
    const drawn = layers.filter((id) => map.getLayer(id));
    set(map.queryRenderedFeatures(e.point, { layers: drawn })[0]);
  });
  map.on("mouseout", () => set(undefined));
  map.on("movestart", () => set(undefined));
}
