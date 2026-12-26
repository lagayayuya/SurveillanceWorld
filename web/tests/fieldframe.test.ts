// A camera's field framed clear of what stands over the map (src/fieldframe.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearOf } from "../src/fieldframe.ts";

const free = { top: 52, right: 530, bottom: 40, left: 30 };
const room: [number, number] = [32, 32];
const legend = { left: 24, top: 726, right: 494, bottom: 860 };
const controls = { left: 874, top: 68, right: 916, bottom: 158 };
const add = { left: 781, top: 768, right: 916, bottom: 860 };
const boxes = [legend, controls, add];
const map: [number, number] = [1440, 900];
const placed = (size: [number, number], p: typeof free) => {
  const [w, h] = [map[0] - p.left - p.right, map[1] - p.top - p.bottom];
  const k = Math.min((w - 64) / size[0], (h - 64) / size[1]);
  const [x, y] = [p.left + w / 2, p.top + h / 2];
  const [dx, dy] = [(size[0] * k) / 2, (size[1] * k) / 2];
  return { left: x - dx, right: x + dx, top: y - dy, bottom: y + dy };
};
const under = (f: typeof legend) =>
  boxes.filter(
    (b) => f.left < b.right && f.right > b.left && f.top < b.bottom && f.bottom > b.top,
  );

test("whatever its shape, a field is under none of the map's boxes", () => {
  for (const size of [
    [40, 100],
    [60, 100],
    [80, 100],
    [100, 100],
    [160, 100],
    [300, 100],
  ] as [number, number][])
    assert.deepEqual(under(placed(size, clearOf(size, 99, free, room, boxes, map))), [], `${size}`);
});

test("a small field stays in the middle: nothing is in its way", () => {
  assert.deepEqual(clearOf([100, 100], 2, free, room, boxes, map), free);
});

// A phone, 390 × 844, its sheet at half height: the legend's button in the strip's corner.
const strip = { top: 60, right: 16, bottom: 434, left: 16 };
const button = { left: 264, top: 368, right: 378, bottom: 412 };
const phone: [number, number] = [390, 844];
const eyeAt = (size: [number, number], eye: [number, number], p: typeof free, most = 99) => {
  const [w, h] = [phone[0] - p.left - p.right, phone[1] - p.top - p.bottom];
  const k = Math.min((w - 64) / size[0], (h - 64) / size[1], most);
  return { k, x: p.left + w / 2 + eye[0] * k, y: p.top + h / 2 + eye[1] * k };
};

test("a phone: the camera under no button, whatever its field, and less than half a level lost", () => {
  for (const size of [
    [100, 100],
    [200, 100],
    [60, 100],
    [100, 20],
    [100, 300],
  ] as [number, number][])
    for (const eye of [
      [size[0] / 2, size[1] / 2],
      [-size[0] / 2, size[1] / 2],
      [size[0] / 2, 0],
      [0, size[1] / 2],
    ] as [number, number][])
      for (const small of [0, 40]) {
        const b = { ...button, left: button.left - small };
        const p = clearOf(size, 99, strip, room, [b], phone, { eye, least: 0.7 });
        const at = eyeAt(size, eye, p);
        const out = at.x + 32 <= b.left || at.x - 32 >= b.right || at.y + 32 <= b.top;
        assert.ok(out, `${size} ${eye}: ${JSON.stringify(at)}`);
        assert.ok(at.k > eyeAt(size, eye, strip).k * 0.7, `${size} ${eye}: ${at.k}`);
      }
});

test("no room to clear the field without losing half a level: the camera alone is", () => {
  // A strip as low as the button is high, and a box over most of its foot.
  const low = { ...strip, bottom: 844 - 60 - 150 };
  const wide = { left: 90, top: 150, right: 390, bottom: 210 };
  const size: [number, number] = [300, 80];
  const p = clearOf(size, 99, low, [20, 20], [wide], phone, { eye: [150, 40], least: 0.9 });
  const k = Math.min((390 - p.left - p.right - 40) / 300, (844 - p.top - p.bottom - 40) / 80);
  const y = p.top + (844 - p.top - p.bottom) / 2 + 40 * k;
  assert.ok(y + 20 <= 150, `${y}`);
});

test("no box: the free part", () => {
  assert.deepEqual(clearOf([100, 100], 99, free, room, [], map), free);
});
