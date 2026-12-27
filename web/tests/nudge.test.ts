// The shortest move into the part of the map the panels leave free (src/nudge.ts): a
// tapped camera already in it does not move; under the sheet, it rises just above it.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { inward, middle, nudge } from "../src/nudge.ts";

// A phone: 390 x 664, the estimate bar's 70 px at the top, a half sheet's 352 px at the bottom.
const PHONE = { top: 70, bottom: 352, left: 16, right: 16 };
const R = 20;

test("a point already in the free part does not move", () => {
  assert.equal(nudge({ x: 195, y: 200 }, 390, 664, PHONE, R), null);
  // Its disc touching the edges counts as in.
  assert.equal(nudge({ x: 36, y: 90 }, 390, 664, PHONE, R), null);
  assert.equal(nudge({ x: 354, y: 292 }, 390, 664, PHONE, R), null);
});

test("under the sheet, it rises just above it, no sideways move", () => {
  assert.deepEqual(nudge({ x: 195, y: 500 }, 390, 664, PHONE, R), [0, 292 - 500]);
});

test("under the bar or at a side, the least move on each axis", () => {
  assert.deepEqual(nudge({ x: 5, y: 40 }, 390, 664, PHONE, R), [36 - 5, 90 - 40]);
  assert.deepEqual(nudge({ x: 385, y: 200 }, 390, 664, PHONE, R), [354 - 385, 0]);
});

test("off the screen, or no room for the disc: no move", () => {
  assert.equal(nudge({ x: 195, y: 700 }, 390, 664, PHONE, R), null);
  assert.equal(nudge({ x: -3, y: 200 }, 390, 664, PHONE, R), null);
  // A full sheet: 34 px left between the bar and the sheet, less than the disc.
  const full = { ...PHONE, bottom: 560 };
  assert.equal(nudge({ x: 195, y: 600 }, 390, 664, full, R), null);
});

test("a wide screen: out from under the side sheet, to its left", () => {
  const wide = { top: 166, bottom: 40, left: 20, right: 425 };
  assert.deepEqual(nudge({ x: 1000, y: 400 }, 1280, 800, wide, R), [835 - 1000, 0]);
  assert.equal(nudge({ x: 600, y: 400 }, 1280, 800, wide, R), null);
});

test("brought into the free part from anywhere, in its middle when it is too small", () => {
  assert.deepEqual(inward({ x: 195, y: 200 }, 390, 664, PHONE, R), [0, 0]);
  assert.deepEqual(inward({ x: 195, y: 700 }, 390, 664, PHONE, R), [0, 292 - 700]);
  // A phone lying down: 30 px left between the bar and the sheet, for a disc of 40.
  const strip = { top: 60, bottom: 300, left: 16, right: 16 };
  assert.deepEqual(inward({ x: 400, y: 20 }, 844, 390, strip, R), [0, 75 - 20]);
});

test("never under a button: out by the shortest way, in the free part", () => {
  const strip = { top: 60, bottom: 434, left: 16, right: 16 };
  const legend = { left: 264, top: 368, right: 378, bottom: 412 };
  // Under the sheet, brought above it where the legend's button is: beside that one.
  assert.deepEqual(nudge({ x: 320, y: 600 }, 390, 844, strip, 20, [legend]), [-76, 390 - 600]);
  // Nearer its side: beside it.
  assert.deepEqual(nudge({ x: 250, y: 390 }, 390, 844, strip, 20, [legend]), [-6, 0]);
  assert.equal(nudge({ x: 100, y: 200 }, 390, 844, strip, 20, [legend]), null);
});

// --- a camera touched on a phone: the middle of the strip ---------------------------------------

const FREE = { x: 195, y: 70 + (664 - 70 - 352) / 2 };

test("touched anywhere, the edge and under the sheet included, it goes to the middle of the free part", () => {
  for (const at of [
    { x: 5, y: 5 },
    { x: 385, y: 660 },
    { x: 60, y: 200 },
  ])
    assert.deepEqual(middle(at, { x: 40, y: 40 }, 390, 664, PHONE, R), {
      by: [FREE.x - at.x, FREE.y - at.y],
      scale: 1,
    });
});

test("in the middle already, the map does not move", () => {
  assert.equal(middle(FREE, { x: 40, y: 40 }, 390, 664, PHONE, R), null);
});

test("its field too large for the strip: the scale at which it is whole; a hair over keeps the zoom", () => {
  const tall = 664 - 70 - 352;
  assert.equal(middle(FREE, { x: 40, y: tall }, 390, 664, PHONE, R)?.scale, 0.5);
  assert.equal(middle(FREE, { x: 40, y: (tall / 2) * 1.04 }, 390, 664, PHONE, R), null);
});

test("a button over the middle: just off it; no room for the disc: no move", () => {
  const box = { left: 180, right: 210, top: FREE.y - 5, bottom: FREE.y + 60 };
  const to = middle(FREE, { x: 20, y: 20 }, 390, 664, PHONE, R, [box]);
  assert.deepEqual(to?.by, [0, box.top - R - FREE.y]);
  assert.equal(middle(FREE, { x: 40, y: 40 }, 390, 664, { ...PHONE, bottom: 560 }, R), null);
});
