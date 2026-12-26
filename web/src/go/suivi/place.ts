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
 * Null for a field the frame does not show, or that what is taken covers. `own`: half the tag's
 * width and height. */
export function tagPlace(
  field: Rings,
  frame: Box,
  others: Rings[],
  taken: Mark[],
  own: { w: number; h: number },
  keep?: Box,
): XY | null {
  const edge = field.flat();
  const [left, right] = [Math.min(...edge.map((p) => p.x)), Math.max(...edge.map((p) => p.x))];
  const [top, foot] = [Math.min(...edge.map((p) => p.y)), Math.max(...edge.map((p) => p.y))];
  // A narrow field is looked at closer than a wide one.
  for (const step of [10, 4]) {
    let best: { p: XY; score: number } | null = null;
    const x0 = Math.max(frame.x + own.w + 4, left);
    const y0 = Math.max(frame.y + own.h + 4, top);
    for (let y = y0; y <= Math.min(frame.y + frame.h - own.h - 4, foot); y += step)
      for (let x = x0; x <= Math.min(frame.x + frame.w - own.w - 4, right); x += step) {
        const p = { x, y };
        if (!inside(p, field)) continue;
        if (keep && p.x > keep.x - own.w && p.y < keep.y + keep.h + own.h) continue;
        const clear = Math.min(
          ...taken.map((t) =>
            Math.max(Math.abs(t.at.x - x) - t.w - own.w, Math.abs(t.at.y - y) - t.h - own.h),
          ),
          40,
        );
        if (clear < 2) continue;
        const deep = Math.min(...edge.map((e) => distance(e, p)), 60);
        const alone = others.some((o) => inside(p, o)) ? 0 : 60;
        const score = deep + clear + alone;
        if (!best || score > best.score) best = { p, score };
      }
    if (best) return best.p;
  }
  return null;
}
