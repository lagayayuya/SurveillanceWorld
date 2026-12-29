// What the screen shows of a map that turns. `getBounds()` is the box, north up, around the screen's
// corners: exact while the north is up, up to twice too wide once the map is turned. Good for asking
// (the API, tiles), wrong for saying that a place is seen or that its tiles are there.
import type { LngLatBoundsLike, Map as MlMap } from "maplibre-gl";
import { type Box, boxOf, meets } from "./filmed.ts";

type At = [number, number];
type XY = { x: number; y: number };

/** Is a place of the ground on the screen, whatever covers it there? */
export function onScreen(map: MlMap, at: At): boolean {
  const { x, y } = map.project(at);
  const { clientWidth, clientHeight } = map.getCanvas();
  return x >= 0 && y >= 0 && x <= clientWidth && y <= clientHeight;
}

/** The part of the ground on the screen: its four corners, one after the other. */
export type View = { corners: At[]; box: Box };
export function viewOf(map: MlMap): View {
  const { clientWidth: w, clientHeight: h } = map.getCanvas();
  const corners = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map((p) => map.unproject(p as At).toArray() as At);
  return { corners, box: boxOf(corners) };
}

/** On which side of each of the view's edges `at` lies: all of one sign, inside. */
const sides = ({ corners }: View, [x, y]: At): number[] =>
  corners.map(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % corners.length];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  });
const cornersOf = ([w, s, e, n]: Box): At[] => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
];

/** Is `at` in the view? */
export function has(view: View, at: At): boolean {
  const on = sides(view, at);
  return on.every((v) => v >= 0) || on.every((v) => v <= 0);
}
/** Is `box` in it whole? */
export const holds = (view: View, box: Box): boolean => cornersOf(box).every((at) => has(view, at));
/** Is any of `box` in it? */
export function shows(view: View, box: Box): boolean {
  if (!meets(box, view.box)) return false;
  // The way round the corners go is the same for all the edges: the view's middle says which side is in.
  const inner = sides(view, [(view.box[0] + view.box[2]) / 2, (view.box[1] + view.box[3]) / 2]).map(
    Math.sign,
  );
  const all = cornersOf(box).map((at) => sides(view, at));
  return inner.every((sign, edge) => all.some((on) => on[edge] * sign >= 0));
}

/** `p`, a vector on the screen of a map turned to `from`, once it is turned to `to` (degrees). */
export function turnedTo({ x, y }: XY, from: number, to: number): XY {
  const a = ((from - to) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** The width and the height, north up, of the box around a screen `w` × `h` turned by `bearing`. */
export function spanOf(w: number, h: number, bearing: number): [number, number] {
  const a = (bearing * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
  return [w * cos + h * sin, w * sin + h * cos];
}

export type Around = { left: number; top: number; right: number; bottom: number };
/** The box on the screen around `bounds`, from the place `from`, the map at its zoom and turned to
 * `bearing`. */
export function boxFrom(
  map: MlMap,
  bounds: LngLatBoundsLike & { toArray(): [At, At] },
  from: At,
  bearing: number,
): Around {
  const [[w, s], [e, n]] = bounds.toArray();
  const o = map.project(from);
  const at = cornersOf([w, s, e, n]).map((c) => {
    const p = map.project(c);
    return turnedTo({ x: p.x - o.x, y: p.y - o.y }, map.getBearing(), bearing);
  });
  const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}
