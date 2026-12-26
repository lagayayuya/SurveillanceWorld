// Where a camera's field is framed: in the part of the map the bar and the panel leave free, clear of
// the boxes that stand over it there (the legend, the zoom, « + ajouter » and « me localiser »),
// beside or over each, whichever shows the field largest. Pure: tests/fieldframe.test.ts.
export type Pad = { top: number; right: number; bottom: number; left: number };
export type Over = { left: number; top: number; right: number; bottom: number };

/** The space between the field and a box beside it. */
const GAP = 12;
/** The least of it. */
const EDGE = 4;

/** The padding of `free` that shows a field of `size` (its proportions, in pixels at some zoom) the
 * largest, no larger than `most` times that, with `room` pixels around it (the pictogram of a camera
 * on its edge) and none of it under `boxes`, in a map `w` × `h`. Never smaller than `least` of what
 * `free` alone shows: with no such place, the camera at least, `eye` from the field's middle, is
 * under none, and the field as little as can be. */
export function clearOf(
  size: [number, number],
  most: number,
  free: Pad,
  room: [number, number],
  boxes: Over[],
  [w, h]: [number, number],
  { eye, least }: { eye: [number, number]; least: number } = { eye: [0, 0], least: 0 },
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
  // Then the free part moved off each box, as large.
  const shifts = boxes.flatMap((b) => {
    const f = drawn(free);
    const [x, y] = [
      (f.left + f.right) / 2 + eye[0] * f.scale,
      (f.top + f.bottom) / 2 + eye[1] * f.scale,
    ];
    const move = (dx: number, dy: number): Pad => ({
      top: free.top + dy,
      bottom: free.bottom - dy,
      left: free.left + dx,
      right: free.right - dx,
    });
    return [
      move(0, Math.min(0, b.top - (y + room[1]))),
      move(0, Math.max(0, b.bottom - (y - room[1]))),
      move(Math.min(0, b.left - (x + room[0])), 0),
      move(Math.max(0, b.right - (x - room[0])), 0),
    ];
  });
  const hidden = (f: Over): number =>
    boxes.reduce(
      (sum, b) =>
        sum +
        Math.max(0, Math.min(f.right, b.right) - Math.max(f.left, b.left)) *
          Math.max(0, Math.min(f.bottom, b.bottom) - Math.max(f.top, b.top)),
      0,
    );
  const whole = drawn(free).scale;
  let best = free;
  let kept = { hidden: Number.POSITIVE_INFINITY, scale: 0 };
  for (const p of [...pads, ...shifts]) {
    const f = drawn(p);
    if (f.scale <= whole * least || f.scale <= 0) continue;
    const [x, y] = [
      (f.left + f.right) / 2 + eye[0] * f.scale,
      (f.top + f.bottom) / 2 + eye[1] * f.scale,
    ];
    const camera = { left: x - room[0], right: x + room[0], top: y - room[1], bottom: y + room[1] };
    // Moved, the camera stays in the free part.
    const inside =
      camera.left >= free.left - 1 &&
      camera.right <= w - free.right + 1 &&
      camera.top >= free.top - 1 &&
      camera.bottom <= h - free.bottom + 1;
    if (!inside || hidden(camera) > 0) continue;
    // Where there is room to spare, the field with its room; else itself, the room being the camera's.
    const [ax, ay] = least ? [room[0] - EDGE, room[1] - EDGE] : [0, 0];
    const field = {
      left: f.left + ax,
      right: f.right - ax,
      top: f.top + ay,
      bottom: f.bottom - ay,
    };
    const out =
      Math.max(0, free.left - field.left) +
      Math.max(0, field.right - (w - free.right)) +
      Math.max(0, free.top - field.top) +
      Math.max(0, field.bottom - (h - free.bottom));
    // Off the free part, under the bar or the sheet: as hidden.
    const under = hidden(field) + (out > 1 ? out * Math.max(1, f.right - f.left) : 0);
    if (under > kept.hidden || (under === kept.hidden && f.scale <= kept.scale)) continue;
    kept = { hidden: under, scale: f.scale };
    best = p;
  }
  return best;
}
