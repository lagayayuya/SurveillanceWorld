// What is under the ground or goes through a building, as the streets are, dashed (basemap.ts applies
// it where the theme sets --map-tunnel-dash, go in light and dark; layers.ts tunnelsOver draws it over
// our streets).
import type { ExpressionSpecification, LayerSpecification } from "maplibre-gl";
import { at, type Curve, curve } from "./streetwidth";

/** A flavour's tunnel layer, its line: `roads_tunnels_<other | minor | link | major | highway>`,
 * the ways through a building among them. */
export const TUNNEL = /^roads_tunnels_(other|minor|link|major|highway)$/;

/** The tunnels and the passages through a building as the streets are, dashed: one line, as wide
 * as the open road of their kind with its edge, without a casing of their own. */
export function tunnels(all: LayerSpecification[], dash: number[]): LayerSpecification[] {
  return all.flatMap((l): LayerSpecification[] => {
    if (/^roads_tunnels_\w+_casing$/.test(l.id)) return [];
    const kind = TUNNEL.exec(l.id)?.[1];
    if (!kind || l.type !== "line") return [l];
    const width = l.paint?.["line-width"];
    const road = curve(width);
    const edge = all.find(
      (x) => x.id === `roads_${kind}_casing_late` || x.id === `roads_${kind}_casing`,
    );
    const side = edge?.type === "line" ? edge.paint?.["line-width"] : 0;
    const paint = {
      ...l.paint,
      "line-dasharray": dash,
      "line-width": road ? edgedWidth(road, side) : width,
    };
    return [{ ...l, paint } as LayerSpecification];
  });
}

/** A road's width with its edge, `side`, on both its sides: two curves of one base add up to a
 * curve of that base between the stops of both. */
function edgedWidth(road: Curve, side: unknown): ExpressionSpecification {
  const edge = curve(side) ?? { base: road.base, stops: [[0, Number(side) || 0]] };
  const zooms = [...new Set([...road.stops, ...edge.stops].map(([z]) => z))].sort((a, b) => a - b);
  return [
    "interpolate",
    ["exponential", road.base],
    ["zoom"],
    ...zooms.flatMap((z) => [z, Math.round((at(road, z) + 2 * at(edge, z)) * 1000) / 1000]),
  ] as unknown as ExpressionSpecification;
}
