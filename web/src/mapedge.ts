// The basemap stops around the country (its file holds the tiles that touch its bounds, whole): on a
// wide screen, at the lowest zooms, the last tiles' sides showed as a straight line between two
// greys. From those bounds to those sides, the map melts into the page's ground: rings of that
// colour, one around the other, more and more opaque.
//
// Inside those bounds too, beside the country (Corsica's sea, the Channel, Italy), the file has no tile
// from zoom 7 on: the sea stopped on the side of the last one. Where the loader finds none, the water
// of the zoom 6 tile over it is drawn, enlarged, under everything else. Past those bounds as well, up
// to where the rings have melted it: MapLibre asks for no tile there, none can be found missing.
import type { AddProtocolAction, GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { Bounds } from "./bounds.ts";

/** The layers' ids: this, then the tiles' zoom. */
export const MAP_EDGE = "map-edge-";
const RINGS = 24;
/** The tiles' zooms at which the sides are on a screen that shows the country. */
const LEVELS = [3, 4, 5, 6];
/** The last zoom with every tile inside the bounds; its sides are the map's at every closer one. */
const WHOLE = LEVELS[LEVELS.length - 1];
/** The water beside the country, layer and source. */
export const SEA = "map-sea";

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
        ...(z === WHOLE ? {} : { maxzoom: z + 1 }),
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

/** The zoom 6 tile, « x/y », over a tile of the basemap that its file does not have; null for any
 * other answer. */
export function holeIn(url: string, bytes: number): string | null {
  const m = /\/basemap\.pmtiles\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
  if (!m || bytes || Number(m[1]) <= WHOLE) return null;
  const up = 2 ** (Number(m[1]) - WHOLE);
  return `${Math.floor(Number(m[2]) / up)}/${Math.floor(Number(m[3]) / up)}`;
}

/** Whether a view goes past the bounds `b` of the basemap's file. */
export const past = (view: Bounds, b: Bounds): boolean =>
  view[0] < b[0] || view[1] < b[1] || view[2] > b[2] || view[3] > b[3];

type Tile = { canonical: { x: number; y: number } };
type Source = { tileSize?: number; hasTile?: (id: Tile) => boolean };

/** Wraps the tiles' loader: what misses beside the country, the sea drawn there. */
export function seaAround(load: AddProtocolAction) {
  const holes = new Set<string>();
  let found = () => {};
  const loader: AddProtocolAction = async (params, abort) => {
    const r = await load(params, abort);
    const hole = holeIn(params.url, (r.data as Uint8Array | null)?.byteLength ?? 0);
    if (hole && !holes.has(hole)) {
      holes.add(hole);
      found();
    }
    return r;
  };
  return {
    loader,
    /** Under the layer `under`; its tiles asked for only once a hole is seen, or past the bounds. */
    install(map: MlMap, url: string, water: string, under: string | undefined): void {
      map.addSource(SEA, { type: "vector", url, minzoom: WHOLE, maxzoom: WHOLE });
      map.addLayer(
        {
          id: SEA,
          type: "fill",
          source: SEA,
          "source-layer": "water",
          // Not one more: the worker leaves out of a tile the layers hidden at the tile's own zoom.
          minzoom: WHOLE,
          filter: ["==", "$type", "Polygon"],
          paint: { "fill-color": water },
        },
        under,
      );
      const outside = (): boolean => {
        const b = (map.getSource("protomaps") as { bounds?: Bounds } | undefined)?.bounds;
        if (!b || map.getZoom() < WHOLE + 1) return false;
        return past(map.getBounds().toArray().flat() as Bounds, b);
      };
      // The tile size keeps MapLibre at that zoom, where it would cut the tile again at each one.
      const tell = () => {
        const source = map.getSource(SEA) as Source | undefined;
        if (!source) return;
        source.tileSize = 512 * 2 ** Math.max(0, Math.floor(map.getZoom()) - WHOLE);
        source.hasTile = ({ canonical: { x, y } }) => holes.has(`${x}/${y}`) || outside();
      };
      map.on("zoom", tell);
      map.on("style.load", tell);
      tell();
      found = () => {
        // A repaint alone does not have the map look at its sources again; a layer's paint set does.
        if (map.getLayer(SEA))
          map.setPaintProperty(SEA, "fill-opacity-transition", { duration: 0, delay: 0 });
      };
    },
  };
}
