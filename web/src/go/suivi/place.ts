// Where the marks of a sheet's map go, in pixels of its frame (carte.ts draws them): two
// stickers that would cover each other move apart, each tied to its point; a field's tag stands
// inside its own field, clear of the stickers. Pure geometry, tried in web/tests/suivi-place.test.ts.

export type XY = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
/** A field on the screen: its rings (a hole is one more ring: the even-odd rule). */
export type Rings = XY[][];

/** A sticker's box (.cm), and what two of them need between their centres. */
export const STICKER = 58;
export const APART = 64;
/** How far a moved sticker stands from its point. */
const REACH = 46;

export const distance = (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y);

export function inside(p: XY, rings: Rings): boolean {
  let odd = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = [ring[i], ring[j]];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
        odd = !odd;
    }
  return odd;
}

const within = (p: XY, frame: Box, by: number): boolean =>
  p.x >= frame.x + by &&
  p.y >= frame.y + by &&
  p.x <= frame.x + frame.w - by &&
  p.y <= frame.y + frame.h - by;
const covers = (b: Box, p: XY, by: number): boolean =>
  p.x > b.x - by && p.x < b.x + b.w + by && p.y > b.y - by && p.y < b.y + b.h + by;

const TURN = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/** Each sticker's offset from its point: none while they do not touch; else the pair of
 * places, around the two points, that keeps them apart, in the frame, off the other's point
 * and, as far as it can, off the fields. `keep`: a corner of the frame already taken. */
export function spread(a: XY, b: XY, frame: Box, fields: Rings[] = [], keep?: Box): [XY, XY] {
  const still = { x: 0, y: 0 };
  if (distance(a, b) >= APART) return [still, still];
  // The natural way out: along the line between them (side by side at the same point).
  const axis = distance(a, b) < 1 ? Math.PI : Math.atan2(a.y - b.y, a.x - b.x);
  const places = (p: XY, other: XY, way: number) =>
    TURN.map((t) => {
      const off = { x: Math.cos(t) * REACH, y: Math.sin(t) * REACH };
      const at = { x: p.x + off.x, y: p.y + off.y };
      const turn = Math.abs(Math.atan2(Math.sin(t - way), Math.cos(t - way)));
      const cost =
        (within(at, frame, STICKER / 2) ? 0 : 400) +
        (keep && covers(keep, at, STICKER / 2) ? 400 : 0) +
        (distance(at, other) < STICKER / 2 + 6 ? 200 : 0) +
        fields.reduce((n, f) => n + (inside(at, f) ? 12 : 0), 0) +
        turn * 4;
      return { off, at, cost };
    });
  let best: { pair: [XY, XY]; cost: number } | null = null;
  for (const i of places(a, b, axis))
    for (const j of places(b, a, axis + Math.PI)) {
      const gap = distance(i.at, j.at);
      const cost = i.cost + j.cost + (gap < APART ? 1000 + (APART - gap) * 10 : 0);
      if (!best || cost < best.cost - 1e-9) best = { pair: [i.off, j.off], cost };
    }
  return best ? best.pair : [still, still];
}

/** Something already on the map, and a tag to place: a centre, half a width, half a height. */
export type Mark = { at: XY; w: number; h: number };

/** Where a field's tag stands: the point of the field deepest inside it, on the frame, clear of
 * the stickers and of the tags already placed (`taken`), and off the other fields when it can.
 * A field too small for it has it at its side; `apart`, one wholly under another too (what was,
 * under what is). Null for a field the frame does not show. `own`:
 * half the tag's width and height. */
export function tagPlace(
  field: Rings,
  frame: Box,
  others: Rings[],
  taken: Mark[],
  own: { w: number; h: number },
  keep?: Box,
  apart = false,
): XY | null {
  const edge = field.flat();
  const [left, right] = [Math.min(...edge.map((p) => p.x)), Math.max(...edge.map((p) => p.x))];
  const [top, foot] = [Math.min(...edge.map((p) => p.y)), Math.max(...edge.map((p) => p.y))];
  const [x0, x1] = [frame.x + own.w + 4, frame.x + frame.w - own.w - 4];
  const [y0, y1] = [frame.y + own.h + 4, frame.y + frame.h - own.h - 4];
  /** How far from everything taken, at most 40; under 2, it would touch. */
  const clear = (p: XY): number =>
    keep && p.x > keep.x - own.w && p.y < keep.y + keep.h + own.h
      ? 0
      : Math.min(
          ...taken.map((t) =>
            Math.max(Math.abs(t.at.x - p.x) - t.w - own.w, Math.abs(t.at.y - p.y) - t.h - own.h),
          ),
          40,
        );
  const corners = (p: XY): XY[] => [
    p,
    ...[-1, 1].flatMap((i) => [-1, 1].map((j) => ({ x: p.x + i * own.w, y: p.y + j * own.h }))),
  ];
  /** Out of every field, as near as can be to an edge that is this one's alone. */
  const outside = (): XY | null => {
    const lone = edge.filter((e) => !others.some((o) => inside(e, o)));
    let near: { p: XY; far: number } | null = null;
    for (let y = y0; y <= y1; y += 6)
      for (let x = x0; x <= x1; x += 6) {
        const p = { x, y };
        if (clear(p) < 2 || corners(p).some((c) => [field, ...others].some((o) => inside(c, o))))
          continue;
        const far = Math.min(...(lone.length ? lone : edge).map((e) => distance(e, p)));
        if (far <= 70 && (!near || far < near.far)) near = { p, far };
      }
    return near?.p ?? null;
  };
  // A narrow field is looked at closer than a wide one.
  for (const step of [10, 4]) {
    let best: { p: XY; score: number } | null = null;
    for (let y = Math.max(y0, top); y <= Math.min(y1, foot); y += step)
      for (let x = Math.max(x0, left); x <= Math.min(x1, right); x += step) {
        const p = { x, y };
        if (!inside(p, field)) continue;
        const room = clear(p);
        if (room < 2) continue;
        const deep = Math.min(...edge.map((e) => distance(e, p)), 60);
        const score = deep + room + (others.some((o) => inside(p, o)) ? 0 : 60);
        if (!best || score > best.score) best = { p, score };
      }
    // In its own field but in another's too, `apart` has it named outside both, close by.
    const shared = best && others.some((o) => inside((best as { p: XY }).p, o));
    if (best && !(apart && shared)) return best.p;
    if (best) return outside() ?? best.p;
  }
  if (right < frame.x || left > frame.x + frame.w || foot < frame.y || top > frame.y + frame.h)
    return null;
  const [mx, my] = [(left + right) / 2, (top + foot) / 2];
  const sides = [
    { x: mx, y: foot + own.h + 4 },
    { x: mx, y: top - own.h - 4 },
    { x: left - own.w - 4, y: my },
    { x: right + own.w + 4, y: my },
  ].filter((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && clear(p) >= 2);
  return sides.find((p) => !others.some((o) => inside(p, o))) ?? sides[0] ?? null;
}

/** The public map's address (`#zoom/lat/lng`) holding all of `points`, [lng, lat]: read on
 * a phone as on a wide screen. */
export function viewHash(points: readonly (readonly [number, number])[]): string {
  const x = (lng: number) => (lng + 180) / 360;
  const y = (lat: number) => 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
  const xs = points.map((p) => x(p[0]));
  const ys = points.map((p) => y(p[1]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // 340 px of the world's 512 at zoom 0: what a phone shows between its bars.
  const zoom = Math.min(17, Math.log2(340 / 512 / Math.max(x1 - x0, y1 - y0, 1e-9)));
  const lat = (Math.atan(Math.sinh((0.5 - (y0 + y1) / 2) * 2 * Math.PI)) * 180) / Math.PI;
  const lng = ((x0 + x1) / 2) * 360 - 180;
  return `#${(Math.floor(zoom * 10) / 10).toFixed(1)}/${lat.toFixed(5)}/${lng.toFixed(5)}`;
}
