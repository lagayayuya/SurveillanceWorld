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
function apart(boxes: Box[], r: LabelRoom, what: string, { x, y } = CAMERA): void {
  const FRAME: Box = { left: x - 31, right: x + 31, top: y - 31, bottom: y + 31 };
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

test("crowded on a phone, a label is not taken for another level's", () => {
  // A full circle in a phone's strip, its buttons on the right, cameras around: no place for the
  // second reach at its own circle.
  const at = { x: 195, y: 220 };
  const circle = (lv: number, r: number): Level => {
    const outline: Level["outline"] = [];
    for (let a = 0; a <= 360; a += 6) {
      const [sin, cos] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
      outline.push({ x: at.x + r * 2.32 * sin, y: at.y - r * 2.32 * cos, d: r, bearing: a });
    }
    return { lv, r, outline };
  };
  const other = (x: number, y: number): Box => ({
    left: x - 15,
    right: x + 15,
    top: y - 12,
    bottom: y + 12,
  });
  const strip: LabelRoom = {
    left: 16,
    top: 60,
    right: 374,
    bottom: 384,
    obstacles: [
      { left: 334, top: 60, right: 378, bottom: 104 },
      { left: 252, top: 339, right: 378, bottom: 383 },
    ],
    cameras: [other(194, 163), other(209, 185), other(248, 290), other(92, 326)],
    size: () => [126, 24],
  };
  const boxes = placeLabels([circle(1, 56), circle(2, 12), circle(3, 6)], at, strip).map((l) => ({
    left: l.at.x + 31,
    right: l.at.x + 31 + 126,
    top: l.at.y - 12,
    bottom: l.at.y + 12,
  }));
  apart(boxes, strip, "crowded", at);
  const far = (b: Box) =>
    Math.hypot(
      Math.max(b.left - at.x, at.x - b.right, 0),
      Math.max(b.top - at.y, at.y - b.bottom, 0),
    );
  const [identifies, recognises, detects] = boxes.map(far);
  assert.ok(
    identifies <= recognises && recognises <= detects,
    `the farther the reach, the farther its label: ${boxes.map(far)}`,
  );
  // Neither of the two nearer ones out on the great circle's line.
  const line = circle(1, 56).outline;
  for (const b of boxes.slice(0, 2))
    assert.ok(
      far(b) < 50 ||
        !line.some((v) => v.x > b.left && v.x < b.right && v.y > b.top && v.y < b.bottom),
      JSON.stringify(b),
    );
});
