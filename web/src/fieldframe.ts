// Where a camera's field is framed: in the part of the map the bar and the panel leave free, clear of
// the boxes that stand over it there (the legend, the zoom, « + ajouter » and « me localiser »),
// beside or over each, whichever shows the field largest. Pure: tests/fieldframe.test.ts.
export type Pad = { top: number; right: number; bottom: number; left: number };
export type Over = { left: number; top: number; right: number; bottom: number };

/** The space between the field and a box beside it. */
const GAP = 12;

/** The padding of `free` that shows a field of `size` (its proportions, in pixels at some zoom) the
 * largest, no larger than `most` times that, with `room` pixels around it (the pictogram of a camera
 * on its edge) and none of it under `boxes`, in a map `w` × `h`. */
export function clearOf(
  size: [number, number],
  most: number,
  free: Pad,
  room: [number, number],
  boxes: Over[],
  [w, h]: [number, number],
): Pad {
  const drawn = (p: Pad) => {
    const [wide, high] = [w - p.left - p.right, h - p.top - p.bottom];
    const scale = Math.min(
      (wide - 2 * room[0]) / Math.max(size[0], 1e-9),
      (high - 2 * room[1]) / Math.max(size[1], 1e-9),
      most,
    );
    const [x, y] = [p.left + wide / 2, p.top + high / 2];
    const [dx, dy] = [(size[0] * scale) / 2 + room[0], (size[1] * scale) / 2 + room[1]];
    return { scale, left: x - dx, right: x + dx, top: y - dy, bottom: y + dy };
  };
  const pads = boxes.reduce<Pad[]>(
    (all, b) =>
      all.flatMap((p) => [
        p,
        b.left + b.right < w - p.right + p.left
          ? { ...p, left: Math.max(p.left, b.right + GAP) }
          : { ...p, right: Math.max(p.right, w - b.left + GAP) },
        b.top + b.bottom < h
          ? { ...p, top: Math.max(p.top, b.bottom + GAP) }
          : { ...p, bottom: Math.max(p.bottom, h - b.top + GAP) },
      ]),
    [free],
  );
  let best = free;
  let largest = 0;
  for (const p of pads) {
    const f = drawn(p);
    const under = boxes.some(
      (b) => f.left < b.right && f.right > b.left && f.top < b.bottom && f.bottom > b.top,
    );
    if (under || f.scale <= largest) continue;
    largest = f.scale;
    best = p;
  }
  return best;
}
