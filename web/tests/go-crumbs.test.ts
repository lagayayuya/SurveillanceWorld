// The breadcrumb's places (go/crumbs.ts) and a place's short name (arrondissements.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { shortPlace } from "../src/arrondissements.ts";
import { type PlaceNames, placeSteps } from "../src/go/crumbs.ts";

const labels = (p: PlaceNames) => placeSteps(p).map((s) => s.label);

test("a commune: its département, then it", () => {
  const p = { code: "69256", name: "Vaulx-en-Velin", dep: "69", depName: "Rhône" };
  assert.deepEqual(placeSteps(p), [
    { label: "Rhône", dep: "69" },
    { label: "Vaulx-en-Velin", insee: "69256" },
  ]);
  // The names not read yet: the codes, never an empty step.
  assert.deepEqual(labels({ ...p, depName: null, name: null }), ["69", "69256"]);
});

test("an arrondissement: its city, then its number", () => {
  const p = {
    code: "69382",
    name: "Lyon 2e Arrondissement",
    dep: "69",
    depName: "Rhône",
    cityName: "Lyon",
  };
  assert.deepEqual(placeSteps(p), [
    { label: "Rhône", dep: "69" },
    { label: "Lyon", insee: "69123" },
    { label: "2e", insee: "69382" },
  ]);
  assert.deepEqual(labels({ ...p, cityName: null }), ["Rhône", "69123", "Lyon 2e"]);
});

test("Paris, a city and a département, is written once", () => {
  const paris = { dep: "75", depName: "Paris" };
  assert.deepEqual(
    placeSteps({
      ...paris,
      code: "75109",
      name: "Paris 9e Arrondissement",
      cityName: "Paris",
    }),
    [
      { label: "Paris", dep: "75" },
      { label: "9e", insee: "75109" },
    ],
  );
  assert.deepEqual(labels({ ...paris, code: "75056", name: "Paris" }), ["Paris"]);
  assert.deepEqual(placeSteps({ ...paris, code: "75", name: "Paris" }), [
    { label: "Paris", dep: "75" },
  ]);
});

test("a place's short name", () => {
  assert.equal(shortPlace("Paris 9e Arrondissement"), "Paris 9e");
  assert.equal(shortPlace("Marseille 1er Arrondissement"), "Marseille 1er");
  assert.equal(shortPlace("Bron"), "Bron");
});
