// The names while a commune is open. Beside it each area in colour is named in the part of it in
// view, clear of the panel, the legend and the buttons: the basemap has the town's own point, often
// off the screen or under one of those, and Bron had four neighbours to click without a name
// (2026-12-27). Inside it the basemap's names, whole over the colours: under them, « Le Pont » read
// « PONT ». Ours take the basemap's place, unseen meanwhile: no name twice. A city open whole has
// here its outer edge too, drawn from its arrondissements' shapes.
//
// Worked out at the map's rest, and as it opens; between two, what is there moves with the map.
import type { GeoJSONSource, MapGeoJSONFeature, Map as MlMap } from "maplibre-gl";
import { shortPlace } from "../../arrondissements.ts";
import { BORDERS, type Box, parts } from "../../labelroom.ts";
import {
  AREA_FADE,
  BASE_NAMES,
  BESIDE_LINE,
  BESIDE_SIZE,
  CITY_EDGE,
  DETAIL_MIN,
  NAMES_BESIDE,
  NAMES_INSIDE,
} from "../../layers.ts";
import {
  type Measure,
  outerEdge,
  type Placed,
  type Point,
  placeNames,
  type Rings,
  type Shape,
  within,
} from "./areashapes.ts";
import { onOpen, openUnits } from "./mapside.ts";

/** The basemap's towns: the seats of the communes. */
const TOWNS = ["city", "town", "village"];
const ARRONDISSEMENT = /rrondissement/;

/** The basemap's names are ours now. */
let ours = false;
/** The style is another (main.ts restyle): painted so again if they are ours, else as it says. */
export function paintNames(map: MlMap): void {
  if (ours) paint(map);
}
function paint(map: MlMap): void {
  for (const id of BASE_NAMES) {
    if (!map.getLayer(id)) continue;
    // Unseen and not hidden: MapLibre reads the tiles of a hidden layer's source again.
    map.setPaintProperty(id, "text-opacity-transition", { duration: 0, delay: 0 });
    map.setPaintProperty(id, "text-opacity", ours ? 0 : 1);
  }
}
function setOurs(map: MlMap, on: boolean): void {
  if (on === ours) return;
  ours = on;
  paint(map);
}

const mercator = (lat: number): number =>
  0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);

const polygonsOf = (g: GeoJSON.Geometry): Rings[] =>
  g.type === "Polygon"
    ? [g.coordinates as unknown as Rings]
    : g.type === "MultiPolygon"
      ? (g.coordinates as unknown as Rings[])
      : [];

let pen: CanvasRenderingContext2D | null = null;
/** The map's letters are its own files' (glyphs), the page's a cousin of theirs: a little over. */
const ROOM = 1.08;
const HALO = 2;
const measure: Measure = (lines) => {
  pen ??= document.createElement("canvas").getContext("2d");
  if (pen) pen.font = `500 ${BESIDE_SIZE}px "Noto Sans", sans-serif`;
  const widths = lines.map((l) => pen?.measureText(l).width ?? l.length * BESIDE_SIZE * 0.6);
  return [
    Math.max(...widths) * ROOM + 2 * HALO,
    lines.length * BESIDE_SIZE * BESIDE_LINE + 2 * HALO,
  ];
};

const points = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features,
});
const point = (at: readonly number[], properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({
  type: "Feature",
  properties,
  geometry: { type: "Point", coordinates: [...at] },
});

/** `boxes`: what stands over the map, in its pixels; `free`: the part of it left; `watched`: what
 * changes their sizes. */
export function watchNames(
  map: MlMap,
  boxes: () => Box[],
  free: () => Box,
  watched: Element[],
): void {
  /** The last ones placed, where they stand on the ground. */
  let beside: { p: Placed; at: [number, number] }[] = [];
  const last = new Map<string, string>();
  const set = (id: string, data: GeoJSON.FeatureCollection) => {
    const now = JSON.stringify(data);
    if (last.get(id) === now) return;
    last.set(id, now);
    (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  };
  const active = () =>
    openUnits().length > 0 && map.getZoom() >= AREA_FADE[0] && map.getZoom() < DETAIL_MIN;

  const clear = () => {
    setOurs(map, false);
    beside = [];
    set(NAMES_BESIDE, points([]));
    set(NAMES_INSIDE, points([]));
  };

  /** The open commune's own shapes, in degrees, whatever is in the tiles. */
  const inner = (): Rings[] => {
    const units = openUnits();
    return map
      .querySourceFeatures("admin", {
        sourceLayer: "communes",
        filter: ["in", ["get", "c"], ["literal", [...units]]],
      })
      .flatMap((f) => polygonsOf(f.geometry));
  };
  const places = () => map.querySourceFeatures("protomaps", { sourceLayer: "places" });

  const inside = (all: MapGeoJSONFeature[] = places() as MapGeoJSONFeature[]) => {
    const shapes = inner();
    const city = openUnits().length > 1;
    const seen = new Set<string>();
    const found: GeoJSON.Feature[] = [];
    for (const f of all) {
      if (f.geometry.type !== "Point") continue;
      const [x, y] = f.geometry.coordinates;
      // A city's arrondissements are named as its neighbours are.
      if (city && ARRONDISSEMENT.test(String(f.properties.name ?? ""))) continue;
      // One name in the tiles of two zooms.
      const key = `${f.properties.kind} ${f.properties.name} ${x.toFixed(2)} ${y.toFixed(2)}`;
      if (seen.has(key) || !within(shapes, x, y)) continue;
      seen.add(key);
      // (Copied: the tiles' own have no prototype, which a source given them refuses.)
      found.push(point([x, y], { ...f.properties }));
    }
    set(NAMES_INSIDE, points(found));
  };

  const around = (all: MapGeoJSONFeature[]) => {
    const units = openUnits();
    // The map lies flat: two scales, a turn and a shift. MapLibre's own takes ten times as long, and
    // an area has hundreds of corners.
    const world = 512 * 2 ** map.getZoom();
    const centre = map.getCenter();
    const { x: cx, y: cy } = map.project(centre);
    const [mx, my] = [centre.lng / 360, mercator(centre.lat)];
    const turn = (map.getBearing() * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn) * world, Math.sin(turn) * world];
    const px = (at: readonly number[]): Point => {
      const [x, y] = [at[0] / 360 - mx, mercator(at[1]) - my];
      return [cx + x * cos + y * sin, cy - x * sin + y * cos];
    };
    const shapes = new Map<string, Shape>();
    for (const f of map.queryRenderedFeatures({ layers: ["communes-count"] })) {
      const code = String(f.properties.c);
      let shape = shapes.get(code);
      if (!shape) {
        shape = { code, name: shortPlace(String(f.properties.nm ?? "")), polygons: [] };
        shapes.set(code, shape);
      }
      for (const rings of polygonsOf(f.geometry)) shape.polygons.push(rings.map((r) => r.map(px)));
    }
    const towns = all
      .filter(
        (f) => f.geometry.type === "Point" && TOWNS.includes(String(f.properties.kind_detail)),
      )
      .map((f) => ({
        name: String(f.properties.name),
        at: px((f.geometry as GeoJSON.Point).coordinates),
        rank: Number(f.properties.population_rank ?? 0),
      }));
    const placed = placeNames(
      [...shapes.values()],
      towns,
      free(),
      boxes(),
      measure,
      new Set(units.length === 1 ? units : []),
      new Map(beside.map(({ p, at }) => [p.code, px(at)])),
    );
    // As it was where it was: not written again for the pixels lost on the way.
    beside = placed.map((p) => {
      const was = beside.find((b) => b.p.code === p.code && b.p.text === p.text);
      if (was) {
        const [x, y] = px(was.at);
        if (Math.hypot(x - p.at[0], y - p.at[1]) < 8) return { p, at: was.at };
      }
      return { p, at: map.unproject([...p.at]).toArray() };
    });
    write();
  };
  const write = () =>
    set(NAMES_BESIDE, points(beside.map(({ p, at }, i) => point(at, { c: p.code, t: p.text, i }))));

  const edge = () => {
    const segments = openUnits().length > 1 ? outerEdge(inner(), 0.0003) : [];
    set(
      CITY_EDGE,
      points(
        segments.length
          ? [
              {
                type: "Feature",
                properties: {},
                geometry: {
                  type: "MultiLineString",
                  coordinates: segments.map((s) => s.map((p) => [...p])),
                },
              },
            ]
          : [],
      ),
    );
  };

  let timer = 0;
  const ask = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(rest, ms);
  };
  const rest = () => {
    timer = 0;
    if (map.isMoving()) return;
    edge();
    if (!active()) return clear();
    const all = places() as MapGeoJSONFeature[];
    inside(all);
    around(all);
    setOurs(map, true);
  };
  onOpen(() => {
    edge();
    if (!active()) return clear();
    // The next one's inside at once; it loses the name it had as a neighbour.
    inside();
    beside = beside.filter(({ p }) => !openUnits().includes(p.code) || openUnits().length > 1);
    write();
    // Opened from the bare map, the basemap's names stay for the way there: its neighbours' take their
    // place at rest, when a frame may take longer.
    ask(50);
  });
  map.on("moveend", () => ask(0));
  map.on("zoom", () => {
    if (ours && !active()) clear();
  });
  // What comes in while the map moves: the names inside only, a few at a time.
  let slow = 0;
  map.on("sourcedata", (e) => {
    const { tile, sourceId } = e as { tile?: unknown; sourceId?: string };
    if (!tile || (sourceId !== "admin" && sourceId !== "protomaps") || !openUnits().length) return;
    if (!map.isMoving()) return ask(120);
    slow ||= window.setTimeout(() => {
      slow = 0;
      if (active() && map.isMoving()) inside();
    }, 200);
  });
  const sizes = new ResizeObserver(() => ask(60));
  for (const e of watched.flatMap(parts)) sizes.observe(e, BORDERS);
  // A page opened on its commune: open before the map had its layers.
  ask(0);
}
