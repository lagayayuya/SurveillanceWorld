// A zoom out uncovers what stands around the view: six to nine tiles of communes to fetch on a wide
// screen, at the moment the map has most to do. The view shrank to a rectangle on an empty ground,
// for up to 1.2 s (2026-12-22). Under them, then, the z8 tiles of the same archive, one or two for a
// whole region (layers.ts « admin-far »), asked for once the map rests at the streets' first zooms,
// or as a zoom out starts; never on the way in, where the streets come first.
import type { Map as MlMap } from "maplibre-gl";
import { CITY_FADE, DEPS_TILES_MAX, FAR_LAYER, FAR_MAX } from "./layers.ts";

type Tile = { canonical: unknown };
type Source = {
  tileSize?: number;
  tileBounds?: { contains(id: unknown): boolean };
  hasTile?: (id: Tile) => boolean;
};

export function keepAround(map: MlMap): void {
  let wanted = false;
  let zoom = map.getZoom();
  // Read by the source at each frame. The tile size keeps MapLibre at z8, where it would cut the
  // tile again at each zoom.
  const tell = () => {
    const source = map.getSource("admin-far") as Source | undefined;
    if (!source) return;
    source.tileSize = 512 * 2 ** Math.max(0, Math.floor(zoom) - DEPS_TILES_MAX);
    source.hasTile = ({ canonical }) =>
      wanted && (!source.tileBounds || source.tileBounds.contains(canonical));
  };
  map.on("zoom", () => {
    const was = zoom;
    zoom = map.getZoom();
    if (zoom !== was) wanted = zoom < was;
    tell();
  });
  map.on("idle", () => {
    const next = zoom >= CITY_FADE[1] && zoom < FAR_MAX;
    if (next === wanted) return;
    wanted = next;
    tell();
    // A repaint alone does not have the map look at its sources again; a layer's paint set does.
    if (map.getLayer(FAR_LAYER))
      map.setPaintProperty(FAR_LAYER, "fill-opacity-transition", { duration: 0, delay: 0 });
  });
  map.on("style.load", tell);
  tell();
}
