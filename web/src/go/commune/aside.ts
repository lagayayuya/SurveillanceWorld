// How an open area steps aside from what stands over the map (framing.ts), pure
// (tests/go-framing.test.ts).
export type Box = { left: number; top: number; right: number; bottom: number };

/** What an area gives up to come out from under the legend or a button: a move of 3.5 % of the free
 * part (4 % is seen as off the middle), a size down to 75.5 % of it. */
const SHIFT_MAX = 0.035;
const FILL_MIN = 0.755;
/** The part of the area hidden weighs ten times the size lost: the legend, half the map wide, is
 * worth stepping back for; the last pixels of a corner are not. */
const HIDDEN_WEIGHT = 10;
/** Under a wide box still (the legend, in a window 720 px high: more than half the map's width, a
 * fifth of its height), an area goes up further, towards the middle of what is left above it: 12 % of
 * the free part at most. */
const WIDE = 0.4;
const RISE_MAX = 0.12;
/** And where that leaves its south behind still (a laptop's window 660 px high, a long name on two
 * lines of the legend), smaller: whole and further off reads better than cut. */
const FILL_LOW = 0.62;
/** The ground left between such an area and the bar. */
const HEADROOM = 16;
/** Room between the area's edge and what it avoids. */
const GAP = 6;

/** What stands at the foot of the map as the phone's sheet leaves it: the sheet lifts it a frame or
 * two after the area opens, when its framing is already worked out. `bottom`: the free part's. */
export function risen(o: Box, bottom: number): Box {
  const up = Math.max(0, o.bottom - (bottom - FOOT));
  return { ...o, top: o.top - up, bottom: o.bottom - up };
}
/** The blank under the legend's button, over the credit. */
const FOOT = 12;

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** How an area `w` × `h` centred in `free` steps aside from the `obstacles`: the factor on its size
 * and the move of its middle, in pixels. */
export function aside(
  w: number,
  h: number,
  free: Box,
  obstacles: readonly Box[],
): { scale: number; dx: number; dy: number } {
  const [W, H] = [free.right - free.left, free.bottom - free.top];
  const [cx, cy] = [(free.left + free.right) / 2, (free.top + free.bottom) / 2];
  const fill = Math.max(w / W, h / H);
  const around = obstacles.map((o) => ({
    left: o.left - GAP,
    top: o.top - GAP,
    right: o.right + GAP,
    bottom: o.bottom + GAP,
  }));
  const at = (scale: number, dx: number, dy: number): Box => ({
    left: cx + dx - (w * scale) / 2,
    right: cx + dx + (w * scale) / 2,
    top: cy + dy - (h * scale) / 2,
    bottom: cy + dy + (h * scale) / 2,
  });
  let best = { scale: 1, dx: 0, dy: 0 };
  let least = Number.POSITIVE_INFINITY;
  const steps = [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1].map((s) => s * SHIFT_MAX);
  const search = (ups: readonly number[], fillMin: number) => {
    for (let scale = 1; scale >= Math.min(1, fillMin / fill); scale -= 0.01)
      for (const x of steps)
        for (const y of ups) {
          const [dx, dy] = [x * W, y * H];
          const box = at(scale, dx, dy);
          if (y < -SHIFT_MAX && box.top < free.top + HEADROOM) continue;
          const hidden = around.reduce((sum, o) => sum + overlap(box, o), 0) / (w * h * scale ** 2);
          const cost = HIDDEN_WEIGHT * hidden + (1 - scale) + Math.abs(x) + Math.abs(y);
          if (cost < least - 1e-9) {
            least = cost;
            best = { scale, dx, dy };
          }
        }
  };
  search(steps, FILL_MIN);
  const wide = obstacles.filter((o) => o.right - o.left > WIDE * W);
  // A pixel or two of its line's width aside.
  const behind = () => {
    const placed = at(best.scale, best.dx, best.dy);
    return wide.some((o) => overlap(placed, { ...o, top: o.top + 2 }) > 0);
  };
  const ups: number[] = [];
  for (let up = SHIFT_MAX + 0.005; up <= RISE_MAX; up += 0.005) ups.push(-up);
  if (behind()) search(ups, FILL_MIN);
  if (behind()) search(ups, FILL_LOW);
  return best;
}
