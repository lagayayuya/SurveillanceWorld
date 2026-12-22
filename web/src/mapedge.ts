// The basemap stops around the country (its file holds the tiles that touch its bounds, whole): on a
// wide screen, at the lowest zooms, the last tiles' sides showed as a straight line between two
// greys. From those bounds to those sides, the map melts into the page's ground: rings of that
// colour, one around the other, more and more opaque.
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { Bounds } from "./bounds.ts";

/** The layers' ids: this, then the tiles' zoom. */
export const MAP_EDGE = "map-edge-";
const RINGS = 24;
/** The tiles' zooms at which the sides are on a screen that shows the country. */
const LEVELS = [3, 4, 5, 6];

type Ring = {
  type: "Feature";
  properties: { z: number; o: number };
  geometry: { type: "Polygon"; coordinates: [number, number][][] };
};

const mercator = (lat: number): number =>
  (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const latitude = (y: number): number =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** The sides of the tiles of zoom `z` that touch `b`. */
export function tilesAround([w, s, e, n]: Bounds, z: number): Bounds {
  const count = 2 ** z;
  const lon = (x: number) => (x / count) * 360 - 180;
  const lat = (y: number) => latitude(y / count);
  return [
    lon(Math.floor(((w + 180) / 360) * count)),
    lat(Math.ceil(mercator(s) * count)),
    lon(Math.ceil(((e + 180) / 360) * count)),
    lat(Math.floor(mercator(n) * count)),
  ];
}

const loop = ([w, s, e, n]: Bounds): [number, number][] => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];

/** The rings between `b` and its tiles' sides at zoom `z`, `o` their opacity: near 0 at `b`, 1 at the
 * sides, and a little past them (the tiles' own drawing goes over their side). */
export function rings(b: Bounds, z: number, n = RINGS): Ring[] {
  const out = tilesAround(b, z);
  const at = (part: number) => b.map((v, i) => v + (out[i] - v) * part) as Bounds;
  const past: Bounds = [out[0] - 0.5, out[1] - 0.5, out[2] + 0.5, out[3] + 0.5];
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n;
    const outer = i === n - 1 ? past : at((i + 1) / n);
    return {
      type: "Feature",
      properties: { z, o: Number((t * t * (3 - 2 * t)).toFixed(3)) },
      geometry: { type: "Polygon", coordinates: [loop(outer), loop(at(i / n)).reverse()] },
    };
  });
}

/** Under the names (`before`), over all the rest, once the basemap's file has said its bounds. */
export function meltEdge(map: MlMap, before: string | undefined, ground: string): void {
  const source = "map-edge";
  map.addSource(source, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  for (const z of LEVELS)
    map.addLayer(
      {
        id: `${MAP_EDGE}${z}`,
        type: "fill",
        source,
        ...(z === LEVELS[0] ? {} : { minzoom: z }),
        maxzoom: z + 1,
        filter: ["==", ["get", "z"], z],
        paint: { "fill-color": ground, "fill-opacity": ["get", "o"], "fill-antialias": false },
      },
      before,
    );
  const known = () => {
    const b = (map.getSource("protomaps") as { bounds?: Bounds } | undefined)?.bounds;
    if (!b) return;
    map.off("sourcedata", known);
    (map.getSource(source) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: LEVELS.flatMap((z) => rings(b, z)),
    });
  };
  map.on("sourcedata", known);
  known();
}
