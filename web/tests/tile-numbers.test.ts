// The coordinates of a tile read by whole operations (scripts/tile-numbers.mjs): the same numbers as
// MapLibre's own reading, on the text of the version installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { wholeNumbers } from "../scripts/tile-numbers.mjs";

const file = new URL("../node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs", import.meta.url);
const reader = (code: string) => {
  const body = /readSVarint\(\)(\{[^}]*\})/.exec(code)?.[1];
  assert.ok(body);
  return new Function("n", `return (function ()${body}).call({ readVarint: () => n })`) as (
    n: number,
  ) => number;
};

test("the same number for each value a tile holds, of 32 bits or more", () => {
  const code = readFileSync(file, "utf8");
  const [own, whole] = [reader(code), reader(wholeNumbers(code))];
  const values = [0, 1, 2, 3, 4095, 4096, 8191, 8192, 2 ** 31 - 1, 2 ** 31, 2 ** 31 + 1];
  for (const n of [...values, 2 ** 32 - 2, 2 ** 32 - 1, 2 ** 32, 2 ** 32 + 1, 2 ** 53 - 2])
    assert.equal(whole(n), own(n), String(n));
  for (let n = 0; n < 5000; n++) assert.equal(whole(n), own(n));
});

test("a MapLibre whose text has changed stops the build", () => {
  assert.throws(() => wholeNumbers("class Pbf { readSVarint() { return 0; } }"), /tile-numbers/);
});
