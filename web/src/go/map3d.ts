// Surveillance Go's « 3D » (the boards' map controls: « + », « − », « 3D »): the map tilted,
// and from the street level the basemap's buildings raised to their height. The basemap's
// `buildings` layer (Protomaps, source `protomaps`) carries `height` in metres where
// OpenStreetMap gives one (height=*, building:levels=*; `min_height` read if present); a
// building without one stays flat. Its colour is the buildings' own (the boards' --mblk: --surface, the map's
// unfilmed street colour, palette().streetNone), so that a change of mode swaps it with the
// rest (main.ts restyle). The button is the shell's: it calls setMap3d.
import type { LayerSpecification, Map as MlMap } from "maplibre-gl";
import { palette } from "../theme.ts";

export const BUILDINGS_3D = "go-buildings-3d";
/** The tilt of the 3D view, in degrees (MapLibre allows up to 85; 60 keeps the horizon off a
 * phone's screen at the street level). */
export const PITCH_3D = 60;
/** From the street level only: below it a city's buildings are too many and too small. */
const MIN_ZOOM = 15;

/** The extruded buildings' layer in `colour`. */
export function buildings3d(colour: string): LayerSpecification {
  return {
    id: BUILDINGS_3D,
    type: "fill-extrusion",
    source: "protomaps",
    "source-layer": "buildings",
    minzoom: MIN_ZOOM,
    paint: {
      "fill-extrusion-color": colour,
      "fill-extrusion-height": ["coalesce", ["get", "height"], 0],
      "fill-extrusion-base": ["coalesce", ["get", "min_height"], 0],
      // The boards' buildings, 0.9 opaque.
      "fill-extrusion-opacity": 0.9,
      "fill-extrusion-vertical-gradient": true,
    },
  } as LayerSpecification;
}

/** Whether the 3D view is on (its layer is on the map). */
export const is3d = (map: Pick<MlMap, "getLayer">): boolean => Boolean(map.getLayer(BUILDINGS_3D));

const lessMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

type Map3d = Pick<
  MlMap,
  "getLayer" | "addLayer" | "removeLayer" | "getStyle" | "easeTo" | "jumpTo" | "getSource"
>;

/** Turn the 3D view on or off on `map`: the tilt, and the buildings raised under the labels
 * and the cameras (before the first symbol layer) when the basemap's source is there. Off,
 * the map lies flat again, north kept as it is. `colour`: the buildings' (the theme's by
 * default). Returns whether it is on. */
export function setMap3d(map: Map3d, on: boolean, colour?: string): boolean {
  const move = (pitch: number) =>
    lessMotion() ? map.jumpTo({ pitch }) : map.easeTo({ pitch, duration: 500 });
  if (!on) {
    if (map.getLayer(BUILDINGS_3D)) map.removeLayer(BUILDINGS_3D);
    move(0);
    return false;
  }
  if (!map.getLayer(BUILDINGS_3D) && map.getSource("protomaps")) {
    const before = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    map.addLayer(buildings3d(colour ?? palette().streetNone), before);
  }
  move(PITCH_3D);
  return true;
}
