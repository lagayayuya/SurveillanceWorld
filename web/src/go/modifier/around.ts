// The buildings around a camera being placed (buildings.ts), read through the map's own loader: what it
// has already is not asked again, what a kept commune holds comes from the device, and nothing is
// asked of anyone else.
import { config, type Map as MlMap } from "maplibre-gl";
import { ZOOMS } from "../../offline/cover.ts";
import { gathered, NEAR_M, read, type Tile, tilesAround } from "./buildings.ts";
import { type Obstacles, obstacles, type Plane, planeAt } from "./viewshed.ts";

const SOURCE = "protomaps";
/** Decoded tiles kept: a camera at a corner of four, and the next one. */
const KEPT = 6;

type Placed = { x: number; y: number; z: number; tile: Tile };
export type Around = { plane: Plane; obs: Obstacles };
const decoded = new Map<string, Promise<Tile>>();
let last: { of: string; around: Around } | null = null;

/** One tile of the basemap, through the loader the map itself reads by. */
function tileOf(url: string): Promise<Tile> {
  let tile = decoded.get(url);
  if (!tile) {
    const load = config.REGISTERED_PROTOCOLS.pmtiles;
    tile = (async () => {
      const { data } = await load({ url, type: "arrayBuffer" }, new AbortController());
      return read(data as ArrayBuffer);
    })();
    decoded.set(url, tile);
    if (decoded.size > KEPT) decoded.delete(decoded.keys().next().value as string);
    tile.catch(() => decoded.delete(url));
  }
  return tile;
}

/** What stands around a point, when it is read already. */
export function aroundNow(map: MlMap, lon: number, lat: number): Around | null {
  const source = map.getSource(SOURCE) as { url?: string } | undefined;
  if (!last || last.of !== source?.url) return null;
  return Math.hypot(...last.around.plane.to(lon, lat)) < NEAR_M ? last.around : null;
}

/** What stands around a point; null when its own tile cannot be read. One beside it that does not
 * come is done without. */
export async function buildingsAround(
  map: MlMap,
  lon: number,
  lat: number,
): Promise<Around | null> {
  const source = map.getSource(SOURCE) as { url?: string; maxzoom?: number } | undefined;
  if (!source?.url) return null;
  const now = aroundNow(map, lon, lat);
  if (now) return now;
  const around = async (z: number): Promise<{ whole: boolean; tiles: Placed[] } | null> => {
    const places = tilesAround(lon, lat, z);
    const read = await Promise.all(
      places.map(([x, y]) =>
        tileOf(`${source.url}/${z}/${x}/${y}`).then(
          (tile) => ({ x, y, z, tile }),
          () => null,
        ),
      ),
    );
    if (!read[0]) return null;
    const tiles = read.filter((t) => t !== null);
    return { whole: tiles.length === places.length, tiles };
  };
  // The network gone since the map was told of its last zoom: what a kept commune has instead.
  const top = source.maxzoom ?? 15;
  const kept = ZOOMS.basemap[1];
  const got = (await around(top)) ?? (top > kept ? await around(kept) : null);
  if (!got) return null;
  const plane = planeAt(lon, lat);
  const found = { plane, obs: obstacles(gathered(got.tiles, lon, lat, plane)) };
  if (got.whole) last = { of: source.url, around: found };
  return found;
}
