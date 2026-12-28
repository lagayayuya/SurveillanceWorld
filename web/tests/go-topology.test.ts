// The country's shapes read back (src/go/topology.ts), as lacarte_jeu.france writes them
// (tests/test_game_france.py writes and reads the same).
import assert from "node:assert/strict";
import { test } from "node:test";
import { holds, numbers, outside, placeAt, shapesOf } from "../src/go/topology.ts";

/** lacarte_jeu.france letters(). */
function letters(list: number[]): string {
  let out = "";
  for (const n of list) {
    let v = n >= 0 ? n * 2 : -n * 2 - 1;
    while (v >= 32) {
      out += String.fromCharCode(((v & 31) | 32) + 63);
      v = Math.floor(v / 32);
    }
    out += String.fromCharCode(v + 63);
  }
  return out;
}

test("whole numbers in letters, small and large, both signs", () => {
  const list = [0, 1, -1, 15, 16, -16, -17, 511, 512, 131071, -4194303];
  assert.deepEqual(numbers(letters(list)), list);
  assert.equal(letters([0, 15]).length, 2);
});

// Two squares of four steps side by side: their shared side is one arc (0), from the top down.
const FILE = {
  bits: 4,
  arcs: letters([8, 4, 0, 4, /* 1: round the left one */ 0, 0, -4, 0, 0, -4, 4, 0, /* 2 */ 0, 0, 4, 0, 0, 4, -4, 0]),
  lengths: letters([2, 4, 4]),
  shapes: {
    land: letters([1, 1, 2, 2, 4 - 2]),
    // Keys that are numbers come first in an object, whatever the file's order.
    10: letters([1, 1, 2, 0, 2 - 0]),
    2: letters([1, 1, 2, 4, 1 - 4]),
  },
};
const at = (x: number, y: number) => placeAt(x, y, 4);

test("a shared border is walked one way by one shape, the other way by its neighbour", () => {
  const got = shapesOf(FILE);
  assert.deepEqual([...got.keys()], ["2", "10", "land"]);
  assert.deepEqual(got.get("10"), [[[at(8, 4), at(8, 8), at(4, 8), at(4, 4), at(8, 4)]]]);
  assert.deepEqual(got.get("2"), [[[at(8, 4), at(12, 4), at(12, 8), at(8, 8), at(8, 4)]]]);
  assert.equal(got.get("land")?.[0][0].length, 7);
});

test("inside the country, and all that is not it", () => {
  const land = shapesOf(FILE).get("land") ?? [];
  assert.ok(holds(land, at(6, 6)) && holds(land, at(10, 6)) && !holds(land, at(6, 10)));
  const hole = [at(5, 5), at(6, 5), at(6, 6), at(5, 5)] as [number, number][];
  const out = outside([[land[0][0], hole]]);
  assert.equal(out.length, 2);
  assert.equal(out[0].length, 2, "the world, the country cut out of it");
  assert.deepEqual(out[1], [hole], "and what the country goes around");
});

test("a place of the square is where the map puts it", () => {
  const [lon, lat] = placeAt(2 ** 16, 2 ** 16, 17);
  assert.ok(Math.abs(lon) < 1e-9 && Math.abs(lat) < 1e-9);
  assert.ok(Math.abs(placeAt(0, 0, 17)[1] - 85.0511) < 1e-3);
});
