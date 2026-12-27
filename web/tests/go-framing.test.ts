// How an open area steps aside from the legend and the buttons (go/commune/aside.ts), on the
// numbers of a 1440 × 900 window with its panel open and of a 390 × 844 phone. The areas come in at
// 69 % of the free part at most, as framing.ts sizes them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aside, type Box, risen } from "../src/go/commune/aside.ts";

const FREE: Box = { left: 0, top: 40, right: 940, bottom: 873 };
const LEGEND: Box = { left: 24, top: 720, right: 494, bottom: 861 };
const BUTTONS: Box = { left: 722, top: 770, right: 916, bottom: 861 };
const placed = (w: number, h: number, free: Box, obstacles: Box[]) => {
  const { scale, dx, dy } = aside(w, h, free, obstacles);
  const [cx, cy] = [(free.left + free.right) / 2 + dx, (free.top + free.bottom) / 2 + dy];
  return {
    left: cx - (w * scale) / 2,
    right: cx + (w * scale) / 2,
    top: cy - (h * scale) / 2,
    bottom: cy + (h * scale) / 2,
    off: Math.max(Math.abs(dx) / (free.right - free.left), Math.abs(dy) / (free.bottom - free.top)),
    fill: Math.max((w * scale) / (free.right - free.left), (h * scale) / (free.bottom - free.top)),
  };
};

test("nothing in the way: neither moved nor made smaller", () => {
  assert.deepEqual(aside(440, 575, FREE, []), { scale: 1, dx: 0, dy: 0 });
  // Wide and low: the legend is under it.
  assert.deepEqual(aside(648, 380, FREE, [LEGEND, BUTTONS]), { scale: 1, dx: 0, dy: 0 });
});

test("a tall area's south comes out from behind the legend, still in the middle and close", () => {
  const p = placed(440, 575, FREE, [LEGEND, BUTTONS]);
  assert.ok(p.bottom <= LEGEND.top, `its south at ${p.bottom}, the legend at ${LEGEND.top}`);
  assert.ok(p.off <= 0.04 && p.fill >= 0.65 && p.top >= FREE.top, JSON.stringify(p));
});

test("a low window, the legend over half the map: further up, whole above it, clear of the bar", () => {
  // 1280 × 720, its panel open; a commune's legend is 141 px high.
  const free: Box = { left: 0, top: 40, right: 776, bottom: 693 };
  const legend: Box = { left: 24, top: 540, right: 494, bottom: 681 };
  for (const [w, h] of [
    [260, 450],
    [330, 450],
    [535, 450],
  ]) {
    const p = placed(w, h, free, [legend, { left: 556, top: 590, right: 750, bottom: 681 }]);
    assert.ok(p.bottom <= legend.top, `its south at ${p.bottom}, the legend at ${legend.top}`);
    assert.ok(p.top >= free.top + 16 && p.fill >= 0.6 && p.off <= 0.12, JSON.stringify(p));
  }
  // The same box beside the area: nothing to rise for.
  assert.equal(aside(200, 450, free, [{ ...legend, right: 280 }]).dy, 0);
});

test("a common laptop's window, a long name on two lines: whole above the legend, smaller for it", () => {
  // 1366 × 657, its panel open; the legend of a commune, its name on one line then on two.
  const free: Box = { left: 0, top: 40, right: 862, bottom: 630 };
  for (const top of [477, 458])
    for (const [w, h] of [
      [240, 407],
      [330, 407],
      [560, 407],
    ]) {
      const legend: Box = { left: 24, top, right: 494, bottom: 618 };
      const p = placed(w, h, free, [legend, { left: 642, top: 527, right: 836, bottom: 618 }]);
      assert.ok(p.bottom <= legend.top, `its south at ${p.bottom}, the legend at ${legend.top}`);
      assert.ok(p.top >= free.top + 16 && p.fill >= 0.5 && p.off <= 0.121, JSON.stringify(p));
    }
});

test("no room to clear it: never smaller than six tenths, never off the middle", () => {
  for (const [w, h] of [
    [648, 575],
    [230, 239],
    [269, 239],
  ]) {
    const phone: Box = { left: 0, top: 48, right: 390, bottom: 395 };
    const free = w > 390 ? FREE : phone;
    const p = placed(w, h, free, [{ left: 252, top: 339, right: 378, bottom: 383 }, LEGEND]);
    assert.ok(p.off <= 0.04 && p.fill >= 0.595, JSON.stringify(p));
  }
});

test("a button at the foot of the map counts where the phone's sheet will leave it", () => {
  const low = { left: 252, right: 378, top: 761, bottom: 805 };
  assert.deepEqual(risen(low, 395), { left: 252, right: 378, top: 339, bottom: 383 });
  assert.deepEqual(risen({ ...low, top: 339, bottom: 383 }, 395), { ...low, top: 339, bottom: 383 });
});
