// Where the marks of a sheet's map go (src/go/suivi/place.ts): two stickers never cover each
// other, a field's tag stands inside its own field, in the frame.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APART,
  distance,
  inside,
  type Mark,
  spread,
  STICKER,
  tagPlace,
  viewHash,
  type XY,
} from "../src/go/suivi/place.ts";

const FRAME = { x: 0, y: 0, w: 960, h: 298 };
const PHONE = { x: 0, y: 0, w: 356, h: 228 };
const LINK = { x: 766, y: 0, w: 194, h: 38 };
const plus = (a: XY, b: XY): XY => ({ x: a.x + b.x, y: a.y + b.y });
const square = (x: number, y: number, side: number): XY[][] => [
  [
    { x, y },
    { x: x + side, y },
    { x: x + side, y: y + side },
    { x, y: y + side },
  ],
];

test("two stickers too close stand apart, in the frame, wherever their points are", () => {
  for (const frame of [FRAME, PHONE])
    for (const gap of [0, 0.4, 5, 20, 45, 65])
      for (const at of [
        { x: frame.w / 2, y: frame.h / 2 },
        { x: 40, y: 40 },
        { x: frame.w - 40, y: frame.h - 40 },
      ])
        for (const turn of [0, 1, 2.5, 4]) {
          const b = plus(at, { x: Math.cos(turn) * gap, y: Math.sin(turn) * gap });
          // (the frame is fitted around the points: none stands on its edge)
          if (b.x < 40 || b.y < 40 || b.x > frame.w - 40 || b.y > frame.h - 40) continue;
          const [p, q] = spread(at, b, frame);
          const [i, j] = [plus(at, p), plus(b, q)];
          assert.ok(
            distance(i, j) >= APART,
            `${gap} px, ${turn} rad: ${distance(i, j).toFixed(1)} px apart`,
          );
          for (const s of [i, j])
            assert.ok(
              s.x >= STICKER / 2 - 1 &&
                s.y >= STICKER / 2 - 1 &&
                s.x <= frame.w - STICKER / 2 + 1 &&
                s.y <= frame.h - STICKER / 2 + 1,
              `out of the frame: ${JSON.stringify(s)}`,
            );
        }
});

test("two stickers that do not touch stay on their points", () => {
  const still = { x: 0, y: 0 };
  assert.deepEqual(spread({ x: 100, y: 100 }, { x: 100 + APART, y: 100 }, FRAME), [still, still]);
});

test("a sticker spread leaves the link of the frame's corner clear", () => {
  const a = { x: 800, y: 70 };
  const [p, q] = spread(a, { x: 806, y: 70 }, FRAME, [], LINK);
  for (const s of [plus(a, p), plus({ x: 806, y: 70 }, q)])
    assert.ok(s.y - STICKER / 2 >= LINK.h - 1 || s.x + STICKER / 2 <= LINK.x + 1, JSON.stringify(s));
});

test("a tag stands in its own field, off the stickers, the other tags and the link", () => {
  const field = square(200, 40, 200);
  const own = { w: 30, h: 13 };
  const taken: Mark[] = [{ at: { x: 300, y: 140 }, w: 29, h: 29 }];
  const p = tagPlace(field, FRAME, [], taken, own);
  assert.ok(p && inside(p, field));
  assert.ok(Math.abs(p.x - 300) >= 59 || Math.abs(p.y - 140) >= 42);
  // the part no other field covers is preferred
  const alone = tagPlace(field, FRAME, [square(200, 40, 120)], [], own);
  assert.ok(alone && !inside(alone, square(200, 40, 120)));
  // under the link, never
  const corner = tagPlace(square(760, 0, 60), FRAME, [], [], { w: 14, h: 14 }, LINK);
  assert.ok(!corner || corner.y >= LINK.h + 14 || corner.x <= LINK.x - 14);
});

test("what was, wholly under what is, is named beside both, not on what is", () => {
  const own = { w: 30, h: 13 };
  const [was, is] = [square(210, 60, 60), square(200, 40, 100)];
  const p = tagPlace(was, FRAME, [is], [], own, undefined, true);
  assert.ok(p && !inside(p, is) && !inside(p, was));
  assert.ok(distance(p, { x: 240, y: 90 }) < 130, "far from its field");
  // with a part of its own, it is named there
  const own_part = tagPlace(square(200, 40, 200), FRAME, [square(200, 40, 100)], [], own, undefined, true);
  assert.ok(own_part && inside(own_part, square(200, 40, 200)));
});

test("a field too small for its tag has it at its side; one out of the frame has none", () => {
  const own = { w: 30, h: 13 };
  const small = square(200, 100, 30);
  const sticker = { at: { x: 200, y: 100 }, w: 29, h: 29 };
  const p = tagPlace(small, FRAME, [], [sticker], own);
  assert.ok(p, "no tag");
  assert.ok(!inside(p, small));
  assert.ok(Math.abs(p.x - 200) >= 59 || Math.abs(p.y - 100) >= 42, "over the sticker");
  assert.ok(distance(p, { x: 215, y: 115 }) < 80, "far from its field");
  assert.equal(tagPlace(square(2000, 40, 80), FRAME, [], [], own), null);
});

test("a hole of a field is not the field", () => {
  const holed = [...square(0, 0, 100), ...square(30, 30, 40)];
  assert.equal(inside({ x: 50, y: 50 }, holed), false);
  assert.equal(inside({ x: 10, y: 50 }, holed), true);
});

test("the public map's address holds every point, from one camera to the country", () => {
  assert.equal(viewHash([[2.35, 48.85]]), "#17.0/48.85000/2.35000");
  const [zoom, lat, lng] = viewHash([
    [2.35, 48.85],
    [4.85, 45.75],
  ])
    .slice(1)
    .split("/")
    .map(Number);
  assert.ok(lng === 3.6 && lat > 47.2 && lat < 47.4, `${lat} ${lng}`);
  // 3.1° of latitude there are 4.5° of the map's width: 340 px of it on a phone.
  assert.ok(zoom === Math.floor(Math.log2((340 / 512) * (360 / 4.5)) * 10) / 10, String(zoom));
});
