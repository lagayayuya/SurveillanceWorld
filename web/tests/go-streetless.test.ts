// The cameras that colour no street (src/go/streetless.ts): the file read as lacarte_jeu.streetless
// writes it (tests/test_game_streetless.py), and which of them are dots.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { StreetlessFile } from "../src/go/streetless.ts";

register("./index-flag-hooks.mjs", import.meta.url);
const { dotsOf, dotsShown } = await import("../src/go/streetless.ts");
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
};

test("each camera's id, number, place and commune, from the differences", () => {
  assert.deepEqual(dotsOf(FILE), [
    { id: "n30", n: 2, at: [2, 49], area: null, in: "both" },
    { id: "n40", n: 3, at: [2.001, 48.998], area: "14001", in: "both" },
    { id: "c0123456789ab", n: 6, at: [2, 48.998], area: "27067", in: "standard" },
    { id: "n20", n: 1, at: [2.00025, 48.998], area: "27067", in: "prudent" },
  ]);
});

test("a dot follows the estimate, the open commune, the filters, and leaves with its camera", () => {
  const dots = dotsOf(FILE);
  const all = { est: 1, keeps: null };
  const ids = (...a: Parameters<typeof dotsShown> extends [unknown, ...infer R] ? R : never) =>
    dotsShown(dots, ...a).map((d) => d.id);
  const none = new Set<string>();
  assert.deepEqual(ids(all, none, []), ["n30", "n40", "c0123456789ab"]);
  // « Prudent » colours a street for the added one, and loses the one « Standard » colours for n20.
  assert.deepEqual(ids({ est: 2, keeps: null }, none, []), ["n30", "n40", "n20"]);
  assert.deepEqual(ids(all, none, ["27067"]), ["c0123456789ab"]);
  assert.deepEqual(ids(all, new Set(["n40", "n20"]), []), ["n30", "c0123456789ab"]);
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
