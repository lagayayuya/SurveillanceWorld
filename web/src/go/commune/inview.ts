// Is a territory still on the map? (✕ on what was opened over its panel brings the panel back only
// then: go/router.ts.) Read from what the map draws where its tiles are in, else from the shape kept
// when its panel was there, else from its frame. Pure but for `areaInView`: tests/go-inview.test.ts.
import type { Map as MlMap } from "maplibre-gl";
import { parentCommune } from "../../arrondissements.ts";
import { COMMUNES_MIN, COUNT_MAX } from "../../layers.ts";
import type { Extent } from "../router.ts";
import { depOf } from "./model.ts";

type Ring = [number, number][];
/** A territory's polygons, cut by its tiles: each its outer ring, then its holes. */
export type Shape = Ring[][];

const inside = ([x, y]: [number, number], ring: Ring): boolean => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
};

export const boxesMeet = (a: Extent, b: Extent): boolean =>
  a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Points looked at across the view, on each side. */
const GRID = 8;

/** Does `shape` show in `view`: one of its corners is in it, or it covers a part of it. */
export function shapeMeets(shape: Shape, view: Extent): boolean {
  const [w, s, e, n] = view;
  for (const [outer] of shape)
    for (const [x, y] of outer) if (x >= w && x <= e && y >= s && y <= n) return true;
  for (let i = 0; i <= GRID; i++)
    for (let j = 0; j <= GRID; j++) {
      const p: [number, number] = [w + ((e - w) * i) / GRID, s + ((n - s) * j) / GRID];
      if (shape.some((rings) => rings.reduce((odd, r) => odd !== inside(p, r), false))) return true;
    }
  return false;
}

/** Is `area` a commune's code or one of its city's arrondissements' (a département's: `dep`)? */
export const isPart = (area: string, code: string, dep: boolean): boolean =>
  dep ? area === code || depOf(area) === code : area === code || parentCommune(area) === code;

/** Does `shape` reach the four sides of `at`, a twentieth of its size aside? */
export function spans(shape: Shape, [w, s, e, n]: Extent): boolean {
  const all = shape.flatMap(([outer]) => outer);
  const [dx, dy] = [(e - w) / 20, (n - s) / 20];
  return (
    all.some(([x]) => x <= w + dx) &&
    all.some(([x]) => x >= e - dx) &&
    all.some(([, y]) => y <= s + dy) &&
    all.some(([, y]) => y >= n - dy)
  );
}

const shapes = new Map<string, Shape>();
/** The areas whose shapes are kept, the last opened. */
const KEPT = 12;

/** The shape of the open area as the map has it now, for when its panel is gone; not a part of it,
 * the rest off the view: it has to reach its frame `at`. */
export function keepShape(map: MlMap, code: string, dep: boolean, at: Extent): void {
  const shape: Shape = map
    .querySourceFeatures(dep ? "admin-deps" : "admin", {
      sourceLayer: dep ? "departements" : "communes",
    })
    .filter((f) =>
      dep ? String(f.properties.c) === code : isPart(String(f.properties.c), code, dep),
    )
    .flatMap(({ geometry: g }) =>
      g.type === "Polygon"
        ? [g.coordinates as Ring[]]
        : g.type === "MultiPolygon"
          ? (g.coordinates as Shape)
          : [],
    );
  if (!spans(shape, at)) return;
  shapes.delete(code);
  shapes.set(code, shape);
  for (const old of shapes.keys()) {
    if (shapes.size <= KEPT) break;
    shapes.delete(old);
  }
}

/** Does the area `code` show in the part of the map between those screen corners? `at`: its frame,
 * when known. Neither tiles, shape nor frame to tell: it does. */
export function areaInView(
  map: MlMap,
  code: string,
  dep: boolean,
  [left, top, right, bottom]: [number, number, number, number],
  at: Extent | null,
): boolean {
  const [nw, se] = [map.unproject([left, top]), map.unproject([right, bottom])];
  const view: Extent = [nw.lng, se.lat, se.lng, nw.lat];
  if (at && !boxesMeet(at, view)) return false;
  const zoom = map.getZoom();
  if (
    zoom >= COMMUNES_MIN &&
    zoom < COUNT_MAX &&
    map.getLayer("communes-count") &&
    map.isSourceLoaded("admin")
  )
    return map
      .queryRenderedFeatures(
        [
          [left, top],
          [right, bottom],
        ],
        { layers: ["communes-count"] },
      )
      .some((f) => isPart(String(f.properties.c), code, dep));
  const shape = shapes.get(code);
  return shape ? shapeMeets(shape, view) : true;
}
