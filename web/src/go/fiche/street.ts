// The street by a place of the map. Its name is read among the streets of the tiles in view
// (participate/place.ts nearestStreet): from anywhere else, there is none, or that of a tile next to
// it. So it is read once the map shows the place, all its tiles in, and kept for when it no longer
// does.
import type { Map as MlMap } from "maplibre-gl";
import { onScreen } from "../turned.ts";

type At = [number, number];

/** The places read last: a camera dragged reads one after another. */
const KEPT = 20;
const read = new Map<string, string | null>();

/** Its name, null when no street is near; undefined: the map has not shown the place yet (told
 * again once it has: the map's next « idle »). */
export function streetBy(
  map: MlMap,
  street: (at: At) => string | null,
  at: At,
): string | null | undefined {
  const key = at.map((v) => v.toFixed(6)).join();
  if (onScreen(map, at) && map.areTilesLoaded()) {
    read.delete(key);
    read.set(key, street(at));
    if (read.size > KEPT) read.delete(read.keys().next().value as string);
  }
  return read.get(key);
}
