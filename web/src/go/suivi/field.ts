// What the suivi draws of a camera's field (GET /api/camera's bands: three levels, two estimates).
import type { Bands } from "./carte.ts";

/** The level drawn, « reconnaît » of the public map's opening estimate (rules/optics.yaml
 * opening_estimate): the direction and the walls read at the scale where two cameras 3 m apart
 * do too; « détecte » would cover the frame. */
const LEVEL = 2;
const ESTIMATE = 1;
/** « détecte »: all a camera has when it recognises nobody (high up, looking far). */
const LEAST = 1;

type Field = Bands | null | undefined;
const at = (b: Field, level: number): GeoJSON.Feature[] =>
  (b?.features ?? []).filter((f) => f.properties?.lv === level && f.properties?.b === ESTIMATE);

/** The level a frame draws its fields at: one for all of them, that a before and an after compare;
 * « détecte » as soon as one of them has no other. */
export const levelOf = (fields: Field[]): number =>
  fields.some((b) => !at(b, LEVEL).length && at(b, LEAST).length) ? LEAST : LEVEL;

/** Whether a camera recognises somebody somewhere: else « détecte » is all it has. */
export const recognises = (b: Field): boolean => at(b, LEVEL).length > 0;

export const shown = (b: Field, level = levelOf([b])): GeoJSON.Feature[] => at(b, level);

/** A geometry's rings, whatever its kind. */
export function rings(g: GeoJSON.Geometry): GeoJSON.Position[][] {
  if (g.type === "Polygon") return g.coordinates;
  if (g.type === "MultiPolygon") return g.coordinates.flat();
  return [];
}
