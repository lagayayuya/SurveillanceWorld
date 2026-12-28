// The gauge of the six informations, one for a camera's sheet (boards G-Fiche) and for a
// commune's or a département's panel (board G-Commune): six arcs in the order of the sheet's
// lines, each empty, full or, for a place, filled to its share. The arcs are the boards' paths;
// the strokes are gauge.css. Pure: no DOM (tests/go-commune.test.ts).

/** A sheet's gauge around the sticker (the board's arc, r = 118, viewBox 300 × 148). */
export const ARC6: readonly string[] = [
  "M32.1 134.9A118 118 0 0 1 45.3 85.5",
  "M50.5 76.6A118 118 0 0 1 86.6 40.5",
  "M95.5 35.3A118 118 0 0 1 144.9 22.1",
  "M155.1 22.1A118 118 0 0 1 204.5 35.3",
  "M213.4 40.5A118 118 0 0 1 249.5 76.6",
  "M254.7 85.5A118 118 0 0 1 267.9 134.9",
];

/** The same six on a phone, whose gauge is small, beside the name (viewBox 112 × 64). */
export const ARC6_SMALL: readonly string[] = [
  "M6 56.1A50 50 0 0 1 11.8 34.7",
  "M13.7 31.4A50 50 0 0 1 29.4 15.7",
  "M32.7 13.8A50 50 0 0 1 54.1 8",
  "M57.9 8A50 50 0 0 1 79.3 13.8",
  "M82.6 15.7A50 50 0 0 1 98.3 31.4",
  "M100.2 34.7A50 50 0 0 1 106 56.1",
];

/** A place's gauge around its coat of arms, its icons outside (r = 112, viewBox 300 × 146). */
export const ARC6_AREA: readonly string[] = [
  "M38.0 136.9A112 112 0 0 1 51.5 86.7",
  "M54.6 81.3A112 112 0 0 1 91.3 44.6",
  "M96.7 41.5A112 112 0 0 1 146.9 28.0",
  "M153.1 28.0A112 112 0 0 1 203.3 41.5",
  "M208.7 44.6A112 112 0 0 1 245.4 81.3",
  "M248.5 86.7A112 112 0 0 1 262.0 136.9",
];

/** Where each arc's icon stands (22 px), in the area gauge's viewBox. */
export const ICON6_AREA: readonly (readonly [number, number])[] = [
  [10.5, 94.6],
  [45, 35],
  [104.6, 0.5],
  [173.4, 0.5],
  [233, 35],
  [267.5, 94.6],
];

/** A segment's share: 0 empty, 1 full, between them a piece of it. */
export type Fill = { part: number; cls: string; line?: string };
export type Arc = { d: string; cls: string; line?: string };

/** The least a filled piece measures, px of the viewBox: 1 % is seen, 99 % is not full. */
const LEAST = 3;

/** How much of an arc `length` px long a share draws: the share itself from 20 % to 85 %. Under,
 * 1 % to 5 % are a px apart each; over, 96 % is still told from 98 %. To scale, a place's arc of
 * 52 px would draw each of those alike. */
function drawn(part: number, length: number): number {
  const percent = part * 100;
  const px = length / 100;
  // [percent, px], straight between them.
  const marks = [
    [1, LEAST],
    [5, LEAST + 4],
    [20, 20 * px],
    [85, 85 * px],
    [99, length - LEAST],
  ];
  let [from, at] = marks[0];
  for (const [to, next] of marks.slice(1)) {
    if (percent < to)
      return at + (Math.max(0, percent - from) / (to - from)) * (Math.max(at, next) - at);
    [from, at] = [to, Math.max(at, next)];
  }
  return at;
}

/** The point of an arc at `part` of the way (the boards' paths: « M x y A r r 0 0 1 x y », the
 * short way round, clockwise on the screen). */
function cut(d: string, part: number): string {
  const [x0, y0, r, , , , , x1, y1] = (d.match(/-?[\d.]+/g) as string[]).map(Number);
  // The centre: across the chord's middle, on the side the clockwise short arc turns round.
  const [dx, dy] = [x1 - x0, y1 - y0];
  const chord = Math.hypot(dx, dy);
  const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
  const [cx, cy] = [(x0 + x1) / 2 - (h * dy) / chord, (y0 + y1) / 2 + (h * dx) / chord];
  const from = Math.atan2(y0 - cy, x0 - cx);
  const sweep = 2 * Math.asin(chord / (2 * r));
  const at = from + drawn(part, r * sweep) / r;
  const n = (v: number) => Number(v.toFixed(2));
  return `M${n(x0)} ${n(y0)}A${r} ${r} 0 0 1 ${n(cx + r * Math.cos(at))} ${n(cy + r * Math.sin(at))}`;
}

/** The paths of a gauge: each segment's arc, coloured by its `cls` when full, and for a piece
 * its empty arc with the piece drawn over it. */
export function arcs(track: readonly string[], fills: readonly Fill[]): Arc[] {
  return track.flatMap((d, i) => {
    const { part = 0, cls = "", line } = fills[i] ?? {};
    const tag = line === undefined ? {} : { line };
    if (part >= 1) return [{ d, cls, ...tag }];
    const empty = { d, cls: "", ...tag };
    return part > 0 ? [empty, { d: cut(d, part), cls, ...tag }] : [empty];
  });
}
