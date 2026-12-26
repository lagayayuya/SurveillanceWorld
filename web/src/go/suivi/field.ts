// What the suivi draws of a camera's field (GET /api/camera's bands: three levels, two estimates).
import type { Bands } from "./carte.ts";

/** The level drawn, « reconnaît » of the public map's opening estimate (rules/optics.yaml
 * opening_estimate): the direction and the walls read at the scale where two cameras 3 m apart
 * do too; « détecte » would cover the frame. */
const LEVEL = 2;
const ESTIMATE = 1;

export const shown = (b: Bands | undefined): GeoJSON.Feature[] =>
  (b?.features ?? []).filter((f) => f.properties?.lv === LEVEL && f.properties?.b === ESTIMATE);

/** A geometry's rings, whatever its kind. */
export function rings(g: GeoJSON.Geometry): GeoJSON.Position[][] {
  if (g.type === "Polygon") return g.coordinates;
  if (g.type === "MultiPolygon") return g.coordinates.flat();
  return [];
}
