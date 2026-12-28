// The build's cameras, placed (cameratable.ts): the positions file read back, the cameras of a
// view, what the filters test of each.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Cameras, type CameraTable, idsOf, inside, mercator, type PositionsFile } from "../src/cameratable.ts";

const TABLE: CameraTable = {
  ops: ["pri", "pub", "unk"],
  kinds: ["alpr", "dome"],
  o: [0, 1, 1, 2],
  k: [0, 1, 1, 1],
  fl: [3, 0, 4, 1],
  op: [-1, 7, -1, -1],
};
// Paris, Lyon, Paris (gone), no camera
const AT: PositionsFile = {
  build_id: "b",
  scale: 20_000,
  x: [47_000, 49_700, -49_700, 10],
  y: [977_000, -62_000, 62_000, 10],
  skip: [3],
  gone: [2],
};
const box = (w: number, s: number, e: number, n: number): [number, number][] => [
  mercator(w, n),
  mercator(e, n),
  mercator(e, s),
  mercator(w, s),
];

test("each camera stands where the file says, with what the filters test", () => {
  const c = new Cameras(TABLE, AT);
  assert.deepEqual([c.lng[0], c.lat[0]], [2.35, 48.85]);
  assert.deepEqual([c.lng[1], c.lat[1]], [4.835, 45.75]);
  assert.deepEqual(c.props(0), { o: "pri", k: "alpr", fl: 3, n: 0 });
  assert.deepEqual(c.props(1), { o: "pub", k: "dome", fl: 0, n: 1, op: 7 });
  assert.equal(c.props(2)?.gm, "1");
  assert.equal(c.props(3), null);
});

test("the cameras of a view: inside its outline, no camera left out, nothing that is none", () => {
  const c = new Cameras(TABLE, AT);
  assert.deepEqual(c.in(box(-5, 41, 9, 51)), [0, 1, 2]);
  assert.deepEqual(c.in(box(2, 48, 3, 49)), [0, 2]);
  assert.deepEqual(c.in(box(4, 45, 5, 46)), [1]);
  // a turned map's view is no box: its corners, either way round
  const lozenge = [mercator(2.35, 49), mercator(2.6, 48.8), mercator(2.35, 48.6), mercator(2.1, 48.8)];
  assert.equal(inside(lozenge)(...mercator(2.35, 48.85)), true);
  assert.equal(inside([...lozenge].reverse())(...mercator(2.35, 48.85)), true);
  assert.equal(inside(lozenge)(...mercator(2.55, 48.95)), false);
});

test("a positions file of another build is refused", () => {
  assert.throws(() => new Cameras(TABLE, { ...AT, x: [1], y: [1] }), /4 cameras/);
});

test("ids are read back from their differences, those of no OSM node as they are", () => {
  assert.deepEqual(idsOf([10, 15, "w3", -5]), ["n10", "n25", "w3", "n20"]);
});

test("a camera of the living layer has its number by its place, by its id where two share one", () => {
  const five: CameraTable = { ops: ["pub"], kinds: ["dome"], o: [0, 0, 0, 0, 0], k: [0, 0, 0, 0, 0], fl: [0, 0, 0, 0, 0], op: [-1, -1, -1, -1, -1] };
  // 0 and 1 on one place, 2 alone, 3 half a step from 4 (written on 5, read as 6), all at 49° N.
  const c = new Cameras(five, {
    build_id: "b",
    scale: 20_000,
    x: [40_000, 0, 3, 2, 1],
    y: [980_000, 0, 0, 0, 0],
    skip: [],
    gone: [],
    shared: [0, 1, 2, 1],
    id: [10, 15, "w3", -5],
  });
  const east = (steps: number): [number, number] => [2 + steps / 20_000, 49];
  assert.equal(c.numberOf("n10", east(0)), 0);
  assert.equal(c.numberOf("n25", east(0.2)), 1);
  assert.equal(c.numberOf("n77", east(3)), 2, "alone there: no id needed");
  assert.equal(c.numberOf("w3", east(5.5)), 3);
  assert.equal(c.numberOf("n20", east(6)), 4);
  assert.equal(c.numberOf("n99", east(0)), null, "none of the two there: neither goes");
  assert.equal(c.numberOf("n10", east(40)), null, "nothing there");
  // A file made before the ids: where two share a place, none rather than the wrong one.
  const old = new Cameras(five, { build_id: "b", scale: 20_000, x: [40_000, 0, 3, 2, 1], y: [980_000, 0, 0, 0, 0], skip: [], gone: [] });
  assert.equal(old.numberOf("n10", east(0)), null);
  assert.equal(old.numberOf("n77", east(3)), 2);
});
