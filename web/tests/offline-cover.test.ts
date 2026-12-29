// The tiles kept with a commune (web/src/offline/cover.ts), on the same fixture as the weights'
// (tests/test_kept.py).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Archive, cover, covers, type Frame, span, ZOOMS } from "../src/offline/cover.ts";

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
