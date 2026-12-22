// The shortest move that brings a point of the map into the part the panels leave free
// (main.ts freePadding): a tapped camera's pictogram, the focused camera's marker below the
// street level. Pure, so that it is tested without a map.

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
 * it), or when the free part is smaller than the disc. The map's content moves by it
 * (MapLibre's panBy takes its opposite). */
export function nudge(
  at: { x: number; y: number },
  width: number,
  height: number,
  pad: Padding,
  r: number,
): [number, number] | null {
  if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) return null;
  if (width - pad.left - pad.right < 2 * r || height - pad.top - pad.bottom < 2 * r) return null;
  const [dx, dy] = inward(at, width, height, pad, r);
  return dx || dy ? [dx, dy] : null;
}
