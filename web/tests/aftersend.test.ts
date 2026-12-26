import assert from "node:assert/strict";
import { test } from "node:test";
import { boxAt } from "../src/go/fiche/sentbox.ts";
import { linesOf } from "../src/go/fiche/sentlines.ts";
import { type Box, overflow } from "../src/reachlabels.ts";

const WIDE = { left: 20, top: 52, right: 900, bottom: 860 };
const PHONE = { left: 16, top: 60, right: 374, bottom: 350 };
const seen = (
  camera: { x: number; y: number },
  size: [number, number],
  room: typeof WIDE,
  at: { left: number; top: number },
) => {
  const [left, top] = [camera.x + at.left, camera.y + at.top];
  return (
    left >= room.left &&
    top >= room.top &&
    left + size[0] <= room.right &&
    top + size[1] <= room.bottom
  );
};

test("after a send: the box beside the camera on a wide screen, under it on a phone, as drawn", () => {
  const size: [number, number] = [340, 150];
  assert.deepEqual(boxAt({ x: 494, y: 252 }, size, WIDE, [], false), { left: 48, top: -34 });
  assert.deepEqual(
    boxAt({ x: 195, y: 100 }, [320, 130], PHONE, [], true),
    { left: -160, top: 44 },
  );
});

test("after a send: the box goes to the side where it is seen whole", () => {
  // Near the panel: at the camera's left; near the bottom: up along the camera's side.
  const size: [number, number] = [340, 150];
  for (const camera of [
    { x: 700, y: 300 },
    { x: 494, y: 850 },
  ])
    assert.ok(seen(camera, size, WIDE, boxAt(camera, size, WIDE, [], false)));
  // A phone, the camera low over the sheet: over it, inside both edges.
  for (const x of [40, 195, 350]) {
    const camera = { x, y: 250 };
    const at = boxAt(camera, [320, 130], PHONE, [], true);
    assert.ok(at.top < 0 && seen(camera, [320, 130], PHONE, at));
  }
});

test("after a send: the box leaves the legend's and the buttons' places", () => {
  const camera = { x: 400, y: 600 };
  const legend = { left: 430, top: 560, right: 800, bottom: 800 };
  const at = boxAt(camera, [340, 150], WIDE, [legend], false);
  assert.ok(at.left < 0);
});

const placed = (
  c: { x: number; y: number },
  [w, h]: [number, number],
  phone: boolean,
  o: Box[],
  room: Box,
) => {
  const at = boxAt(c, [w, h], room, o, phone);
  const [left, top] = [c.x + at.left, c.y + at.top];
  const box = { left, top, right: left + w, bottom: top + h };
  return { ...box, covered: overflow(box, room, o) };
};
// A phone's strip: the bar over it, the sheet under it, a button and « légende [+] » on its right.
const strip: Box = { left: 0, top: 48, right: 390, bottom: 396 };
const buttons: Box[] = [
  { left: 334, top: 60, right: 378, bottom: 104 },
  { left: 252, top: 339, right: 378, bottom: 383 },
];

test("a phone: under the camera, on its middle, when nothing is there", () => {
  const b = placed({ x: 195, y: 150 }, [320, 112], true, buttons, strip);
  assert.deepEqual([b.left, b.top, b.covered], [35, 194, 0]);
});

test("a phone, the camera in the strip's middle: over it, slid past a button, its points seen", () => {
  const b = placed({ x: 195, y: 222 }, [320, 112], true, buttons, strip);
  assert.equal(b.covered, 0);
  assert.equal(b.bottom, 178);
  assert.equal(b.right, 328);
});

test("nowhere clear: the least covered", () => {
  const low = { left: 0, top: 48, right: 320, bottom: 200 };
  const b = placed({ x: 160, y: 120 }, [320, 112], true, buttons, low);
  assert.ok(b.covered > 0);
});

test("the lines of a send: the sheet's order, the offered ones paid with their shape, a correction said without a figure", () => {
  const game = (lines: Record<string, number>) => ({ points: 0, lines, pending: true });
  // The API gives a shape's lines as Postgres orders an object's keys: by length.
  assert.deepEqual(
    linesOf(
      [game({ position: 25 }), game({ tilt: 25, shape: 25, direction: 25 }), game({ owner: 40 })],
      {},
    ).map((l) => [l.info, l.points]),
    [
      ["position", 25],
      ["shape", 25],
      ["owner", 40],
      ["direction", 25],
      ["tilt", 25],
    ],
  );
  assert.deepEqual(
    linesOf([game({}), game({ height: 40 }), game({})], {}, [
      { kind: "shape", answer: "dome" },
      { kind: "height", answer: "first" },
      { kind: "tilt", answer: "unknown" },
    ]).map((l) => [l.info, l.points]),
    [
      ["shape", 0],
      ["height", 40],
    ],
  );
});
