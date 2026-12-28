// The order the map's layers are drawn in (src/layers.ts stacked): the areas' colours over the
// streets and their names, under the names of towns, the open area's outline and the cameras.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { layers as basemapLayers, namedFlavor } from "@protomaps/basemaps";

register("./index-flag-hooks.mjs", import.meta.url);
Object.assign(globalThis, {
  document: { documentElement: { dataset: { ui: "go" } } },
  getComputedStyle: () => ({
    getPropertyValue: (name: string) => (/opacity/.test(name) ? "0.5" : "#123456"),
  }),
  window: globalThis,
  matchMedia: () => ({ matches: false }),
});
const { firstPlace, stacked, surveillanceLayers } = await import("../src/layers.ts");

const breaks = { communes: [5, 15, 30, 50] };
const all = stacked(
  basemapLayers("protomaps", namedFlavor("light"), { lang: "fr" }) as never,
  surveillanceLayers(breaks, { publicOnly: false, est: 1 }),
);
const order = all.map((l) => l.id);
const at = (id: string) => {
  const i = order.indexOf(id);
  assert.ok(i >= 0, `${id} is there`);
  return i;
};

test("below the communes' zoom, the country alone: no layer of the basemap, none of the areas'", () => {
  const shown = all.filter(
    (l) =>
      (l.minzoom ?? 0) < 7.5 &&
      l.type !== "background" &&
      l.layout?.visibility !== "none" &&
      "source" in l,
  );
  const sources = new Set(shown.map((l) => ("source" in l ? String(l.source) : "")));
  for (const tiles of ["protomaps", "admin", "admin7", "admin-far"])
    assert.ok(!sources.has(tiles), `${tiles} is not asked for: ${shown.map((l) => l.id)}`);
  assert.ok(sources.has("france") && sources.has("france-classes"));
  // What is not the country is hidden there, under its colours; its neighbours are veiled closer,
  // their names with them.
  assert.ok(at("france-out") < at("france-land") && at("france-land") < at("france"));
  assert.ok(at("france") < at("communes") && at("france") < at("near"));
  assert.ok(at("france-hover") > at("communes") && at("france-towns") < at("places_locality"));
  assert.ok(at("abroad") > at("places_country") && at("abroad") < at("cameras"));
});

test("the sea has the ground's colour as the basemap comes, then its own: no line at sea", () => {
  const pale = all[at("sea-pale")] as unknown as {
    minzoom: number;
    maxzoom: number;
    filter: unknown;
    paint: Record<string, unknown>;
  };
  // Right above the water: under the land's roads and everything drawn at sea.
  assert.equal(at("sea-pale"), at("water") + 1);
  const ground = all.find((l) => l.type === "background")?.paint as Record<string, unknown>;
  assert.equal(pale.paint["fill-color"], ground["background-color"]);
  // Whole up to z9, gone at z13; the lakes and the rivers keep their colour throughout.
  const fade = ["interpolate", ["linear"], ["zoom"], 9, 1, 13, 0];
  assert.deepEqual(pale.paint["fill-opacity"], fade);
  assert.deepEqual([pale.minzoom, pale.maxzoom], [8, 13]);
  assert.match(JSON.stringify(pale.filter), /"kind"\],"ocean"/);
});

test("a commune's colour hides its streets, whatever is drawn there, and not its name", () => {
  assert.equal(new Set(order).size, order.length, "no layer twice");
  const colours = ["france", "near", "communes-far", "communes", "communes-none", "communes-line"];
  const [low, high] = [Math.min(...colours.map(at)), Math.max(...colours.map(at))];
  for (const id of [
    ...["portions", "streets", "field-3", "focus-zone-3", "focus-streets", "buildings"],
    ...["roads_major-lifted", "roads_labels_minor", "roads_labels_major", "pois"],
    ...["places_subplace-within", "places_locality-within"],
  ])
    assert.ok(at(id) < low, `${id} under the colours`);
  for (const id of [
    ...["communes-hover", "communes-selected", "deps-selected", "cameras", "camera-selected"],
    ...["places_locality", "places_subplace", "places_region", "places_country"],
  ])
    assert.ok(at(id) > high, `${id} over the colours`);
  // Read over a colour as light or as dark as the basemap's grey: the ink, on a halo.
  for (const id of ["places_locality", "places_subplace"]) {
    const paint = all[at(id)]?.paint as Record<string, unknown>;
    assert.equal(paint["text-color"], "#123456", `${id} in the map's ink`);
    assert.equal(paint["text-halo-width"], 2);
  }
  // What goes under the names and over the colours goes there.
  const first = firstPlace(all);
  assert.ok(first && at(first) > at("deps-selected") && at(first) <= at("places_locality"));
});
