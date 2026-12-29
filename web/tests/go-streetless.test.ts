// What the cameras that colour no street film (src/go/streetless.ts): the file read as
// lacarte_jeu.streetless writes it (tests/test_game_streetless.py), and which of them are drawn.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { LanesFile } from "../src/go/lanes.ts";
import type { StreetlessFile } from "../src/go/streetless.ts";

register("./index-flag-hooks.mjs", import.meta.url);
const { lanesIn, lanesOf } = await import("../src/go/lanes.ts");
const { camerasOf, camerasShown, lanesShown } = await import("../src/go/streetless.ts");
const { keptAt } = await import("../src/go/filtres/points.ts");
const { Cameras } = await import("../src/cameratable.ts");
const { sinceBuild } = await import("../src/go/live.ts");

const FILE: StreetlessFile = {
  build_id: "b",
  scale: 20_000,
  always: 2,
  last: 1,
  n: [2, 1, 3, -5],
  id: [30, 10, "c0123456789ab", -20],
  x: [40_000, 20, -20, 5],
  y: [980_000, -40, 0, 0],
  areas: ["14001", "27067"],
  a: [-1, 0, 1, 1],
  fine: 5,
  s: [[[1, -10, 20, 100, 0, 0, -50], [3, 0, 0, 100, 0]], [[0]], [[2, 0, 0, 1, 0]], []],
  p: [[[0]], [], [], [[1, 0, 0, 1, 0]]],
  lanes: { "14": [-1, 48, 1, 50] },
};

test("each camera's id, number, place and commune, from the differences", () => {
  assert.deepEqual(camerasOf(FILE).map(({ films: _, ...d }) => d), [
    { id: "n30", n: 2, at: [2, 49], area: null, in: "both" },
    { id: "n40", n: 3, at: [2.001, 48.998], area: "14001", in: "both" },
    { id: "c0123456789ab", n: 6, at: [2, 48.998], area: "27067", in: "standard" },
    { id: "n20", n: 1, at: [2.00025, 48.998], area: "27067", in: "prudent" },
  ]);
});

test("what each films, by estimate: pieces of way, or a dot", () => {
  const [a, b, , d] = camerasOf(FILE);
  assert.deepEqual(a.films(1), [
    { lv: 1, line: [[1.9999, 49.0002], [2.0009, 49.0002], [2.0009, 48.9997]] },
    { lv: 3, line: [[2, 49], [2.001, 49]] },
  ]);
  assert.equal(a.films(2), "dot");
  assert.equal(b.films(1), "dot");
  assert.deepEqual(b.films(2), []);
  assert.deepEqual(d.films(2), [{ lv: 1, line: [[2.00025, 48.998], [2.00026, 48.998]] }]);
});

const LANES: LanesFile = {
  build_id: "b",
  scale: 100_000,
  n: [2, 1],
  id: [30, 10],
  areas: ["14001"],
  a: [0, -1],
  l: [
    [0, [1, 6], 200_000, 4_900_000, 10, 0, 0, 10],
    [1, [7], 0, 0, 1, 1],
    [2, [2], 5, 5, 3, 0],
  ],
};

test("a way the map does not measure is drawn while one camera that films it is, at its level", () => {
  const all = lanesOf(LANES);
  assert.deepEqual(all[0].line, [[2, 49], [2.0001, 49], [2.0001, 49.0001]]);
  // Each piece from the end of the one before.
  assert.deepEqual([all[1].line, all[1].c, all[0].c], [[[2.0001, 49.0001], [2.00011, 49.00011]], "minor", undefined]);
  const [n30, n40] = [{ id: "n30", n: 2, area: "14001" }, { id: "n40", n: 3, area: null }];
  assert.deepEqual(all[0].cameras, [{ of: n30, lv: 1 }, { of: n40, lv: 2 }]);
  const shown = (...a: Parameters<typeof lanesShown> extends [unknown, ...infer R] ? R : never) =>
    lanesShown(all, ...a).map((l) => [all.findIndex((o) => o.line === l.line), l.lv]);
  const none = new Set<string>();
  const every = { est: 1, keeps: null };
  assert.deepEqual(shown(every, none, []), [[0, 2], [1, 3], [2, 2]]);
  // One of the two that film the first removed or moved: the other still does, at its own level.
  assert.deepEqual(shown(every, new Set(["n40"]), []), [[0, 1], [2, 2]]);
  assert.deepEqual(shown(every, new Set(["n30", "n40"]), []), []);
  assert.deepEqual(shown(every, none, ["14001"]), [[0, 1], [2, 2]]);
  assert.deepEqual(shown({ est: 1, keeps: (c) => c.n === 3 }, none, []), [[0, 2], [1, 3]]);
});

test("the files of lanes asked for: those whose ways may be in view", () => {
  const all = { "14": [-1, 48.7, 0.5, 49.5], "27": [0.2, 48.6, 1.8, 49.5] } as Record<string, [number, number, number, number]>;
  assert.deepEqual(lanesIn(all, [0.3, 49, 0.4, 49.1]), ["14", "27"]);
  assert.deepEqual(lanesIn(all, [1, 49, 1.1, 49.1]), ["27"]);
  assert.deepEqual(lanesIn(all, [3, 49, 3.1, 49.1]), []);
});

test("a file of before, the cameras' places alone, draws nothing and breaks nothing", () => {
  const { fine: _, s: __, p: ___, lanes: ____, ...before } = FILE;
  assert.deepEqual(camerasOf(before).flatMap((c) => [c.films(1), c.films(2)]).flat(), []);
});

test("a camera follows the estimate, the open commune, the filters, and leaves once gone", () => {
  const all = camerasOf(FILE);
  const every = { est: 1, keeps: null };
  const ids = (...a: Parameters<typeof camerasShown> extends [unknown, ...infer R] ? R : never) =>
    camerasShown(all, ...a).map((d) => d.id);
  const none = new Set<string>();
  assert.deepEqual(ids(every, none, []), ["n30", "n40", "c0123456789ab"]);
  // « Prudent » colours a street for the added one, and loses the one « Standard » colours for n20.
  assert.deepEqual(ids({ est: 2, keeps: null }, none, []), ["n30", "n40", "n20"]);
  assert.deepEqual(ids(every, none, ["27067"]), ["c0123456789ab"]);
  assert.deepEqual(ids(every, new Set(["n40", "n20"]), []), ["n30", "c0123456789ab"]);
  assert.deepEqual(ids({ est: 1, keeps: (d) => d.n === 3 }, none, []), ["n40"]);
});

// Under a filter, from afar: three domes and a tube of the build, two of the domes on one place.
const CAMS = new Cameras(
  { ops: ["pub", "pri"], kinds: ["dome", "tube"], o: [0, 1, 0, 0], k: [0, 0, 0, 1], fl: [0, 0, 0, 0], op: [-1, -1, -1, -1] },
  { build_id: "b", scale: 20_000, x: [40_000, 0, 20, 20], y: [980_000, 0, 0, 0], skip: [], gone: [], shared: [0, 1], id: [10, 15] },
);
const domes = (p: { k: string }) => p.k === "dome";
const live = (c: string, at: [number, number], p: object) =>
  [c, { at, p: { c, k: "dome", added: false, moved: false, reshaped: false, removed: false, name: null, ...p } }] as const;

test("a camera deleted since the build has no dot under a filter either, and has it back once restored", () => {
  assert.deepEqual(keptAt(CAMS, domes, sinceBuild(new Map())), [[2, 49], [2, 49], [2.001, 49]]);
  // Deleted by the team, taken away on a request or confirmed gone: one word, « removed ».
  const gone = sinceBuild(new Map([live("n25", [2, 49], { removed: true }), live("n77", [2.001, 49], { removed: true })]));
  assert.deepEqual(gone.left.map((c) => c.id), ["n25", "n77"]);
  assert.deepEqual(keptAt(CAMS, domes, gone), [[2, 49]]);
  // The private one of the two on that place went: « publiques » keeps the other.
  assert.deepEqual(keptAt(CAMS, (p: { o: string }) => p.o === "pub", gone), [[2, 49], [2.002, 49]]);
  // Moved, then taken away: the build has it where it was.
  const later = sinceBuild(new Map([live("n77", [2.5, 49], { moved: true, removed: true, from: [2.001, 49] })]));
  assert.deepEqual(keptAt(CAMS, domes, later), [[2, 49], [2, 49]]);
});

test("moved or added since the build, a camera a filter keeps is a dot where it is now", () => {
  const since = sinceBuild(new Map([
    live("n77", [2.5, 49], { moved: true, from: [2.001, 49], o: "pub" }),
    live("c0123456789ab", [2.6, 49], { added: true }),
    live("c0123456789ac", [2.7, 49], { added: true, k: "tube" }),
    live("n10", [2, 49], { reshaped: true }),
  ]));
  assert.deepEqual(keptAt(CAMS, domes, since), [[2, 49], [2, 49], [2.5, 49], [2.6, 49]]);
});
