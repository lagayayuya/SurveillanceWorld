// The cameras that colour no street (src/go/streetless.ts): the file read as lacarte_jeu.streetless
// writes it (tests/test_game_streetless.py), and which of them are dots.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { StreetlessFile } from "../src/go/streetless.ts";

register("./index-flag-hooks.mjs", import.meta.url);
const { dotsOf, dotsShown } = await import("../src/go/streetless.ts");

const FILE: StreetlessFile = {
  build_id: "b",
  scale: 20_000,
  always: 3,
  n: [2, 1, 3, -5],
  id: [30, 10, "c0123456789ab", -20],
  x: [40_000, 20, -20, 5],
  y: [980_000, -40, 0, 0],
  areas: ["14001", "27067"],
  a: [-1, 0, 1, 1],
};

test("each camera's id, number, place and commune, from the differences", () => {
  assert.deepEqual(dotsOf(FILE), [
    { id: "n30", n: 2, at: [2, 49], area: null, prudent: false },
    { id: "n40", n: 3, at: [2.001, 48.998], area: "14001", prudent: false },
    { id: "c0123456789ab", n: 6, at: [2, 48.998], area: "27067", prudent: false },
    { id: "n20", n: 1, at: [2.00025, 48.998], area: "27067", prudent: true },
  ]);
});

test("a dot follows the estimate, the open commune, the filters, and leaves with its camera", () => {
  const dots = dotsOf(FILE);
  const all = { est: 1, keeps: null };
  const ids = (...a: Parameters<typeof dotsShown> extends [unknown, ...infer R] ? R : never) =>
    dotsShown(dots, ...a).map((d) => d.id);
  const none = new Set<string>();
  assert.deepEqual(ids(all, none, []), ["n30", "n40", "c0123456789ab", "n20"]);
  // « Prudent » colours a street for n20.
  assert.deepEqual(ids({ est: 2, keeps: null }, none, []), ["n30", "n40", "c0123456789ab"]);
  assert.deepEqual(ids(all, none, ["27067"]), ["c0123456789ab", "n20"]);
  assert.deepEqual(ids(all, new Set(["n40", "n20"]), []), ["n30", "c0123456789ab"]);
  assert.deepEqual(ids({ est: 1, keeps: (d) => d.n === 3 }, none, []), ["n40"]);
});
