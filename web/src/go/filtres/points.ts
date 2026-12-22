// The cameras a filter keeps, below the street level: a dot each (filters.ts), where the tiles
// hold no camera. Every camera of the build is placed (cameratable.ts), so that what is drawn is
// what is counted, at every zoom up to the pictograms', which take over at DETAIL_MIN.
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from "maplibre-gl";
import { DETAIL_MIN } from "../../layers.ts";
import { palette } from "../../theme.ts";

export const KEPT = "kept-cameras";

/** Under the places' names, above the areas and the streets. */
function firstLabel(map: MlMap): string | undefined {
  const order = map.getLayersOrder();
  return order
    .slice(order.indexOf("portions") + 1)
    .find((id) => map.getLayer(id)?.type === "symbol");
}

function layer(): LayerSpecification {
  return {
    id: KEPT,
    type: "circle",
    source: KEPT,
    maxzoom: DETAIL_MIN,
    paint: {
      // Small enough, from the streets' zoom, to leave the streets each one films in sight.
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 1.4, 8, 2.2, 11, 2.8, 13, 3, 15, 5],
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
    map.addLayer(layer(), firstLabel(map));
  }
  map.setLayerZoomRange(KEPT, from, DETAIL_MIN);
  paintKept(map);
}

/** The dots in the colours of the mode shown. */
export function paintKept(map: MlMap): void {
  if (!map.getLayer(KEPT)) return;
  const p = palette();
  map.setPaintProperty(KEPT, "circle-color", p.kept);
  map.setPaintProperty(KEPT, "circle-stroke-color", p.halo);
}
