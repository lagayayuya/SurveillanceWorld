// Where a new camera is put, read on the device: the commune the map's own tiles draw there and its
// name in the build's files, for who asks nothing of the API (a visitor, a phone without network).
// What the send is worth is then worked out from the build's tables as for anyone (worth.ts).
import type { Map as MlMap } from "maplibre-gl";
import { parentCommune } from "../../arrondissements.ts";
import type { Preview } from "../../participate/api.ts";
import { place } from "../data.ts";
import { depOf } from "../fiche/model.ts";

/** How long the communes' tile is waited for: a few kB, or already on the device. */
const WAIT_MS = 6000;
/** Unseen, there only while the commune is read: at the street the map draws no commune, and
 * loads none (layers.ts COMMUNES_PROBE does the same under a camera's sheet). */
const PROBE = "add-commune";
/** Those who read it now: the last one takes the layer away. */
let readers = 0;

/** `read` once the map holds the communes where it stands; null: they did not come, or the point is
 * in none. */
export async function communeOnce(
  map: MlMap,
  read: () => string | null,
  wait = WAIT_MS,
): Promise<string | null> {
  const now = read();
  if (now !== null || !map.getSource("admin")) return now;
  if (!map.getLayer(PROBE))
    map.addLayer({
      id: PROBE,
      type: "fill",
      source: "admin",
      "source-layer": "communes",
      paint: { "fill-opacity": 0 },
    });
  readers++;
  return new Promise((done) => {
    const end = () => {
      const code = read();
      clearTimeout(timer);
      map.off("sourcedata", look);
      map.off("idle", idle);
      if (--readers === 0 && map.getLayer(PROBE)) map.removeLayer(PROBE);
      done(code);
    };
    const look = () => {
      if (read() !== null) end();
    };
    // At rest with its tiles in, and still none: the point is in no commune.
    const idle = () => {
      if (map.isSourceLoaded("admin")) end();
    };
    const timer = setTimeout(end, wait);
    map.on("sourcedata", look);
    map.on("idle", idle);
  });
}

/** As the API says it of an add; undefined: the map does not say what commune this is (its tiles not
 * in, the sea). */
export async function placeHere(code: string | null): Promise<Preview["game"] | undefined> {
  if (code === null) return undefined;
  const town = parentCommune(code);
  const names = (await place(depOf(town)))?.communes;
  const name = (c: string) => names?.[c]?.name ?? null;
  // A new camera's shape is not said yet.
  return { kind: "unknown", commune: { code, name: name(code), town, town_name: name(town) } };
}
