// The streets in a field the build did not have (filmed.ts): a camera being moved or modified, or
// changed since the build. Drawn as the open camera's own streets are (layers.ts focus-streets:
// this layer is that one's twin on a source of its own), or as every filmed street is (LIVE_STREETS,
// under the build's own: what it already colours keeps its level), from the segments the tiles
// carry. They carry those of the places with cameras, from z14: where a field has none around it, or
// not yet, the basemap's roads, already there, take their place. What is drawn stays until there is
// something to put in its place: field and streets come together, and neither blinks at a zoom.
import type {
  GeoJSONSource,
  LayerSpecification,
  MapSourceDataEvent,
  Map as MlMap,
} from "maplibre-gl";
import { CITY_FADE, DETAIL_MIN, levelColour } from "../layers.ts";
import { PUNK_PORTION_WIDTH } from "../streetwidth.ts";
import { type Box, boxOf, filmedParts, meets, type Pieces } from "./filmed.ts";
import { holds, shows, type View, viewOf } from "./turned.ts";

const STREETS = "focus-streets";
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
/** Segments are read this far around the field, so that a camera moved a little needs no other
 * reading (some 90 m). */
const AROUND: [number, number] = [0.0012, 0.0008];

type Segment = { line: [number, number][]; box: Box; c?: string };
/** A field, or one level of it (`lv`, 1 to 3), and whose it is (`id`). */
export type Field = { pieces: Pieces; lv?: number; id?: string };

/** The streets of every camera changed since the build, by what it can do there. */
export const LIVE_STREETS = "live-streets";
/** The same below the cameras' own zoom, as thin as the build's own are there (tiles.py). */
export const FAR_STREETS = "live-streets-far";
const PORTIONS = "portions";
/** The fields whose streets are kept once out of view. */
const KEPT = 300;
/** The basemap has every way from here; farther out some are missing. */
const ROADS_WHOLE = 14;

const ROADS = new Set(["highway", "major_road", "minor_road", "path", "other"]);
/** The sides of a street (rules/streets.yaml not_axis): the tiles have them, closer in. */
const SIDES = new Set(["sidewalk", "crossing"]);
/** What the map does not measure (excluded_service, closed_access). */
const LANES = new Set(["driveway", "parking_aisle", "drive-through"]);
const CLOSED = new Set(["private", "no"]);

type Props = Record<string, unknown> | null;
const inOpen = (p: Props): p is Record<string, unknown> =>
  !!p && ROADS.has(String(p.kind)) && !p.is_tunnel;
const isSide = (p: Record<string, unknown>): boolean =>
  SIDES.has(String(p.service)) || SIDES.has(String(p.kind_detail));
const seen = (p: Props): p is Record<string, unknown> => inOpen(p) && !isSide(p);
const isLane = (p: Record<string, unknown>): boolean =>
  LANES.has(String(p.service)) || LANES.has(String(p.kind_detail)) || CLOSED.has(String(p.access));

/** A road's width class (rules/streets.yaml tile_class: the basemap's own classes). */
function widthOf(p: Record<string, unknown>): { c?: string } {
  if (p.kind === "highway") return { c: p.is_link ? "link" : "highway" };
  if (p.kind === "major_road") return { c: "major" };
  if (p.kind !== "minor_road") return {};
  return { c: p.kind_detail === "service" && !p.service ? "minor_service" : "minor" };
}
/** A road of the basemap as a segment of ours, null when it is no street the map measures. */
export const roadClass = (p: Props): { c?: string } | null =>
  seen(p) && !isLane(p) ? widthOf(p) : null;
/** One the map does not measure, filmed all the same: a car park's aisle, a private road (lanes.ts
 * has the build's cameras'). */
export const laneClass = (p: Props): { c?: string } | null =>
  seen(p) && isLane(p) ? widthOf(p) : null;
/** A pavement or a crossing. */
export const sideClass = (p: Props): { c?: string } | null => (inOpen(p) && isSide(p) ? {} : null);

/** The polygons of a field's features, their rings as filmed.ts reads them; `by`: moved so. */
export function piecesOf(
  features: Pick<GeoJSON.Feature, "geometry">[],
  by: [number, number] = [0, 0],
): Pieces {
  const moved = (rings: GeoJSON.Position[][]) =>
    rings.map((r) => r.map(([x, y]): [number, number] => [x + by[0], y + by[1]]));
  return features.flatMap(({ geometry: g }) =>
    g.type === "Polygon"
      ? [moved(g.coordinates)]
      : g.type === "MultiPolygon"
        ? g.coordinates.map(moved)
        : [],
  );
}

const outer = ({ pieces }: Field): [number, number][] => pieces.flatMap((rings) => rings[0]);
/** The same place, simplified or not (lacarte.api.live FAR_M), degrees. */
const NEAR = 1.5e-4;
const sameBox = (a: Box, b: Box): boolean => a.every((v, i) => Math.abs(v - b[i]) < NEAR);
const wider = (b: Box): Box => [b[0] - NEAR, b[1] - NEAR, b[2] + NEAR, b[3] + NEAR];

/** What a field covers of `segments`. */
const cut = (field: Field, segments: Segment[]): GeoJSON.Feature[] =>
  segments.flatMap((s) =>
    filmedParts(s.line, field.pieces).map(
      (coordinates): GeoJSON.Feature => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates },
        properties: {
          ...(field.id ? { id: field.id } : {}),
          ...(s.c ? { c: s.c } : {}),
          ...(field.lv ? { lv: field.lv } : {}),
        },
      }),
    ),
  );
const lengthOf = (features: GeoJSON.Feature[]): number =>
  features.reduce((sum, { geometry }) => {
    const { coordinates: at } = geometry as GeoJSON.LineString;
    return at.reduce(
      (n, [x, y], i) => (i ? n + Math.hypot(x - at[i - 1][0], y - at[i - 1][1]) : n),
      sum,
    );
  }, 0);

/** A field told apart from what it was before a move or another shape: turned where it stands, it
 * may begin by the same points and have as many. */
const keyOf = ({ id, lv, pieces }: Field): string => `${id} ${lv} ${JSON.stringify(pieces)}`;

const within = (a: Box, b: Box): boolean =>
  b[0] <= a[0] && b[1] <= a[1] && b[2] >= a[2] && b[3] >= a[3];

/** Those of `more` all out of `view`, less what `features` has already. */
function beyond(view: View, more: GeoJSON.Feature[], features: GeoJSON.Feature[]) {
  const line = (f: GeoJSON.Feature) => (f.geometry as GeoJSON.LineString).coordinates;
  const had = new Set(features.map((f) => JSON.stringify(line(f))));
  return more.filter((f) => !shows(view, boxOf(line(f))) && !had.has(JSON.stringify(line(f))));
}

export class FilmedStreets {
  private segments: Segment[] = [];
  /** The basemap's roads there, for a field no segment is near. */
  private roads: Segment[] = [];
  /** Its ways that are no street: the tiles have none of them. */
  private lanes: Segment[] = [];
  /** The sides of its streets, for a camera that films nothing else. */
  private sides: Segment[] = [];
  /** The streets' tiles are not all there: what a field meets may change. */
  private waits = false;
  /** A field takes the basemap's roads: those that come later matter. */
  private leans = false;
  private seen = new Set<string>();
  private read: Box | null = null;
  /** The view its tiles were last read in with the map at rest, and their level:
   * from one to the next the streets are cut elsewhere, and the sidewalks come (tiles.py). */
  private part: View | null = null;
  private level = 0;
  private fields: Field[] = [];
  private drawn = "";
  private late = 0;
  /** Each field's streets as last worked out: from which reading of the segments, and whether all
   * of them were there. */
  private kept = new Map<string, { of: number; whole: boolean; features: GeoJSON.Feature[] }>();
  private reading = 0;
  /** Some tiles were on their way at the last drawing: what is missing may still come. */
  private unsure = true;
  /** The view the map was last at rest in: a jump asks for its tiles after it is told of. */
  private rested = "";
  /** The ways around each camera's field, as found where the basemap has them all: drawn at every
   * zoom, cut by the field as it is then. */
  private known = new Map<string, { box: Box; ways: Segment[] }>();
  /** The cameras whose field met no way of the tiles there, and where it was. */
  private verdicts = new Map<string, Box>();
  private told: () => void;

  private map: MlMap;
  /** Its source and its layer. */
  readonly id: string;

  /** `told`: after each drawing the class makes by itself, of tiles come since. */
  constructor(map: MlMap, id: string, told: () => void = () => {}) {
    this.map = map;
    this.id = id;
    this.told = told;
    if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY, tolerance: 0 });
    const every = id === LIVE_STREETS;
    const model = every ? PORTIONS : STREETS;
    const own = map.getStyle().layers.find((l) => l.id === model);
    if (own && !map.getLayer(id)) {
      const {
        "source-layer": _,
        filter: __,
        ...like
      } = own as LayerSpecification & {
        "source-layer"?: string;
        filter?: unknown;
      };
      // Seen, whatever the open camera's own is just then: an editor turns that one off meanwhile
      // (modifier/field.ts), and a copy made at that moment stayed off.
      const paint = { ...(like.paint as object), "line-opacity": 1 };
      const lines = { layout: { ...like.layout, "line-sort-key": ["get", "lv"] } };
      const seen = every
        ? { minzoom: DETAIL_MIN, ...lines, paint: { ...paint, "line-color": levelColour() } }
        : { paint };
      map.addLayer({ ...like, id, source: id, ...seen } as LayerSpecification, model);
      if (every)
        map.addLayer(
          {
            ...like,
            id: FAR_STREETS,
            source: id,
            minzoom: CITY_FADE[1],
            maxzoom: DETAIL_MIN,
            ...lines,
            paint: { ...paint, "line-color": levelColour(), "line-width": PUNK_PORTION_WIDTH },
          } as LayerSpecification,
          model,
        );
    }
    map.on("sourcedata", this.tiles);
    map.on("idle", this.rest);
  }

  remove(): void {
    clearTimeout(this.late);
    this.map.off("sourcedata", this.tiles);
    this.map.off("idle", this.rest);
    for (const id of this.id === LIVE_STREETS ? [this.id, FAR_STREETS] : [this.id])
      if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource(this.id)) this.map.removeSource(this.id);
  }

  /** The streets inside `pieces` (none: nothing drawn). */
  draw(pieces: Pieces): void {
    this.drawAll(pieces.length ? [{ pieces }] : []);
  }

  /** Those inside each of `fields`. */
  drawAll(fields: Field[]): void {
    this.fields = fields;
    this.leans = false;
    this.waits = !this.map.isSourceLoaded("streets");
    this.unsure =
      this.waits ||
      !this.map.isSourceLoaded("protomaps") ||
      this.map.isMoving() ||
      this.view() !== this.rested;
    const features = fields.length ? this.inside(fields) : [];
    const said = JSON.stringify(features);
    if (said === this.drawn) return;
    this.drawn = said;
    (this.map.getSource(this.id) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features,
    });
  }

  private view(): string {
    const b = this.map.getBounds();
    return `${this.map.getZoom()} ${this.map.getBearing()} ${b.getWest()} ${b.getSouth()}`;
  }

  /** The camera `id` was drawn, and its field meets no way the tiles had: said once they were there.
   * Closer in, a way the basemap had not yet may take the dot's place. */
  missed(id: string): boolean {
    const own = this.fields.filter((f) => f.id === id);
    const said = this.verdicts.get(id);
    return (
      !!said &&
      own.length > 0 &&
      sameBox(said, boxOf(own.flatMap(outer))) &&
      own.every((f) => !this.kept.get(keyOf(f))?.features.length)
    );
  }

  private inside(fields: Field[]): GeoJSON.Feature[] {
    const view = viewOf(this.map);
    this.near(boxOf(fields.flatMap(outer)));
    const out = new Map<Field, GeoJSON.Feature[]>();
    for (const field of fields) out.set(field, this.worked(field, view));
    // By camera: the sides of the streets for one that meets nothing else, and what that says.
    const cameras = new Map<string, Field[]>();
    for (const f of fields)
      if (f.id !== undefined) cameras.set(f.id, [...(cameras.get(f.id) ?? []), f]);
    for (const [id, own] of cameras) {
      const some = () => own.some((f) => out.get(f)?.length);
      const box = boxOf(own.flatMap(outer));
      const middle: Box = [
        (box[0] + box[2]) / 2,
        (box[1] + box[3]) / 2,
        (box[0] + box[2]) / 2,
        (box[1] + box[3]) / 2,
      ];
      if (!some() && !this.unsure)
        for (const f of own) {
          const features = cut(f, this.sidesAround(boxOf(outer(f))));
          out.set(f, features);
          this.kept.set(keyOf(f), { of: this.reading, whole: true, features });
        }
      if (some()) {
        this.verdicts.delete(id);
        // The tiles in view alone are there: of a field that leaves the screen, part is not known.
        if (!this.unsure && holds(view, box) && this.map.getZoom() >= ROADS_WHOLE) {
          const ways = this.around(box);
          this.known.set(id, { box, ways: ways.length ? ways : this.sidesAround(box) });
        }
      } else if (!this.unsure && holds(view, middle)) this.verdicts.set(id, box);
    }
    // Those out of view are kept, for when they come back; not every place a camera was dragged to.
    const now = new Set(fields.map(keyOf));
    for (const key of [...this.kept.keys()].slice(0, Math.max(0, this.kept.size - KEPT)))
      if (!now.has(key)) this.kept.delete(key);
    return [...out.values()].flat();
  }

  /** A field's streets: those worked out already, unless the segments changed since. While tiles are
   * on their way, or lack its small ways: the most that was found. Of a field partly off screen, that
   * for the part the tiles in view do not have; in view, theirs alone (those of another level lack
   * the sidewalks, or lie beside them: drawn twice). */
  private worked(field: Field, view: View): GeoJSON.Feature[] {
    const was = this.kept.get(keyOf(field));
    if (was?.whole && was.of === this.reading) return was.features;
    const box = boxOf(outer(field));
    let features = cut(field, this.around(box));
    const late = this.unsure || this.map.getZoom() < ROADS_WHOLE;
    if (late || !holds(view, box)) {
      const known = field.id === undefined ? undefined : this.known.get(field.id);
      const before = known && within(box, wider(known.box)) ? cut(field, known.ways) : [];
      const last = was?.features ?? [];
      const most = lengthOf(before) >= lengthOf(last) ? before : last;
      if (!late) features = [...features, ...beyond(view, most, features)];
      else if (most.length && lengthOf(most) >= lengthOf(features)) features = most;
    }
    this.kept.set(keyOf(field), { of: this.reading, whole: !this.unsure, features });
    return features;
  }

  private sidesAround(box: Box): Segment[] {
    return this.sides.filter((s) => meets(s.box, box));
  }

  /** The segments a field may cross: the tiles', or the basemap's roads where they have none, or
   * none yet. */
  private around(box: Box): Segment[] {
    const here = (all: Segment[]) => all.filter((s) => meets(s.box, box));
    const own = here(this.segments);
    const lanes = here(this.lanes);
    if (own.length && !this.waits) return [...own, ...lanes];
    this.leans = true;
    return [...(this.waits ? own : []), ...here(this.roads), ...lanes];
  }

  /** The segments around `box`, read from the tiles once (they are decoded one by one). */
  private near(box: Box): void {
    const r = this.read;
    if (r && within(box, r)) return;
    this.read = [box[0] - AROUND[0], box[1] - AROUND[1], box[2] + AROUND[0], box[3] + AROUND[1]];
    this.part = null;
    this.gather(this.read, true);
  }

  /** The level of the streets' tiles the map draws at rest (MapLibre: the zoom's whole part, their
   * last level past it). */
  private tileLevel(): number {
    const last = (this.map.getSource("streets") as { maxzoom?: number } | undefined)?.maxzoom;
    return Math.min(Math.floor(this.map.getZoom()), last ?? Number.POSITIVE_INFINITY);
  }

  /** The segments around `read` the tiles in view have, added to those already read, or `anew`. */
  private gather(read: Box, anew: boolean): void {
    this.reading++;
    if (anew) {
      this.seen.clear();
      this.segments = [];
      this.roads = [];
      this.lanes = [];
      this.sides = [];
    }
    this.take(read, "streets", "edges", this.segments, (p) => (p?.c ? { c: String(p.c) } : {}));
    this.take(read, "protomaps", "roads", this.roads, roadClass);
    this.take(read, "protomaps", "roads", this.lanes, laneClass);
    this.take(read, "protomaps", "roads", this.sides, sideClass);
  }

  private take(
    read: Box,
    source: string,
    sourceLayer: string,
    to: Segment[],
    kind: (p: Record<string, unknown> | null) => { c?: string } | null,
  ): void {
    if (!this.map.getSource(source)) return;
    for (const f of this.map.querySourceFeatures(source, { sourceLayer })) {
      const of = kind(f.properties);
      if (!of) continue;
      const g = f.geometry;
      const lines =
        g.type === "LineString"
          ? [g.coordinates]
          : g.type === "MultiLineString"
            ? g.coordinates
            : [];
      for (const line of lines as [number, number][][]) {
        const around = boxOf(line);
        if (!meets(around, read)) continue;
        const key = `${source} ${line[0]} ${line.at(-1)} ${line.length}`;
        if (this.seen.has(key)) continue;
        this.seen.add(key);
        to.push({ line, box: around, ...of });
      }
    }
  }

  /** The map at rest: MapLibre gives the tiles in view alone, and one it kept comes back without a
   * word. What the last reading at rest did not have in view (a draft taken up from afar, a field
   * wider than the screen) is read now; the tiles of another level, or those read on the way with
   * the level left still among them, take the place of what was read. */
  private rest = (): void => {
    this.rested = this.view();
    const { read } = this;
    if (!read || !this.fields.length) return;
    const view = viewOf(this.map);
    if (!shows(view, read)) return;
    const part: Box = [
      Math.max(read[0], view.box[0]),
      Math.max(read[1], view.box[1]),
      Math.min(read[2], view.box[2]),
      Math.min(read[3], view.box[3]),
    ];
    const level = this.tileLevel();
    const same = this.part && level === this.level;
    const was = this.part;
    if (
      same &&
      was &&
      !this.unsure &&
      (String(was.corners) === String(view.corners) || holds(was, part))
    )
      return;
    this.part = view;
    this.level = level;
    this.gather(read, !same);
    this.drawAll(this.fields);
    this.told();
  };

  /** Tiles that came since: their segments are read, and what is drawn drawn again. */
  private tiles = (e: MapSourceDataEvent): void => {
    if (e.sourceId !== "streets" && !(e.sourceId === "protomaps" && (this.leans || this.unsure)))
      return;
    if (!(e as { tile?: unknown }).tile) return;
    // Not at each tile, nor only after the last one: they come for a second and more.
    if (this.late) return;
    this.late = window.setTimeout(() => {
      this.late = 0;
      if (!this.fields.length) return;
      this.read = null;
      this.drawAll(this.fields);
      this.told();
    }, 60);
  };
}
