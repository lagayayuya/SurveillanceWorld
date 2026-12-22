// Where the after-send box goes around its camera (aftersend.ts).
import { type Box, overflow } from "../../reachlabels.ts";

/** Around the camera: the frame of its sticker, a gap. */
const BESIDE = 48;
const UNDER = 44;
/** Where the box goes, from the camera at `camera` (map's CSS px): beside it on a wide screen,
 * under it on a phone (G-Ajoutee), else the first of the other sides where it is seen whole, slid
 * along that side as needed; the least covered when none is. */
export function boxAt(
  camera: { x: number; y: number },
  [w, h]: [number, number],
  room: Box,
  obstacles: Box[],
  phone: boolean,
): { left: number; top: number } {
  const slide = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  // Left and right of the camera at its height, under and over it on its middle.
  const y = slide(camera.y - 34, room.top, room.bottom - h) - camera.y;
  const x = slide(camera.x - w / 2, room.left, room.right - w) - camera.x;
  const beside = [
    { left: BESIDE, top: y },
    { left: -BESIDE - w, top: y },
  ];
  const across = [
    { left: x, top: UNDER },
    { left: x, top: -UNDER - h },
  ];
  const cost = (p: { left: number; top: number }) => {
    const [left, top] = [camera.x + p.left, camera.y + p.top];
    return overflow({ left, top, right: left + w, bottom: top + h }, room, obstacles);
  };
  const places = phone ? [...across, ...beside] : [...beside, ...across];
  return places.reduce((best, p) => (cost(p) < cost(best) ? p : best));
}
