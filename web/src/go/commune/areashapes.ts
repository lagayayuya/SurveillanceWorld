// The shapes of the areas in view, in pixels, and what is worked out from them at the map's rest
// (names.ts): where each one's name goes, and the outer edge of a city drawn by its arrondissements.
// Pure (tests/go-areashapes.test.ts).
import type { Box } from "./aside.ts";

export type Point = readonly [number, number];
/** One polygon's rings, the holes with them. */
export type Rings = readonly (readonly Point[])[];

/** Even-odd: is (x, y) in one of the polygons? */
export function within(polygons: readonly Rings[], x: number, y: number): boolean {
  return polygons.some((rings) => {
    let odd = false;
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = [ring[i - 1], ring[i]];
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
          odd = !odd;
      }
    return odd;
  });
}

type Bounded = { rings: Rings; box: Box };
function bounded(rings: Rings): Bounded {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [x, y] of rings[0] ?? []) {
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y);
    box.bottom = Math.max(box.bottom, y);
  }
  return { rings, box };
}

/** The outer edge of `polygons` together, as segments: those with a polygon on one side only,
 * looked at `off` away from their middle. The tiles' cuts go the same way: the next tile's piece is
 * on their other side. */
export function outerEdge(polygons: readonly Rings[], off: number): [Point, Point][] {
  const all = polygons.map(bounded);
  const covered = (x: number, y: number) =>
    all.some(
      ({ rings, box }) =>
        x >= box.left && x <= box.right && y >= box.top && y <= box.bottom && within([rings], x, y),
    );
  const out: [Point, Point][] = [];
  for (const { rings } of all)
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = [ring[i - 1], ring[i]];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const [nx, ny] = [(-dy / length) * off, (dx / length) * off];
        if (covered(x + nx, y + ny) !== covered(x - nx, y - ny)) out.push([a, b]);
      }
  return out;
}

// --- the names ---------------------------------------------------------------------------------

export type Shape = {
  code: string;
  name: string;
  polygons: Rings[];
};
/** A town as the basemap places it, and how large it is there. */
export type Town = { name: string; at: Point; rank: number };
export type Placed = { code: string; text: string; at: Point };
/** The size of a text in pixels, its lines apart. */
export type Measure = (lines: readonly string[]) => [w: number, h: number];

const CELL = 6;
/** An area over this part of the free map has a name whatever its shape. */
export const NAMED_FROM = 0.04;
const LINES_MAX = 3;
/** The ground tried around a name, in cells, the most first. */
const MARGINS = [3, 1];

/** `name` on one line, on two, on three: cut at its spaces and after its hyphens, as evenly as it
 * goes. */
export function wraps(name: string): string[][] {
  const words = name.match(/[^\s-]+-?/g) ?? [name];
  // What stood before each word: a space, or nothing after a hyphen.
  const text = (from: number, to: number) =>
    words.slice(from, to).reduce((s, w) => (s === "" || s.endsWith("-") ? s + w : `${s} ${w}`), "");
  const out = [[name]];
  for (let n = 2; n <= Math.min(LINES_MAX, words.length); n++) {
    let best: string[] | null = null;
    const cut = (from: number, left: number, lines: string[]) => {
      if (left === 1) {
        const all = [...lines, text(from, words.length)];
        const longest = (l: string[]) => Math.max(...l.map((s) => s.length));
        if (!best || longest(all) < longest(best)) best = all;
        return;
      }
      for (let to = from + 1; to <= words.length - left + 1; to++)
        cut(to, left - 1, [...lines, text(from, to)]);
    };
    cut(0, n, []);
    if (best) out.push(best);
  }
  return out;
}

/** The cells of `free` (columns, rows), and who holds each: the index of a shape, -1 none. */
function raster(shapes: readonly Shape[], free: Box, cols: number, rows: number): Int32Array {
  const owner = new Int32Array(cols * rows).fill(-1);
  shapes.forEach((shape, i) => {
    for (const rings of shape.polygons) {
      const { box } = bounded(rings);
      const from = Math.max(0, Math.floor((box.top - free.top) / CELL));
      const to = Math.min(rows - 1, Math.ceil((box.bottom - free.top) / CELL));
      for (let r = from; r <= to; r++) {
        const y = free.top + (r + 0.5) * CELL;
        const xs: number[] = [];
        for (const ring of rings)
          for (let k = 1; k < ring.length; k++) {
            const [a, b] = [ring[k - 1], ring[k]];
            if (a[1] > y !== b[1] > y) xs.push(((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]);
          }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const first = Math.max(0, Math.ceil((xs[k] - free.left) / CELL - 0.5));
          const last = Math.min(cols - 1, Math.ceil((xs[k + 1] - free.left) / CELL - 0.5) - 1);
          for (let c = first; c <= last; c++) owner[r * cols + c] = i;
        }
      }
    }
  });
  return owner;
}

/** Where the names of `shapes` go in `free`, clear of `boxes` and of each other. In its own part of
 * the map in view: where it was (`before`), at the town itself, else in the widest of it. Too narrow
 * for its name, an area over NAMED_FROM has it across its edge; a smaller one at the town if there is
 * room. The shapes `bare` (the open commune) have none. */
export function placeNames(
  shapes: readonly Shape[],
  towns: readonly Town[],
  free: Box,
  boxes: readonly Box[],
  measure: Measure,
  bare: ReadonlySet<string> = new Set(),
  before: ReadonlyMap<string, Point> = new Map(),
): Placed[] {
  const cols = Math.floor((free.right - free.left) / CELL);
  const rows = Math.floor((free.bottom - free.top) / CELL);
  if (cols <= 0 || rows <= 0) return [];
  const owner = raster(shapes, free, cols, rows);
  const taken = new Uint8Array(cols * rows);
  const take = (b: Box) => {
    const at = (v: number, from: number) => (v - from) / CELL;
    const [c0, c1] = [Math.floor(at(b.left, free.left)), Math.ceil(at(b.right, free.left))];
    const [r0, r1] = [Math.floor(at(b.top, free.top)), Math.ceil(at(b.bottom, free.top))];
    for (let r = Math.max(0, r0); r < Math.min(rows, r1); r++)
      for (let c = Math.max(0, c0); c < Math.min(cols, c1); c++) taken[r * cols + c] = 1;
  };
  boxes.forEach(take);

  /** What is seen of each: its cells, their sum, the columns and rows they are in. */
  const seen = shapes.map(() => ({ n: 0, x: 0, y: 0, c0: cols, c1: 0, r0: rows, r1: 0 }));
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] < 0 || taken[i]) continue;
    const s = seen[owner[i]];
    const [c, r] = [i % cols, Math.floor(i / cols)];
    s.n++;
    s.x += c;
    s.y += r;
    s.c0 = Math.min(s.c0, c);
    s.c1 = Math.max(s.c1, c + 1);
    s.r0 = Math.min(s.r0, r);
    s.r1 = Math.max(s.r1, r + 1);
  }
  // An area's own town: the one of its name, else the largest that stands in it.
  const seats = new Map<number, { at: Point; rank: number }>();
  for (const { name, at, rank } of towns) {
    const [c, r] = [Math.floor((at[0] - free.left) / CELL), Math.floor((at[1] - free.top) / CELL)];
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const i = owner[r * cols + c];
    if (i < 0) continue;
    const own = rank + (name === shapes[i].name ? 99 : 0);
    if (own > (seats.get(i)?.rank ?? -1)) seats.set(i, { at, rank: own });
  }
  const rank = (i: number) => seats.get(i)?.rank ?? 0;
  const large = (i: number) => seen[i].n > NAMED_FROM * cols * rows;
  const order = shapes
    .map((_, i) => i)
    .filter((i) => seen[i].n > 0 && !bare.has(shapes[i].code))
    .sort(
      (a, b) =>
        Number(large(b)) - Number(large(a)) ||
        (large(a) ? 0 : rank(b) - rank(a)) ||
        seen[b].n - seen[a].n,
    );

  type Cells = readonly [c0: number, r0: number, c1: number, r1: number];
  type Yes = (i: number) => boolean;
  /** How many cells of any rectangle of `part` say yes (a summed table). */
  const counter = (yes: Yes, [left, top, right, bottom]: Cells) => {
    const wide = right - left + 1;
    const sums = new Int32Array(wide * (bottom - top + 1));
    for (let r = top; r < bottom; r++) {
      let line = 0;
      const row = (r - top + 1) * wide;
      for (let c = left; c < right; c++) {
        if (yes(r * cols + c)) line++;
        sums[row + c - left + 1] = sums[row - wide + c - left + 1] + line;
      }
    }
    const sum = (c: number, r: number) => sums[(r - top) * wide + c - left];
    return (c0: number, r0: number, c1: number, r1: number) =>
      sum(c1, r1) - sum(c1, r0) - sum(c0, r1) + sum(c0, r0);
  };
  const every = (yes: Yes, [c0, r0, c1, r1]: Cells) => {
    for (let r = r0; r < r1; r++)
      for (let c = c0; c < c1; c++) if (!yes(r * cols + c)) return false;
    return true;
  };
  const clear: Yes = (k) => !taken[k];
  const inBare: Yes = (k) => owner[k] >= 0 && bare.has(shapes[owner[k]].code);

  const out: Placed[] = [];
  for (const i of order) {
    const shape = shapes[i];
    const forms = wraps(shape.name).map((lines) => {
      const [w, h] = measure(lines);
      return { text: lines.join("\n"), w: Math.ceil(w / CELL), h: Math.ceil(h / CELL) };
    });
    type Form = (typeof forms)[number];
    const part = seen[i];
    const seat = seats.get(i)?.at;
    // Too small for any of them, and no town to name: most of the areas of a far view.
    if (!seat && !large(i) && forms.every((f) => f.w * f.h > part.n)) continue;
    const mine: Yes = (k) => owner[k] === i && !taken[k];
    const area = (form: Form, margin = 0) => (form.w + 2 * margin) * (form.h + 2 * margin);
    const put = (form: Form, c: number, r: number) => {
      const [left, top] = [free.left + c * CELL, free.top + r * CELL];
      const [w, h] = [form.w * CELL, form.h * CELL];
      out.push({ code: shape.code, text: form.text, at: [left + w / 2, top + h / 2] });
      take({ left: left - 1, top: top - 1, right: left + w + 1, bottom: top + h + 1 });
    };
    /** The first of `some` whose cells, its middle at `point`, all say yes: put there. */
    const at = (point: Point | undefined, yes: Yes, some: readonly Form[]) => {
      if (!point) return false;
      for (const form of some) {
        const c = Math.round((point[0] - free.left) / CELL - form.w / 2);
        const r = Math.round((point[1] - free.top) / CELL - form.h / 2);
        if (c < 0 || r < 0 || c + form.w > cols || r + form.h > rows) continue;
        if (!every(yes, [c, r, c + form.w, r + form.h])) continue;
        put(form, c, r);
        return true;
      }
      return false;
    };
    const middle: Point = [part.x / part.n, part.y / part.n];
    /** The place nearest the middle of what is seen of the area where all of the name is in it. */
    const widest = (margins: readonly number[], some: readonly Form[]) => {
      for (const form of some)
        for (const margin of margins) {
          let best: [number, number] | null = null;
          let least = Number.POSITIVE_INFINITY;
          for (let r = part.r0 + margin; r + form.h + margin <= part.r1; r++)
            for (let c = part.c0 + margin; c + form.w + margin <= part.c1; c++) {
              const far = Math.hypot(c + form.w / 2 - middle[0], r + form.h / 2 - middle[1]);
              if (far >= least) continue;
              if (
                own(c - margin, r - margin, c + form.w + margin, r + form.h + margin) !==
                area(form, margin)
              )
                continue;
              least = far;
              best = [c, r];
            }
          if (best) {
            put(form, ...best);
            return true;
          }
        }
      return false;
    };
    if (at(before.get(shape.code), mine, forms) || at(seat, mine, forms.slice(0, 2))) continue;
    const own = counter(mine, [part.c0, part.r0, part.c1, part.r1]);
    const two = forms.slice(0, 2);
    if (widest(MARGINS, two) || widest([0], two) || widest([1, 0], forms.slice(2))) continue;
    if (!large(i)) {
      // Clear of the open commune, whose own names stand there.
      at(seat, (k) => clear(k) && !inBare(k), forms.slice(0, 1));
      continue;
    }
    // Across its edge: its middle in it, as much of the rest as there is.
    const [ours, open, inner] = [mine, clear, inBare].map((yes) =>
      counter(yes, [0, 0, cols, rows]),
    );
    let best: [Form, number, number] | null = null;
    let most = Number.NEGATIVE_INFINITY;
    for (const form of forms)
      for (let r = 0; r + form.h <= rows; r++)
        for (let c = 0; c + form.w <= cols; c++) {
          const mid = Math.floor(r + form.h / 2) * cols + Math.floor(c + form.w / 2);
          if (owner[mid] !== i) continue;
          const b = [c, r, c + form.w, r + form.h] as const;
          const whole = area(form);
          if (open(...b) !== whole) continue;
          const score = (ours(...b) - inner(...b)) / whole;
          if (score <= most) continue;
          most = score;
          best = [form, c, r];
        }
    if (best) put(...best);
  }
  return out;
}
