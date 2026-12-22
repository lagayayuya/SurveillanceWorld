import assert from "node:assert/strict";
import { test } from "node:test";
import { rings, tilesAround } from "../src/mapedge.ts";

const FRANCE: [number, number, number, number] = [-6, 41, 10, 51.5];

test("the sides of the tiles that touch the bounds, by zoom", () => {
  assert.deepEqual(
    tilesAround(FRANCE, 5).map((v) => Math.round(v * 100) / 100),
    [-11.25, 40.98, 11.25, 55.78],
  );
  const near = tilesAround(FRANCE, 8);
  for (const [i, sign] of [-1, -1, 1, 1].entries())
    assert.ok((near[i] - FRANCE[i]) * sign >= 0, `side ${i}`);
});

test("from the bounds to those sides: nearly nothing, then the whole ground, past the last tile", () => {
  const all = rings(FRANCE, 5);
  const o = all.map((r) => r.properties.o);
  assert.deepEqual(o, [...o].sort((a, b) => a - b));
  assert.ok(o[0] < 0.02);
  assert.equal(o.at(-1), 1);
  // The country is in the first ring's hole, the last ring goes past the tiles.
  assert.deepEqual(all[0].geometry.coordinates[1][0], [FRANCE[0], FRANCE[1]]);
  assert.ok(all.at(-1)!.geometry.coordinates[0][0][0] < -11.25);
});
