// Which areas have their colour: all of those the filters keep (filters.ts), but the open commune,
// whose streets show in its place, and, below the communes' own zoom, the open département's alone.
// The two meet in one expression per layer, whoever changes last. MapLibre reads the tiles of
// « admin » again for it, once: the open commune's outline (go/commune/mapside.ts) asks for the same.
import type { FilterSpecification, Map as MlMap } from "maplibre-gl";
import { FAR_LAYER } from "./layers.ts";

const COLOURS = ["communes", "communes-none", FAR_LAYER];
const NEAR = ["near", "near-none"];

const kept = new Map<string, FilterSpecification>();
/** The open commune's codes (a city's: its arrondissements'). */
let bare: readonly string[] = [];
/** The open département's. */
let only: string | null = null;

function composed(id: string, filter: FilterSpecification): FilterSpecification {
  if (bare.length && COLOURS.includes(id))
    return [
      "all",
      filter,
      ["!", ["in", ["get", "c"], ["literal", [...bare]]]],
    ] as FilterSpecification;
  if (only !== null && NEAR.includes(id))
    return [
      "all",
      filter,
      ["==", ["slice", ["get", "c"], 0, only.length], only],
    ] as FilterSpecification;
  return filter;
}

/** The filters' own choice for the layer `id`. */
export function setAreaFilter(map: MlMap, id: string, filter: FilterSpecification): void {
  kept.set(id, filter);
  map.setFilter(id, composed(id, filter));
}

function again(map: MlMap, ids: readonly string[]): void {
  for (const id of ids) {
    if (!map.getLayer(id)) continue;
    const own = kept.get(id) ?? (map.getFilter(id) as FilterSpecification | undefined);
    if (own) setAreaFilter(map, id, own);
  }
}

/** The communes `codes` without their colour (none: every commune has its own). */
export function uncolour(map: MlMap, codes: readonly string[]): void {
  if (codes.join() === bare.join()) return;
  // Kept as the filters left them, before the first change.
  if (!bare.length) for (const id of COLOURS) remember(map, id);
  bare = codes;
  again(map, COLOURS);
}

/** Below the communes' own zoom, those of the département `dep` alone. */
export function nearOnly(map: MlMap, dep: string): void {
  if (dep === only) return;
  if (only === null) for (const id of NEAR) remember(map, id);
  only = dep;
  again(map, NEAR);
}

function remember(map: MlMap, id: string): void {
  const now = kept.has(id) ? undefined : map.getLayer(id) && map.getFilter(id);
  if (now) kept.set(id, now as FilterSpecification);
}
