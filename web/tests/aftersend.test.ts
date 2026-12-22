import assert from "node:assert/strict";
import { test } from "node:test";
import { boxAt } from "../src/go/fiche/sentbox.ts";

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
