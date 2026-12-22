// The communes' colours handed over to the streets (layers.ts CITY_FADE): as the map comes closer
// the colours stay until the streets of the view are there, then go at once; back out, they
// return at the same zoom. By the zoom alone they went before the streets had come: up to 2.5 s of
// an almost empty map on a phone; and between z11 and z11.5 the two greens lay over each other, in
// colours the legend does not have (2026-12-22).
//
// What the legend and an open commune say (classes or streets) follows the same switch.
import type { Map as MlMap } from "maplibre-gl";
import { CITY_FADE, communesOpacity, HELD_MAX } from "./layers.ts";

let drawn = true;
const listeners = new Set<() => void>();

/** The communes' colours are the ones drawn; false: the streets. */
export const communesDrawn = (): boolean => drawn;

/** Told at each switch, until the function given back is called. */
export function onHandover(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The switch as it stands, painted (again once the style is another: main.ts restyle). */
export function paintHandover(map: MlMap): void {
  for (const [id, prop, value] of communesOpacity(drawn))
    if (map.getLayer(id)) map.setPaintProperty(id, prop, value);
}

/** `lacking`: some of the streets' tiles failed (tilewatch.ts): an empty map is not an answer. */
export function watchHandover(map: MlMap, lacking: () => boolean): void {
  // A map that opens on its streets waits for them under « Chargement », not under a colour.
  let first = true;
  const check = () => {
    if (!map.getLayer("communes")) return;
    const zoom = map.getZoom();
    const next =
      zoom < CITY_FADE[1] ||
      (!first && drawn && zoom < HELD_MAX && (lacking() || !map.isSourceLoaded("streets")));
    first = false;
    if (next === drawn) return;
    drawn = next;
    paintHandover(map);
    for (const l of listeners) l();
  };
  // After each frame: the tiles this zoom needs are asked for by then.
  map.on("render", check);
}
