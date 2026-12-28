// Where the map frames an area (go/commune/frames.ts): its département's places file says it, the
// whole country's index is read only for a file that does not, and a read that failed is no answer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Frames, frames, framesOf } from "../src/go/commune/frames.ts";
import { type AreaIndex, unitsOf } from "../src/go/commune/model.ts";
import type { PlacesFile } from "../src/go/data.ts";

const commune = (name: string, frame?: number[], parent?: string) => ({ name, frame, parent });
const PARIS = {
  departement: { code: "75", name: "Paris", frame: [2.2, 48.8, 2.5, 48.9] },
  communes: {
    "75056": commune("Paris"),
    "75101": commune("Paris 1er Arrondissement", [2.32, 48.85, 2.35, 48.87], "75056"),
    "75102": commune("Paris 2e Arrondissement", [2.33, 48.86, 2.36, 48.88], "75056"),
  },
} as unknown as PlacesFile;
/** The same, as made before the frames were in it. */
const OLD = {
  departement: { code: "92", name: "Hauts-de-Seine" },
  communes: { "92026": commune("Courbevoie") },
} as unknown as PlacesFile;
const WHOLE: AreaIndex = { "92026": ["Courbevoie", "92", [2.23, 48.88, 2.27, 48.91]] };

test("a places file gives its areas' frames, a city its arrondissements'", async () => {
  let whole = 0;
  const f: Frames = frames(
    async () => PARIS,
    async () => {
      whole++;
      return WHOLE;
    },
  );
  assert.equal(f.known("75056"), null);
  const areas = await f.of("75");
  assert.deepEqual(f.known("75"), [2.2, 48.8, 2.5, 48.9]);
  assert.deepEqual(f.known("75101"), [2.32, 48.85, 2.35, 48.87]);
  assert.deepEqual(f.known("75056"), [2.32, 48.85, 2.36, 48.88]);
  assert.deepEqual(unitsOf(areas ?? {}, "75056"), ["75101", "75102"]);
  assert.equal(whole, 0);
  assert.equal(framesOf(OLD), null);
});

test("without frames in it, or without the file, the whole index", async () => {
  const f = frames(
    async (dep) => (dep === "92" ? OLD : null),
    async () => WHOLE,
  );
  await f.of("92");
  assert.deepEqual(f.known("92026"), [2.23, 48.88, 2.27, 48.91]);
  assert.ok(await f.of("99"));
});

test("overseas has no file and nothing is asked in its place", async () => {
  const f = frames(
    async () => null,
    () => assert.fail("the whole index was read"),
  );
  assert.deepEqual(await f.of("971"), {});
});

test("a read that failed is no answer: the next one asks again", async () => {
  let up = false;
  const f = frames(
    async () => (up ? PARIS : null),
    async () => null,
  );
  assert.equal(await f.of("75"), null);
  assert.equal(f.known("75101"), null);
  up = true;
  assert.ok(await f.of("75"));
  assert.ok(f.known("75101"));
});
