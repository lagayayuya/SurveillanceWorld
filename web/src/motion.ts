// Whether the page moves by itself: not when the device asks for less motion, nor in the light map.
import type { Map as MlMap } from "maplibre-gl";
import { lite } from "./lite.ts";

const REDUCED = "(prefers-reduced-motion: reduce)";

export const still = (): boolean => lite() || window.matchMedia(REDUCED).matches;

/** In the light map, a movement asked for by the page is made at once: a flight reads the tiles of all
 * it crosses. The hand's own (its run after a drag, the wheel) stay. */
export function calm(map: MlMap): void {
  const [ease, fly] = [map.easeTo.bind(map), map.flyTo.bind(map)];
  const hand = (e: unknown) => !!(e as { originalEvent?: unknown } | undefined)?.originalEvent;
  map.easeTo = (options, event) =>
    ease(lite() && !hand(event) ? { ...options, duration: 0 } : options, event);
  // By easeTo: MapLibre's flyTo without a flight drops the offset.
  map.flyTo = (options, event) =>
    lite() ? ease({ ...options, duration: 0 }, event) : fly(options, event);
}
