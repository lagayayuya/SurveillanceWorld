// Focus mode: where each level's reach is written on the focused camera's outlines.
import type { FeatureCollection, Point } from "geojson";
import { LngLatBounds, type Map as MlMap } from "maplibre-gl";
import { squareMetres } from "./go/filmed";
import { cameraBands } from "./go/livelayers";
import { type Box, type LabelRoom, type Level, placeLabels } from "./reachlabels";

export type { LabelRoom } from "./reachlabels";

/** The focused camera: feature id, compact number, position, and what the filters test. */
export type Focus = {
  id: number;
  n: number;
  lngLat: [number, number];
  props: { o: string; k: string; fl: number; op?: number };
};
export const NO_POINTS: FeatureCollection<Point> = { type: "FeatureCollection", features: [] };

/** The other cameras' stickers in view, their mark at the top right with them. */
function otherCameras(map: MlMap, id: number): Box[] {
  const layers = ["cameras", "cameras~live"].filter((l) => map.getLayer(l));
  return map.queryRenderedFeatures({ layers }).flatMap((c) => {
    if (c.id === id || c.geometry.type !== "Point") return [];
    const { x, y } = map.project(c.geometry.coordinates as [number, number]);
    return [{ left: x - 16, right: x + 22, top: y - 22, bottom: y + 14 }];
  });
}

/** One point per displayed level of the focused camera's band for estimate `est`: where its
 * reach `r` (computed by the pipeline from the drawn band) is reached and its label is seen
 * whole (reachlabels.ts). */
export function reachLabelPoints(
  map: MlMap,
  f: Focus,
  est: number,
  room?: LabelRoom,
): FeatureCollection<Point> {
  const [lon0, lat0] = f.lngLat;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110540;
  const byLevel = new Map<number, Level>();
  const bands = cameraBands(map, f.id, [
    "all",
    ["==", ["get", "i"], f.id],
    ["==", ["get", "b"], est],
  ]);
  for (const band of bands) {
    const lv = Number(band.properties.lv);
    const level = byLevel.get(lv) ?? { lv, r: Number(band.properties.r), outline: [] };
    const g = band.geometry;
    const rings =
      g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];
    for (const [lon, lat] of rings.flat()) {
      const dx = (lon - lon0) * kx;
      const dy = (lat - lat0) * ky;
      const { x, y } = map.project([lon, lat]);
      level.outline.push({
        x,
        y,
        d: Math.hypot(dx, dy),
        bearing: (Math.atan2(dx, dy) * 180) / Math.PI - map.getBearing(),
      });
    }
    byLevel.set(lv, level);
  }
  const clear = room && { ...room, cameras: otherCameras(map, f.id) };
  return {
    type: "FeatureCollection",
    features: placeLabels([...byLevel.values()], map.project(f.lngLat), clear).map(
      ({ lv, r, at }) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: map.unproject([at.x, at.y]).toArray() },
        properties: { lv, r },
      }),
    ),
  };
}

/** Bounds of the focused camera's drawn field for estimate `est`, and the camera itself:
 * from the camera's `x<est>` ("west,south,east,north" metres around it, computed by the
 * pipeline from the whole band, tiles.field_extents). Without it (an older build), the
 * loaded pieces of its display-floor band. */
export function fieldBounds(
  map: MlMap,
  f: Focus,
  est: number,
  extent?: string | number | null,
): LngLatBounds {
  const bounds = new LngLatBounds(f.lngLat, f.lngLat);
  const box = String(extent ?? "")
    .split(",")
    .map(Number);
  if (box.length === 4 && box.every(Number.isFinite)) {
    const [lng, lat] = f.lngLat;
    const mLat = 1 / 111_320;
    const mLng = mLat / Math.cos((lat * Math.PI) / 180);
    const [w, s0, e, n] = box;
    return bounds
      .extend([lng + w * mLng, lat + s0 * mLat])
      .extend([lng + e * mLng, lat + n * mLat]);
  }
  const bands = cameraBands(map, f.id, [
    "all",
    ["==", ["get", "i"], f.id],
    ["==", ["get", "b"], est],
    ["==", ["get", "lv"], 1],
  ]);
  for (const band of bands) {
    const g = band.geometry;
    const rings =
      g.type === "Polygon" ? g.coordinates : g.type === "MultiPolygon" ? g.coordinates.flat() : [];
    for (const ring of rings) for (const [lng, lat] of ring) bounds.extend([lng, lat]);
  }
  return bounds;
}

/** The ground the camera's drawn field covers in estimate `est`, in m² (no less: tiles overlap), read
 * from its loaded bands; null while none of them is there. The levels lie one in the other. */
export function drawnArea(map: MlMap, id: number, est: number): number | null {
  const bands = cameraBands(map, id, ["==", ["get", "i"], id]);
  if (!bands.length) return null;
  const byLevel = new Map<number, number>();
  for (const { geometry: g, properties: p } of bands) {
    if (Number(p.b) !== est) continue;
    const of =
      g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    byLevel.set(
      Number(p.lv),
      (byLevel.get(Number(p.lv)) ?? 0) + of.reduce((m2, r) => m2 + squareMetres(r), 0),
    );
  }
  return Math.max(0, ...byLevel.values());
}

/** The camera's reach per estimate and displayed level, read from its loaded bands (`r`,
 * the farthest drawn point): reach[est][lv - 1], NaN when the band is absent. */
export function cameraReaches(map: MlMap, id: number, estimates: number): number[][] {
  const out = Array.from({ length: estimates }, () => [Number.NaN, Number.NaN, Number.NaN]);
  for (const band of cameraBands(map, id, ["==", ["get", "i"], id])) {
    const b = Number(band.properties.b);
    const lv = Number(band.properties.lv);
    if (out[b] && lv >= 1 && lv <= 3) out[b][lv - 1] = Number(band.properties.r);
  }
  return out;
}
