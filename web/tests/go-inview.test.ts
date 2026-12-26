// Is a territory still on the map (src/go/commune/inview.ts): its shape, not its frame.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const { areaInView, boxesMeet, shapeMeets, spans } = await import(
  "../src/go/commune/inview.ts"
);
const { isPart } = await import("../src/go/commune/model.ts");

// An L: its frame is 0..10 by 0..10, its upper right quarter is a neighbour's.
const L: [number, number][][][] = [
  [
    [
      [0, 0],
      [10, 0],
      [10, 5],
      [5, 5],
      [5, 10],
      [0, 10],
      [0, 0],
    ],
  ],
];

test("a neighbour's corner inside its frame does not show it", () => {
  assert.equal(boxesMeet([0, 0, 10, 10], [7, 7, 9, 9]), true);
  assert.equal(shapeMeets(L, [7, 7, 9, 9]), false);
  assert.equal(shapeMeets(L, [4, 4, 9, 9]), true, "a corner of it");
  assert.equal(shapeMeets(L, [1, 1, 2, 2]), true, "the view inside it");
  assert.equal(shapeMeets(L, [-5, -5, 20, 20]), true, "it inside the view");
  assert.equal(shapeMeets(L, [11, 0, 12, 5]), false);
});

test("a piece of it is not kept as its shape", () => {
  assert.equal(spans(L, [0, 0, 10, 10]), true);
  assert.equal(spans(L, [0, 0, 30, 10]), false);
  assert.equal(spans([], [0, 0, 10, 10]), false);
});

test("a city by its arrondissements, a département by its communes", () => {
  assert.equal(isPart("75109", "75056", false), true);
  assert.equal(isPart("75109", "75108", false), false);
  assert.equal(isPart("27681", "27", true), true);
  assert.equal(isPart("2A004", "2A", true), true);
  assert.equal(isPart("28001", "27", true), false);
});

test("off its frame: gone at once; nothing to tell by: it shows", () => {
  const map = {
    unproject: ([x, y]: [number, number]) => ({ lng: x, lat: -y }),
    getZoom: () => 18,
    getLayer: () => undefined,
  };
  const view: [number, number, number, number] = [0, 0, 10, 10];
  assert.equal(areaInView(map as never, "1", false, view, [20, -10, 30, 0]), false);
  assert.equal(areaInView(map as never, "1", false, view, [5, -10, 30, 0]), true);
  assert.equal(areaInView(map as never, "1", false, view, null), true);
});
