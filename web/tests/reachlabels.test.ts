// The reach labels of the open camera (reachlabels.ts): each in the free part of the map, clear of
// the camera, of the page's boxes and of one another. Fictitious fields, at 1 px a metre.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Box, type LabelRoom, type Level, placeLabels } from "../src/reachlabels.ts";

const W = 800;
const H = 600;
const CAMERA = { x: W / 2, y: H / 2 };
/** A field all around, or towards the east (`cone`), of `r` metres. */
const band = (lv: number, r: number, cone = false): Level => {
  const outline: Level["outline"] = [];
  for (let a = cone ? 60 : 0; a <= (cone ? 120 : 360); a += 6) {
    const rad = (a * Math.PI) / 180;
    outline.push({
      x: CAMERA.x + r * Math.sin(rad),
      y: CAMERA.y - r * Math.cos(rad),
      d: r,
      bearing: a,
    });
  }
  return { lv, r, outline };
};
const SIZE: [number, number] = [120, 24];
const room = (obstacles: Box[] = [], box: Partial<Box> = {}): LabelRoom => ({
  left: 0,
  top: 0,
  right: W,
  bottom: H,
  ...box,
  obstacles,
  size: () => SIZE,
});
/** Where each label is drawn (layers.ts « focus-labels »: 31 px right of its point). */
const drawn = (bands: Level[], r: LabelRoom): Box[] =>
  placeLabels(bands, CAMERA, r).map(({ at }) => ({
    left: at.x + 31,
    right: at.x + 31 + SIZE[0],
    top: at.y - 12,
    bottom: at.y + 12,
  }));
const meet = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const FRAME: Box = { left: W / 2 - 31, right: W / 2 + 31, top: H / 2 - 31, bottom: H / 2 + 31 };

function apart(boxes: Box[], r: LabelRoom, what: string): void {
  boxes.forEach((b, i) => {
    assert.ok(!meet(b, FRAME), `${what}: label ${i} clear of the camera`);
    assert.ok(
      b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom,
      `${what}: label ${i} in the free part ${JSON.stringify(b)}`,
    );
    for (const o of r.obstacles) assert.ok(!meet(b, o), `${what}: label ${i} off the page's boxes`);
    for (const c of boxes.slice(i + 1)) assert.ok(!meet(b, c), `${what}: label ${i} off the next`);
  });
}

test("the three labels stand apart, off the camera, around and in a cone", () => {
  for (const cone of [false, true]) {
    const bands = [band(1, 56, cone), band(2, 12, cone), band(3, 6, cone)];
    const boxes = drawn(bands, room());
    assert.equal(boxes.length, 3);
    apart(boxes, room(), cone ? "cone" : "all around");
  }
});

test("a phone's strip of map, its buttons in a corner", () => {
  const r = room([{ left: 540, right: 590, top: 210, bottom: 260 }], {
    left: 220,
    right: 600,
    top: 200,
    bottom: 440,
  });
  const boxes = drawn([band(1, 56), band(2, 12), band(3, 6)], r);
  apart(boxes, r, "strip");
});

test("a label keeps clear of the other cameras where its field allows it", () => {
  const other = { left: 530, right: 580, top: 320, bottom: 360 };
  const [box] = drawn([band(1, 56)], { ...room(), cameras: [other] });
  assert.ok(!meet(box, other));
  // Covered everywhere: still where it is seen best, never out of the map.
  const all = { left: 0, right: W, top: 0, bottom: H };
  apart(drawn([band(1, 56)], { ...room(), cameras: [all] }), room(), "crowded");
});

test("other cameras all over one side: the label goes to the other", () => {
  for (const left of [true, false]) {
    const side = left
      ? { left: 0, right: CAMERA.x + 5, top: 0, bottom: H }
      : { left: CAMERA.x - 5, right: W, top: 0, bottom: H };
    const [box] = drawn([band(1, 56)], { ...room(), cameras: [side] });
    assert.ok(!meet(box, side), left ? "the right" : "the left");
  }
});

test("with room, a label stands where its reach is reached", () => {
  const [{ at }] = placeLabels([band(1, 150)], CAMERA, room());
  assert.ok(Math.abs(Math.hypot(at.x - CAMERA.x, at.y - CAMERA.y) - 150) < 1);
});
