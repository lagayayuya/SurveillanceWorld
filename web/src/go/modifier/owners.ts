// The operators' names proposed to who asks nothing of the API (a visitor, a phone without network):
// those POST /api/operators lists (operators.json, written from rules/operators.yaml by
// `lacarte-jeu fields-json`: no other is taken as a listed name), the ones around read on the map's
// own cameras. No private person's name is among them.
import type { Map as MlMap } from "maplibre-gl";
import { metresBetween } from "../../participate/onsite.ts";
import type { Listed, Operators } from "../../participate/questions.ts";
import names from "./operators.json" with { type: "json" };

/** The names around offered at once (rules/questions.yaml operator.list_max). */
const NEAR = 6;
const listed = (["public", "business"] as const).flatMap((c) =>
  names[c].map((name): Listed => ({ name, class: c })),
);
const all: Listed[] = [...listed].sort((a, b) => a.name.localeCompare(b.name, "fr"));
const byName = new Map(all.map((n) => [n.name, n]));

type Seen = { at: [number, number]; name: string | undefined };

/** The listed names of the cameras `near_m` around `at`, the nearest kept, in the list's order. */
export function around(cameras: Seen[], at: [number, number]): Listed[] {
  const near = new Map<string, number>();
  for (const c of cameras) {
    if (!c.name || !byName.has(c.name)) continue;
    const m = metresBetween(at, c.at);
    if (m <= names.near_m && m < (near.get(c.name) ?? Number.POSITIVE_INFINITY))
      near.set(c.name, m);
  }
  const kept = new Set(
    [...near]
      .sort((a, b) => a[1] - b[1])
      .slice(0, NEAR)
      .map(([name]) => name),
  );
  return all.filter((n) => kept.has(n.name));
}

/** The names a place is answered with from what the device has. `operators`: the build's
 * (tiles/meta.json), by the number its cameras carry. */
export function ownersAround(map: MlMap, operators: string[], at: [number, number]): Operators {
  const cameras = map
    .querySourceFeatures("detail", { sourceLayer: "cameras" })
    .flatMap((f): Seen[] =>
      f.geometry.type === "Point"
        ? [
            {
              at: f.geometry.coordinates as [number, number],
              name: operators[Number(f.properties?.op ?? -1)],
            },
          ]
        : [],
    );
  return { near: around(cameras, at), all };
}
