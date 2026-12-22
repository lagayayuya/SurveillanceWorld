import assert from "node:assert/strict";
import { test } from "node:test";
import { keep } from "../src/go/crumbfit.ts";

// carte › Bouches-du-Rhône › Marseille › 8e › caméra
const CAMERA = [5, 16, 9, 2, 6];

test("room for all: nothing is cut", () => {
  assert.deepEqual(keep(CAMERA, 38), CAMERA);
});

test("the steps in the middle give way, the longest first; never « carte » nor the last", () => {
  assert.deepEqual(keep(CAMERA, 33), [5, 11, 9, 2, 6]);
  const kept = keep(CAMERA, 26);
  assert.equal(kept.reduce((a, b) => a + b), 26);
  assert.equal(kept[0], 5);
  assert.equal(kept[3], 2);
  assert.equal(kept[4], 6);
});

test("the last one only when the middle ones have nothing left to give", () => {
  assert.deepEqual(keep([5, 5, 45], 34), [5, 3, 26]);
  assert.deepEqual(keep([5, 45], 30), [5, 25]);
});
