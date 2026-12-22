// Where each level's reach of the open camera is written: at the farthest point of its field whose
// label is seen whole, clear of the camera, of the page's boxes and of the nearer levels' labels.
// In the map's CSS pixels; focus.ts gives the fields' outlines and puts the points on the map.

// Among vertices as far as the farthest one (full circles), labels go to this bearing
// (degrees clockwise from north) so that they line up like a ruler.
const LABEL_BEARING = 135;
const TIE_M = 0.5;

export type Point = { x: number; y: number };
/** A box in the map's CSS pixels. */
export type Box = { left: number; top: number; right: number; bottom: number };
/** Where a level's label may go: the part of the map the panels leave free, minus the
 * floating buttons over it, and the size of a level's label in CSS px. */
export type LabelRoom = Box & {
  obstacles: Box[];
  /** The other cameras, drawn over the labels: kept clear of them where it can be. */
  cameras?: Box[];
  size: (lv: number, r: number) => [number, number];
};
/** A point of a level's outline: its distance to the camera, in metres, and its bearing. */
export type Vertex = Point & { d: number; bearing: number };
export type Level = { lv: number; r: number; outline: Vertex[] };

/** The label starts this far right of its point (layers.ts GO_TAG_OFFSET); a margin around it. */
const SHIFT = 31;
const MARGIN = 4;
/** No limit: what covers a label counts, wherever it stands. */
const NOWHERE: Box = {
  left: Number.NEGATIVE_INFINITY,
  top: Number.NEGATIVE_INFINITY,
  right: Number.POSITIVE_INFINITY,
  bottom: Number.POSITIVE_INFINITY,
};
/** Half the frame around the open camera (go/stickers.ts MAP_FRAME): no label over it. */
const CAMERA_HALF = 31;
/** Where no point of a level's field leaves its label room, the label stands beside it: these
 * steps away, in CSS px, the shortest first. */
const STEP = 15;
/** How far from its field a label goes to leave the other cameras' stickers. */
const NEAR = 60;
const ASIDE = Array.from({ length: 13 }, (_, i) => i - 6)
  .flatMap((y) =>
    [0, 1, -1, 2, -2, 3, 4, 6, 8, -10, -12].map((x): [number, number] => [x * STEP, y * STEP]),
  )
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

/** The room a label takes, its point at `at` (anchored left). */
function labelBox(at: Point, [w, h]: [number, number]): Box {
  return {
    left: at.x + SHIFT - MARGIN,
    right: at.x + SHIFT + w + MARGIN,
    top: at.y - h / 2 - MARGIN,
    bottom: at.y + h / 2 + MARGIN,
  };
}

/** How much of `box` lies outside `room` or over one of its obstacles, in square CSS px: 0
 * when it is wholly in view. */
export function overflow(box: Box, room: Box, obstacles: Box[]): number {
  const area = (b: Box) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
  const meet = (a: Box, b: Box): Box => ({
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
    top: Math.max(a.top, b.top),
    bottom: Math.min(a.bottom, b.bottom),
  });
  return (
    area(box) - area(meet(box, room)) + obstacles.reduce((sum, o) => sum + area(meet(box, o)), 0)
  );
}

/** The clear place nearest to a field's outline, the label at most `far` px from it (on its left
 * as on its right: the label itself is measured, not its point), the least covered when nothing
 * near is. */
function beside(
  outline: Point[],
  size: [number, number],
  far: number,
  covered: (at: Point) => number,
): Point {
  let best = outline[0];
  let least = Number.POSITIVE_INFINITY;
  // An outline has hundreds of points: twenty, spread along it, are enough here.
  const some = outline.filter((_, i) => i % Math.ceil(outline.length / 20) === 0);
  // Its point stands at the shift's start: how far the label is from it.
  const away = ([x, y]: [number, number]) => {
    const b = labelBox({ x, y }, size);
    return Math.hypot(Math.max(b.left, -b.right, 0), Math.max(b.top, -b.bottom, 0));
  };
  for (const [dx, dy] of ASIDE) {
    if (away([dx, dy]) > far) continue;
    for (const p of some) {
      const at = { x: p.x + dx, y: p.y + dy };
      const out = covered(at);
      if (out < least) {
        least = out;
        best = at;
      }
    }
    if (!least) break;
  }
  return best;
}

/** The farthest of `vs`, the one nearest to the labels' bearing among those as far. */
function farthest<V extends Vertex>(vs: V[]): V {
  const reach = vs.reduce((max, v) => Math.max(max, v.d), 0);
  const off = (v: V) => Math.abs(((v.bearing - LABEL_BEARING + 540) % 360) - 180);
  return vs.filter((v) => v.d >= reach - TIE_M).reduce((a, b) => (off(b) < off(a) ? b : a));
}

/** Each level's point; the nearest level first: its field leaves it the fewest places. */
export function placeLabels(
  levels: Level[],
  camera: Point,
  room?: LabelRoom,
): { lv: number; r: number; at: Point }[] {
  const taken: Box[] = [
    {
      left: camera.x - CAMERA_HALF,
      right: camera.x + CAMERA_HALF,
      top: camera.y - CAMERA_HALF,
      bottom: camera.y + CAMERA_HALF,
    },
  ];
  return levels
    .filter((l) => l.outline.length)
    .sort((a, b) => a.r - b.r)
    .map(({ lv, r, outline }) => {
      if (!room) return { lv, r, at: farthest(outline) };
      const size = room.size(lv, r);
      const obstacles = [...room.obstacles, ...taken];
      const hidden = (at: Point) => overflow(labelBox(at, size), room, obstacles);
      const crossed = (at: Point) => overflow(labelBox(at, size), NOWHERE, room.cameras ?? []);
      const seen = outline.filter((v) => !hidden(v)).map((v) => ({ v, by: crossed(v) }));
      const least = seen.reduce((min, s) => Math.min(min, s.by), Number.POSITIVE_INFINITY);
      const cost = (p: Point) => 100 * hidden(p) + crossed(p);
      let at: Point = seen.length
        ? farthest(seen.filter((s) => s.by <= least).map((s) => s.v))
        : beside(outline, size, Number.POSITIVE_INFINITY, cost);
      if (seen.length && least) {
        const near = beside(outline, size, NEAR, cost);
        if (cost(near) < least) at = near;
      }
      taken.push(labelBox(at, size));
      return { lv, r, at };
    });
}
