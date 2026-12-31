// Where the camera held can be on the map, in its CSS pixels (carte.ts): what it takes around its
// point on the ground, the part of the map left free, the buttons that float over it.
import { type Box, overflow } from "../../reachlabels.ts";

type Point = { x: number; y: number };
/** What the camera held takes over its point on the ground, under it and on each side. */
export type Reach = { over: number; under: number; side: number };

/** Kept between it and a button. */
const GAP = 6;
/** The hand this close to the room's edge, still inside it: the map starts to come along; as far
 * past it, it goes at its fastest (px, px/s). */
const EDGE = 36;
const FASTEST = 280;

/** The points of the ground where the camera is wholly in `free`. */
export const roomFor = (free: Box, r: Reach): Box => ({
  left: free.left + r.side,
  right: free.right - r.side,
  top: free.top + r.over,
  bottom: free.bottom - r.under,
});

/** `p` brought back into `room`. */
export function into(p: Point, room: Box): Point {
  const kept = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  return { x: kept(p.x, room.left, room.right), y: kept(p.y, room.top, room.bottom) };
}

/** The nearest place to `p` where the camera is seen whole: in `room`, under none of `obstacles`;
 * the least covered when there is none. */
export function clearOf(p: Point, r: Reach, room: Box, obstacles: Box[]): Point {
  const covered = (q: Point) =>
    overflow(
      { left: q.x - r.side, right: q.x + r.side, top: q.y - r.over, bottom: q.y + r.under },
      { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 },
      obstacles,
    );
  const xs = obstacles.flatMap((o) => [o.left - GAP - r.side, o.right + GAP + r.side]);
  const ys = obstacles.flatMap((o) => [o.top - GAP - r.under, o.bottom + GAP + r.over]);
  return [p.x, ...xs]
    .flatMap((x) => [p.y, ...ys].map((y) => into({ x, y }, room)))
    .map((at) => ({ at, out: covered(at), by: Math.hypot(at.x - p.x, at.y - p.y) }))
    .reduce((best, c) => (c.out < best.out || (c.out === best.out && c.by < best.by) ? c : best))
    .at;
}

/** How fast the map comes along under the hand that carries the camera to `p` from `from` (px/s):
 * faster the farther past the edge it goes towards; not at all where it only stands. */
export function drift(p: Point, from: Point, room: Box): [number, number] {
  const along = (v: number, start: number, a: number, b: number) => {
    const speed = (past: number) => FASTEST * Math.min(1, Math.max(0, past / (2 * EDGE))) ** 2;
    if (v < start) return -speed(a + EDGE - v);
    if (v > start) return speed(v - b + EDGE);
    return 0;
  };
  return [
    along(p.x, from.x, room.left, room.right) || 0,
    along(p.y, from.y, room.top, room.bottom) || 0,
  ];
}

/** What the open camera takes around its point (px): its frame; moved, its word under it too. */
export const FRAME: Reach = { side: 36, over: 36, under: 36 };
const MOVED: Reach = { side: 60, over: 40, under: 66 };
const NOWHERE: Box = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 };

/** How far the map goes (px) for the camera at `to` to be seen whole in `free`, under none of
 * `obstacles`, the place it leaves (`from`) with it where both have room. */
export function stepIn(
  to: Point,
  from: Point | null,
  free: Box,
  obstacles: Box[],
): [number, number] {
  const alone = from ? MOVED : FRAME;
  const it = { at: to, reach: alone };
  const both = from && {
    at: { x: (to.x + from.x) / 2, y: to.y },
    reach: {
      side: Math.abs(to.x - from.x) / 2 + alone.side,
      over: Math.max(0, to.y - from.y) + alone.over,
      under: Math.max(0, from.y - to.y) + alone.under,
    },
  };
  for (const { at, reach: r } of both ? [both, it] : [it]) {
    const room = roomFor(free, r);
    const fits = room.left <= room.right && room.top <= room.bottom;
    const q = clearOf(at, r, room, obstacles);
    const box = {
      left: q.x - r.side,
      right: q.x + r.side,
      top: q.y - r.over,
      bottom: q.y + r.under,
    };
    if (r === alone || (fits && !overflow(box, NOWHERE, obstacles)))
      return [at.x - q.x, at.y - q.y];
  }
  return [0, 0];
}

/** How far the map goes (px) for the camera at `at` to stand in the middle of `free`, beside a button
 * that lies there; not at all where it is already seen whole, nor where there is no strip. */
export function toMiddle(at: Point, free: Box, obstacles: Box[]): [number, number] {
  if (free.bottom <= free.top || free.right <= free.left) return [0, 0];
  const middle = { x: (free.left + free.right) / 2, y: (free.top + free.bottom) / 2 };
  const room = roomFor(free, FRAME);
  // A strip lower than its frame: its middle, whatever lies over it.
  if (room.top > room.bottom || room.left > room.right) return [at.x - middle.x, at.y - middle.y];
  const seen = clearOf(at, FRAME, room, obstacles);
  if (Math.hypot(seen.x - at.x, seen.y - at.y) < 0.5) return [0, 0];
  const to = clearOf(middle, FRAME, room, obstacles);
  return [at.x - to.x, at.y - to.y];
}

/** Kept between the target and its bearing's tag, and half the camera's own frame (carte.css .mk7). */
const BESIDE = 22;
const CAMERA = 31;

/** Where the bearing's tag stands (its top left corner): beside the target, on the side away from
 * the camera; where the map leaves no room there, over or under both; never on the camera. */
export function tagSpot(
  target: Point,
  camera: Point | null,
  { w, h }: { w: number; h: number },
  free: Box,
): Point & { side: "left" | "right" | "over" | "under" } {
  const middle = target.y - h / 2;
  const right = { x: target.x + BESIDE, y: middle, side: "right" } as const;
  const left = { x: target.x - BESIDE - w, y: middle, side: "left" } as const;
  const x = Math.max(free.left, Math.min(free.right - w, target.x - w / 2));
  const c = camera ?? target;
  const past = camera ? CAMERA + 4 : 0;
  const under = { x, y: Math.max(target.y + BESIDE, c.y + past), side: "under" } as const;
  const over = { x, y: Math.min(target.y - BESIDE, c.y - past) - h, side: "over" } as const;
  const beside = c.x <= target.x ? [right, left] : [left, right];
  const along = c.y <= target.y ? [under, over] : [over, under];
  const clear = (s: Point) =>
    s.x >= free.left && s.x + w <= free.right && s.y >= free.top && s.y + h <= free.bottom;
  const covers = (s: Point) =>
    camera !== null &&
    s.x < camera.x + CAMERA &&
    s.x + w > camera.x - CAMERA &&
    s.y < camera.y + CAMERA &&
    s.y + h > camera.y - CAMERA;
  const all = [beside[0], ...along, beside[1]];
  return all.find((s) => clear(s) && !covers(s)) ?? all.find((s) => !covers(s)) ?? beside[0];
}
