// The tiles kept with a commune (web/src/offline/cover.ts), on the same fixture as the weights'
// (tests/test_kept.py).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Archive, around, cover, covers, type Frame, span, ZOOMS } from "../src/offline/cover.ts";

const fixture: {
  zooms: Record<string, [number, number]>;
  frames: { name: string; frame: Frame; tiles: Record<string, Frame> }[];
} = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/kept-cover.json", import.meta.url), "utf8"),
);

test("the tiles of a frame are those the weight counts", () => {
  assert.deepEqual(ZOOMS, fixture.zooms);
  for (const { name, frame, tiles } of fixture.frames)
    for (const [z, want] of Object.entries(tiles)) assert.deepEqual(span(frame, Number(z)), want, name);
});

test("every tile given is one covered, and no other", () => {
  for (const { frame } of fixture.frames)
    for (const archive of Object.keys(ZOOMS) as Archive[]) {
      const [first, last] = ZOOMS[archive];
      const all = [...cover(archive, frame)];
      assert.ok(all.every(([z, x, y]) => z >= first && z <= last && covers(archive, frame, z, x, y)));
      const [x0, y0, x1, y1] = span(frame, last);
      assert.equal(all.filter(([z]) => z === last).length, (x1 - x0 + 1) * (y1 - y0 + 1));
      assert.equal(covers(archive, frame, last, x0 - 1, y0), false);
      assert.equal(covers(archive, frame, last + 1, x0 * 2, y0 * 2), false);
    }
});

const ARLES: Frame = [4.4262, 43.32771, 4.87635, 43.76042];
test("the box asked about holds every camera the kept tiles draw, a field's reach past them", () => {
  const north = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** 15))) * 180) / Math.PI;
  const reach = Number(
    /^max_range_m: (\d+)/m.exec(readFileSync(new URL("../../rules/optics.yaml", import.meta.url), "utf8"))?.[1],
  );
  for (const frame of [...fixture.frames.map((f) => f.frame), ARLES]) {
    const [w, s, e, n] = around(frame);
    const [x0, y0, x1, y1] = span(frame, 15);
    const [dx, dy] = [(reach / 111_320) / Math.cos((n * Math.PI) / 180), reach / 110_500];
    const lng = (x: number) => (x / 2 ** 15) * 360 - 180;
    assert.ok(w <= lng(x0) - dx && e >= lng(x1 + 1) + dx, `${w} ${lng(x0)}`);
    assert.ok(s <= north(y1 + 1) - dy && n >= north(y0) + dy);
    assert.ok(w > lng(x0) - 0.01 && n < north(y0) + 0.01, "and little more");
  }
});

test("the API takes the box of the widest commune of France", () => {
  const app = readFileSync(new URL("../../pipeline/lacarte/api/app.py", import.meta.url), "utf8");
  const most = Number(/^BBOX_MAX_DEG2 = ([\d.]+)/m.exec(app)?.[1]);
  const [w, s, e, n] = around(ARLES);
  assert.ok((e - w) * (n - s) < most, `${(e - w) * (n - s)}`);
});
