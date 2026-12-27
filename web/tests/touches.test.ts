// The fingers on the map (src/touches.ts): one whose lift was lost does not hold the map.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { Touches } from "../src/touches.ts";

const AT = { x: 10, y: 20, t: 0 };

test("a tap: down, up, nothing left", () => {
  const t = new Touches();
  t.down(1, AT, true);
  assert.equal(t.size, 1);
  assert.deepEqual(t.up(1), { ...AT, pinch: false });
  assert.equal(t.size, 0);
  assert.equal(t.up(1), null);
});

test("two fingers are a pinch until both have lifted", () => {
  const t = new Touches();
  t.down(1, AT, true);
  t.down(2, AT, false);
  assert.equal(t.up(1)?.pinch, true);
  assert.equal(t.up(2)?.pinch, true);
  t.down(3, AT, true);
  assert.equal(t.up(3)?.pinch, false);
});

test("a lift that never came: the next gesture's first finger is alone", () => {
  const t = new Touches();
  t.down(1, AT, true);
  t.down(2, AT, true);
  assert.equal(t.size, 1);
  assert.equal(t.up(2)?.pinch, false);
  assert.equal(t.size, 0);
});

test("the page left, or no finger on the screen: all forgotten", () => {
  const t = new Touches();
  t.down(1, AT, true);
  t.down(2, AT, false);
  assert.equal(t.clear(), true);
  assert.equal(t.size, 0);
  assert.equal(t.pinch, false);
  assert.equal(t.clear(), false);
});
