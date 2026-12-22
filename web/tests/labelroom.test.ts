import assert from "node:assert/strict";
import { test } from "node:test";
import { CELL, edges } from "../src/labelroom.ts";

const box = (left: number, top: number, w: number, h: number) => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

test("the blank squares cover a box's edges, and stay on it", () => {
  const b = box(100, 200, 470, 110);
  const cells = edges([b], [1440, 900]);
  for (const [x, y] of cells) {
    assert.ok(x - CELL / 2 >= b.left - 1e-9 && x + CELL / 2 <= b.right + 1e-9, `x ${x}`);
    assert.ok(y - CELL / 2 >= b.top - 1e-9 && y + CELL / 2 <= b.bottom + 1e-9, `y ${y}`);
  }
  const covered = (x: number, y: number) =>
    cells.some(([cx, cy]) => Math.abs(cx - x) <= CELL / 2 + 1e-9 && Math.abs(cy - y) <= CELL / 2 + 1e-9);
  for (let x = b.left; x <= b.right; x += 5) assert.ok(covered(x, b.top) && covered(x, b.bottom));
  for (let y = b.top; y <= b.bottom; y += 5) assert.ok(covered(b.left, y) && covered(b.right, y));
});

test("a button smaller than a square has one, a box off the map none, a panel only its edges", () => {
  assert.deepEqual(edges([box(10, 10, 30, 24)], [390, 844]), [[25, 22]]);
  assert.deepEqual(edges([box(400, 10, 30, 24)], [390, 844]), []);
  const panel = edges([box(940, 40, 500, 860)], [1440, 900]);
  assert.ok(panel.length < 100, String(panel.length));
});
