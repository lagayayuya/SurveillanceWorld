// The cameras a filter keeps, below the street level: a dot each (filters.ts), where the tiles
// hold no camera. Every camera of the build is placed (cameratable.ts), so that what is drawn is
// what is counted, at every zoom up to the pictograms', which take over at DETAIL_MIN. Less those
// deleted since, and with those added or moved since where they are now (the living layer, which
// knows them from z11.5 on, wherever the map has been).
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from "maplibre-gl";
import type { CameraProps, Cameras } from "../../cameratable.ts";
import { DETAIL_MIN, firstPlace } from "../../layers.ts";
import { palette } from "../../theme.ts";
import type { SinceBuild } from "../live.ts";
import { dotRadius, HANDFUL } from "./model.ts";

export const KEPT = "kept-cameras";

/** The numbers of the build's cameras that are no longer where it has them. */
export const leftOf = (cams: Cameras, since: SinceBuild): Set<number> =>
  new Set(since.left.flatMap((c) => cams.numberOf(c.id, c.at) ?? []));

/** Where the cameras `keeps` keeps stand now. */
export function keptAt(
  cams: Cameras,
  keeps: (p: CameraProps) => boolean,
  since: SinceBuild,
): [number, number][] {
  const left = leftOf(cams, since);
  const at: [number, number][] = [];
  for (let n = 0; n < cams.size; n++) {
    const p = left.has(n) ? null : cams.props(n);
    if (p && keeps(p)) at.push([cams.lng[n], cams.lat[n]]);
  }
  for (const c of since.here) if (keeps(c.props)) at.push(c.at);
  return at;
}

/** Above the areas and the streets, and under the places' names unless they are a handful (a name
 * would hide one); always under the camera in focus. */
function above(map: MlMap, count: number): string | undefined {
  const order = map.getLayersOrder();
  if (count <= HANDFUL && order.includes("focus-marker-edge")) return "focus-marker-edge";
  return firstPlace(order.map((id) => ({ id, type: map.getLayer(id)?.type })));
}

function layer(): LayerSpecification {
  return {
    id: KEPT,
    type: "circle",
    source: KEPT,
    maxzoom: DETAIL_MIN,
    paint: {
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 7, 0, 9, 1, 15, 1.5],
    },
  };
}

/** The dots drawn at `at`; null: none. `from`: drawn from this zoom (the colours of the areas
 * already say the filter below it). */
export function drawKept(map: MlMap, at: [number, number][] | null, from = 0): void {
  const has = map.getSource(KEPT) as GeoJSONSource | undefined;
  if (!has && !at?.length) return;
  const data: GeoJSON.Feature = {
    type: "Feature",
    properties: {},
    geometry: { type: "MultiPoint", coordinates: at ?? [] },
  };
  if (has) has.setData(data);
  else {
    map.addSource(KEPT, { type: "geojson", data, maxzoom: DETAIL_MIN - 1, buffer: 32 });
    map.addLayer(layer());
  }
  map.moveLayer(KEPT, above(map, at?.length ?? 0));
  map.setLayerZoomRange(KEPT, from, DETAIL_MIN);
  map.setPaintProperty(KEPT, "circle-radius", dotRadius(at?.length ?? 0));
  paintKept(map);
}

/** The dots in the colours of the mode shown. */
export function paintKept(map: MlMap): void {
  if (!map.getLayer(KEPT)) return;
  const p = palette();
  map.setPaintProperty(KEPT, "circle-color", p.kept);
  map.setPaintProperty(KEPT, "circle-stroke-color", p.halo);
}
