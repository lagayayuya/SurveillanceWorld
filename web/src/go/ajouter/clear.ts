// Where the point of a new camera goes on a phone's screen for it and the cameras « déjà sur la
// carte ? » lists to stand in the strip of map its window leaves.

export type Box = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };

/** Half a neighbour's frame (ajouter.css .mk7.fr, 52 px) and a margin. */
const MARK = 28;
/** The camera held over its point (modifier/lifted.ts): what it takes around the point. */
const HELD: Box = { left: -36, top: -104, right: 36, bottom: 12 };
/** The point on the ground alone. */
const POINT: Box = { left: -12, top: -12, right: 12, bottom: 12 };

const around = (box: Box, at: Point, scale: number): Box => ({
  left: Math.min(box.left, at.x * scale - MARK),
  top: Math.min(box.top, at.y * scale - MARK),
  right: Math.max(box.right, at.x * scale + MARK),
  bottom: Math.max(box.bottom, at.y * scale + MARK),
});

const fits = (box: Box, free: Box): boolean =>
  box.right - box.left <= free.right - free.left && box.bottom - box.top <= free.bottom - free.top;

const within = (v: number, low: number, high: number): number =>
  Math.min(Math.max(v, low), Math.max(low, high));

/** The point's place on the screen, moved as little as need be, and the scale of the map (1, or
 * less: zoomed out `levels` at most). `cameras`: their offsets from the point, px, nearest first.
 * All of them in `free`, with the camera held over the point; else with the point alone, what is
 * over it going under the bar; where even that does not fit, the point and the nearest. */
export function inStrip(
  point: Point,
  cameras: Point[],
  free: Box,
  levels: number,
): Point & { scale: number } {
  const least = 2 ** -Math.max(0, levels);
  const place = (box: Box, scale: number) => ({
    x: within(point.x, free.left - box.left, free.right - box.right),
    y: within(point.y, free.top - box.top, free.bottom - box.bottom),
    scale,
  });
  for (const own of [HELD, POINT]) {
    const all = (scale: number) => cameras.reduce((box, c) => around(box, c, scale), own);
    let scale = 1;
    while (scale > least && !fits(all(scale), free)) scale = Math.max(least, scale / 1.05);
    if (fits(all(scale), free)) return place(all(scale), scale);
  }
  let box = POINT;
  for (const c of cameras) {
    const wider = around(box, c, least);
    if (fits(wider, free)) box = wider;
  }
  return place(box, least);
}
