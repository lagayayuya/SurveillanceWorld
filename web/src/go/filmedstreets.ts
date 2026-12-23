// The streets in a field the build did not have (filmed.ts): a camera being moved or modified, or
// changed since the build. Drawn as the open camera's own streets are (layers.ts focus-streets:
// this layer is that one's twin on a source of its own), from the segments the tiles carry.
import type {
  GeoJSONSource,
  LayerSpecification,
  MapSourceDataEvent,
  Map as MlMap,
} from "maplibre-gl";
import { type Box, boxOf, filmedParts, meets, type Pieces } from "./filmed.ts";

const STREETS = "focus-streets";
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
/** Segments are read this far around the field, so that a camera moved a little needs no other
 * reading (some 90 m). */
const AROUND: [number, number] = [0.0012, 0.0008];

type Segment = { line: [number, number][]; box: Box; c?: string };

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

export class FilmedStreets {
  private segments: Segment[] = [];
  private read: Box | null = null;
  private pieces: Pieces = [];
  private drawn = "";
  private late = 0;

  constructor(
    private map: MlMap,
    /** Its source and its layer. */
    readonly id: string,
  ) {
    if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY, tolerance: 0 });
    const own = map.getStyle().layers.find((l) => l.id === STREETS);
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
      map.addLayer({ ...like, id, source: id, paint } as LayerSpecification, STREETS);
    }
    map.on("sourcedata", this.tiles);
  }

  remove(): void {
    clearTimeout(this.late);
    this.map.off("sourcedata", this.tiles);
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    if (this.map.getSource(this.id)) this.map.removeSource(this.id);
  }

  /** The streets inside `pieces` (none: nothing drawn). */
  draw(pieces: Pieces): void {
    this.pieces = pieces;
    const features = pieces.length ? this.inside(pieces) : [];
    const said = JSON.stringify(features);
    if (said === this.drawn) return;
    this.drawn = said;
    (this.map.getSource(this.id) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features,
    });
  }

  private inside(pieces: Pieces): GeoJSON.Feature[] {
    const box = boxOf(pieces.flatMap((rings) => rings[0]));
    this.near(box);
    return this.segments
      .filter((s) => meets(s.box, box))
      .flatMap((s) =>
        filmedParts(s.line, pieces).map(
          (coordinates): GeoJSON.Feature => ({
            type: "Feature",
            geometry: { type: "LineString", coordinates },
            properties: s.c ? { c: s.c } : {},
          }),
        ),
      );
  }

  /** The segments around `box`, read from the tiles once (they are decoded one by one). */
  private near(box: Box): void {
    const r = this.read;
    if (r && r[0] <= box[0] && r[1] <= box[1] && r[2] >= box[2] && r[3] >= box[3]) return;
    const read: Box = [
      box[0] - AROUND[0],
      box[1] - AROUND[1],
      box[2] + AROUND[0],
      box[3] + AROUND[1],
    ];
    const seen = new Set<string>();
    this.segments = [];
    for (const f of this.map.querySourceFeatures("streets", { sourceLayer: "edges" })) {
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
        const key = `${line[0]} ${line.at(-1)} ${line.length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = f.properties?.c;
        this.segments.push({ line, box: around, ...(c ? { c: String(c) } : {}) });
      }
    }
    this.read = read;
  }

  /** Tiles that came since: their segments are read, and what is drawn drawn again. */
  private tiles = (e: MapSourceDataEvent): void => {
    if (e.sourceId !== "streets" || !(e as { tile?: unknown }).tile) return;
    clearTimeout(this.late);
    this.late = window.setTimeout(() => {
      this.read = null;
      if (this.pieces.length) this.draw(this.pieces);
    }, 120);
  };
}
