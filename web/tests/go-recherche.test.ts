// The search's pure part (go/recherche/model.ts): the match drawn apart, ↑ ↓ round the ends.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cut, step } from "../src/go/recherche/model.ts";

test("the match is cut out of the name, nothing when it does not fit", () => {
  assert.deepEqual(cut("Sainte-Foy-lès-Ville", [15, 20]), ["Sainte-Foy-lès-", "Ville", ""]);
  assert.deepEqual(cut("Ville", [0, 3]), ["", "Vil", "le"]);
  assert.deepEqual(cut("Ville", null), ["Ville", "", ""]);
  assert.deepEqual(cut("Ville", [3, 9]), ["Ville", "", ""]);
  assert.deepEqual(cut("Ville", [2, 2]), ["Ville", "", ""]);
});

test("↑ and ↓ go round the rows; none, nothing", () => {
  assert.equal(step(0, 1, 3), 1);
  assert.equal(step(2, 1, 3), 0);
  assert.equal(step(0, -1, 3), 2);
  assert.equal(step(0, 1, 0), 0);
});
