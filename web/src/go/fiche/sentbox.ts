// Where the after-send box goes around its camera (aftersend.ts).
import { type Box, overflow } from "../../reachlabels.ts";

/** Around the camera: the frame of its sticker, a gap. */
const BESIDE = 48;
const UNDER = 44;
/** Kept between the box and what it slides past. */
const GAP = 6;
/** Where the box goes, from the camera at `camera` (map's CSS px): beside it on a wide screen,
 * under it on a phone (G-Ajoutee), else the first of the other sides where it is seen whole; where
 * a button is in the way on every side, it slides past it, as little as it must (its points, on
 * its right, are what it is there to say). The least covered place when none is clear. */
export function boxAt(
  camera: { x: number; y: number },
  [w, h]: [number, number],
  room: Box,
  obstacles: Box[],
  phone: boolean,
): { left: number; top: number } {
  // Along a side: its own place, or just clear of an obstacle, always in the room; how far it slid.
  const slides = (at: number, size: number, lo: number, hi: number, edges: [number, number][]) => {
    const kept = (v: number) => Math.min(Math.max(v, lo), Math.max(lo, hi - size));
    const own = kept(at);
    return [own, ...edges.flatMap(([a, b]) => [a - GAP - size, b + GAP]).map(kept)].map((to) => ({
      to,
      by: Math.abs(to - own),
    }));
  };
  // Left and right of the camera at its height, under and over it on its middle.
  const { left, right, top, bottom } = room;
  const down = obstacles.map((o): [number, number] => [o.top, o.bottom]);
  const over = obstacles.map((o): [number, number] => [o.left, o.right]);
  const beside = [camera.x + BESIDE, camera.x - BESIDE - w].flatMap((x) =>
    slides(camera.y - 34, h, top, bottom, down).map(({ to, by }) => ({ left: x, top: to, by })),
  );
  const across = [camera.y + UNDER, camera.y - UNDER - h].flatMap((y) =>
    slides(camera.x - w / 2, w, left, right, over).map(({ to, by }) => ({ left: to, top: y, by })),
  );
  const places = (phone ? [...across, ...beside] : [...beside, ...across]).map((p) => ({
    ...p,
    out: overflow(
      { left: p.left, top: p.top, right: p.left + w, bottom: p.top + h },
      room,
      obstacles,
    ),
  }));
  const at = places.reduce((best, p) =>
    p.out < best.out || (p.out === best.out && p.by < best.by) ? p : best,
  );
  return { left: at.left - camera.x, top: at.top - camera.y };
}
