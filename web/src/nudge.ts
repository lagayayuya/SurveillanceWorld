// The shortest move that brings a point of the map into the part the panels leave free
// (main.ts freePadding): a tapped camera's pictogram, the focused camera's marker below the
// street level. Pure, so that it is tested without a map.

import type { Over } from "./fieldframe.ts";

/** Space the panels take on each side of the map, in CSS px (MapLibre's PaddingOptions). */
export type Padding = { top: number; bottom: number; left: number; right: number };

/** How far a point must move for a disc of radius `r` around it to lie wholly in the part `pad`
 * leaves of a map of `width` x `height`: [dx, dy], [0, 0] when it does; as near as it can, in its
 * middle, when that part is smaller than the disc. */
export function inward(
  at: { x: number; y: number },
  width: number,
  height: number,
  pad: Padding,
  r: number,
): [number, number] {
  const by = (v: number, from: number, to: number) => {
    const [a, b] = from + r > to - r ? [(from + to) / 2, (from + to) / 2] : [from + r, to - r];
    return v < a ? a - v : v > b ? b - v : 0;
  };
  return [by(at.x, pad.left, width - pad.right), by(at.y, pad.top, height - pad.bottom)];
}

/** How far the point `at` (CSS px in a map of `width` x `height`) must move on the screen
 * for a disc of radius `r` around it to lie wholly in the free part `pad` leaves: [dx, dy],
 * or null when it already does, when the point is off the screen (the user moved away from
 * it), or when the free part is smaller than the disc. Where it then lies under one of `boxes`
 * (the buttons over the map), out of it by the shortest way. The map's content moves by it
 * (MapLibre's panBy takes its opposite). */
export function nudge(
  at: { x: number; y: number },
  width: number,
  height: number,
  pad: Padding,
  r: number,
  boxes: readonly Over[] = [],
): [number, number] | null {
  if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) return null;
  if (width - pad.left - pad.right < 2 * r || height - pad.top - pad.bottom < 2 * r) return null;
  const [dx, dy] = inward(at, width, height, pad, r);
  const under = (x: number, y: number) =>
    boxes.find((b) => x + r > b.left && x - r < b.right && y + r > b.top && y - r < b.bottom);
  const [x, y] = [at.x + dx, at.y + dy];
  const box = under(x, y);
  if (!box) return dx || dy ? [dx, dy] : null;
  const ways = [
    [x, box.top - r],
    [box.left - r, y],
    [x, box.bottom + r],
    [box.right + r, y],
  ]
    .filter(([a, b]) => {
      const [more, down] = inward({ x: a, y: b }, width, height, pad, r);
      return !more && !down && !under(a, b);
    })
    .map(([a, b]): [number, number] => [a - at.x, b - at.y])
    .sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  return ways[0] ?? (dx || dy ? [dx, dy] : null);
}

/** A camera touched on a phone: how far the point `at` moves ([dx, dy]) for it to stand in the
 * middle of the free part, off the `boxes` over it, and the scale (1: kept) at which its field,
 * that reaches `field` px from it on each side, is whole there. Null: it is there already, or there
 * is no room for its disc. */
export function middle(
  at: { x: number; y: number },
  field: { x: number; y: number },
  width: number,
  height: number,
  pad: Padding,
  r: number,
  boxes: readonly Over[] = [],
): { by: [number, number]; scale: number } | null {
  const [w, h] = [width - pad.left - pad.right, height - pad.top - pad.bottom];
  if (w < 2 * r || h < 2 * r) return null;
  const mid = { x: pad.left + w / 2, y: pad.top + h / 2 };
  const [ox, oy] = nudge(mid, width, height, pad, r, boxes) ?? [0, 0];
  const fits = Math.min(1, w / 2 / Math.max(field.x, r), h / 2 / Math.max(field.y, r));
  // A hair over the edge is no reason to change the zoom.
  const scale = fits > 0.95 ? 1 : fits;
  const by: [number, number] = [mid.x + ox - at.x, mid.y + oy - at.y];
  return scale === 1 && Math.hypot(...by) < 1 ? null : { by, scale };
}
