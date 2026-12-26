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

test("no box: the free part", () => {
  assert.deepEqual(clearOf([100, 100], 99, free, room, [], map), free);
});
