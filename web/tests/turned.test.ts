// What the screen shows of a turned map (src/go/turned.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { has, holds, shows, spanOf, turnedTo, type View } from "../src/go/turned.ts";

/** A screen `w` × `h` around (0, 0), the map turned to `bearing`. */
const view = (w: number, h: number, bearing: number): View => {
  const a = (bearing * Math.PI) / 180;
  const corners = (
    [
      [-w / 2, h / 2],
      [w / 2, h / 2],
      [w / 2, -h / 2],
      [-w / 2, -h / 2],
    ] as [number, number][]
  ).map(([x, y]): [number, number] => [
    x * Math.cos(a) + y * Math.sin(a),
    -x * Math.sin(a) + y * Math.cos(a),
  ]);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { corners, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
};
const near = (x: number, y: number, r = 0.1): [number, number, number, number] => [
  x - r,
  y - r,
  x + r,
  y + r,
];

test("north up, the view is its box", () => {
  const v = view(4, 8, 0);
  assert.ok(has(v, [1.9, 3.9]) && !has(v, [2.1, 0]));
  assert.ok(holds(v, near(1.8, 3.8)) && !holds(v, near(2, 0)));
  assert.ok(shows(v, near(2, 0)) && !shows(v, near(2.2, 0)));
});

test("turned, the corners of the box around it are not on the screen", () => {
  for (const bearing of [40, -40, 130, 220]) {
    const v = view(4, 8, bearing);
    const [, , e, n] = v.box;
    assert.ok(has(v, [0, 0]) && holds(v, near(0, 0)) && shows(v, near(0, 0)));
    for (const at of [
      [e - 0.2, n - 0.2],
      [0.2 - e, n - 0.2],
    ] as [number, number][])
      assert.ok(!has(v, at) && !holds(v, near(...at)) && !shows(v, near(...at)), `${bearing}`);
  }
  // Half a turn: the same box, the corners the other way round.
  const v = view(4, 8, 180);
  assert.ok(has(v, [1.9, -3.9]) && !has(v, [2.1, 0]));
  // Wider than the screen, it shows and is not held.
  assert.ok(shows(view(4, 8, 40), near(0, 0, 50)) && !holds(view(4, 8, 40), near(0, 0, 50)));
});

test("a vector of the screen, the map turned: what was up goes left when the map turns east", () => {
  const { x, y } = turnedTo({ x: 0, y: -10 }, 0, 90);
  assert.ok(Math.abs(x + 10) < 1e-9 && Math.abs(y) < 1e-9);
  const back = turnedTo({ x, y }, 90, 0);
  assert.ok(Math.abs(back.x) < 1e-9 && Math.abs(back.y + 10) < 1e-9);
});

test("the ground a turned screen spans", () => {
  const near = ([a, b]: [number, number], [c, d]: [number, number]) =>
    assert.ok(Math.hypot(a - c, b - d) < 1e-6);
  near(spanOf(4, 8, 0), [4, 8]);
  near(spanOf(4, 8, 180), [4, 8]);
  near(spanOf(4, 8, -90), [8, 4]);
});
