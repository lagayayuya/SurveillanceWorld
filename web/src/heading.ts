// Where a zoom under way is going (prefetch.ts): the level it will reach a moment from now and the
// part of the map it will show, from its last frames alone. A wheel's zoom crosses two levels in
// half a second: MapLibre asks for each level's tiles as it comes to it, drops those of the one
// passed, and asks for the last ones only at the end.

export type Frame = { t: number; zoom: number; lng: number; lat: number };
export type View = [west: number, south: number, east: number, north: number];

/** How far ahead of the last frame it looks, in ms (at 400, the first streets on a phone over 4G came
 * 0.4 s later; 2026-12-22). */
export const AHEAD_MS = 600;
/** The frames the speed is read on, in ms. */
const WINDOW_MS = 150;

const mercX = (lng: number) => (lng + 180) / 360;
const mercY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
const toLng = (x: number) => x * 360 - 180;
const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** The frames worth keeping once `frame` is there. */
export function recent(frames: Frame[], frame: Frame): Frame[] {
  return [...frames.filter((f) => frame.t - f.t <= WINDOW_MS && f.t < frame.t), frame];
}

/** The zoom reached AHEAD_MS after the last of `frames`, and the view there, `size` CSS px large;
 * null while the map does not zoom in. */
export function heading(
  frames: Frame[],
  [width, height]: [number, number],
  max = 24,
): { zoom: number; view: View } | null {
  const a = frames[0];
  const b = frames.at(-1);
  if (!a || !b || b.t - a.t < 30) return null;
  const speed = (b.zoom - a.zoom) / (b.t - a.t);
  if (speed <= 0.0005) return null;
  const zoom = Math.min(max, b.zoom + speed * AHEAD_MS);
  // The point the zoom turns around (the cursor, between the fingers) stays where it is.
  const [ax, ay, bx, by] = [mercX(a.lng), mercY(a.lat), mercX(b.lng), mercY(b.lat)];
  const k = 2 ** (a.zoom - b.zoom);
  const [halfX, halfY] = [width, height].map((px) => px / 2 / (512 * 2 ** b.zoom));
  const within = (f: number, c: number, half: number) => Math.min(c + half, Math.max(c - half, f));
  const fx = within((bx - ax * k) / (1 - k), bx, halfX);
  const fy = within((by - ay * k) / (1 - k), by, halfY);
  const s = 2 ** (b.zoom - zoom);
  const [x, y] = [fx + (bx - fx) * s, fy + (by - fy) * s];
  return {
    zoom,
    view: [toLng(x - halfX * s), toLat(y + halfY * s), toLng(x + halfX * s), toLat(y - halfY * s)],
  };
}
