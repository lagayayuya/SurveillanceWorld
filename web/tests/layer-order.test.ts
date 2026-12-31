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
const { drawnBasemap, firstPlace, stacked, surveillanceLayers } = await import("../src/layers.ts");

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
  // What is not the country is hidden there, under its colours; closer, its neighbours are veiled,
  // under the names, each of them whole: clear in the country, pale beyond (next test).
  assert.ok(at("france-out") < at("france-land") && at("france-land") < at("france"));
  assert.ok(at("france") < at("communes") && at("france") < at("near"));
  assert.ok(at("france-hover") > at("communes") && at("france-towns") < at("places_locality"));
  assert.ok(at("abroad") > at("communes") && at("abroad") > at("france-towns"));
  for (const id of ["water_label_ocean", "places_locality", "places_country"])
    assert.ok(at("abroad") < at(id), `${id} over the veil`);
  assert.ok(at("abroad") < at("cameras"));
});

test("a name at the border is drawn whole: clear where it stands in France, pale beyond", async () => {
  const { featureFilter, validateStyleMin } = await import("@maplibre/maplibre-gl-style-spec");
  const { BASE_NAMES, knowCountry } = await import("../src/layers.ts");
  const PLACE_NAMES = /^(places_|earth_|water_label_)/;
  const light = () =>
    drawnBasemap(basemapLayers("protomaps", namedFlavor("light"), { lang: "fr" }) as never);
  const before = light().filter((l) => PLACE_NAMES.test(l.id));
  assert.ok(before.length >= 8);
  // A square country, 0° to 10° each way, with a hole of 1° in it (Monaco, Llívia).
  const ring = (w: number, e: number) => [[w, w], [e, w], [e, e], [w, e], [w, w]];
  knowCountry([[ring(0, 10), ring(4, 5)]] as never);
  const now = light();
  type Names = { id: string; filter: unknown[]; paint: Record<string, unknown> };
  for (const was of before as never as Names[]) {
    const at = now.findIndex((l) => l.id === was.id);
    const [beyond, own] = [now[at - 1], now[at]] as never as Names[];
    assert.equal(beyond.id, `${was.id}_beyond`, "just under it");
    assert.deepEqual(own.paint, was.paint);
    assert.deepEqual(beyond.paint, { ...was.paint, "text-color": `${was.paint["text-color"]}40` });
    for (const [l, inside] of [[own, true], [beyond, false]] as const) {
      // A paint that holds the border comes back with each tile and stops the zoom (2026-12-28).
      assert.ok(!JSON.stringify(l.paint).includes("within"), l.id);
      // One layer that MapLibre refuses has it refuse the other mode's whole style.
      const style = { version: 8, glyphs: "a/{fontstack}/{range}", sources: { protomaps: { type: "vector" } }, layers: [l] };
      assert.deepEqual(validateStyleMin(style as never).map((e) => e.message), [], l.id);
      // What it kept before, and where it stands.
      const kept = featureFilter(was.filter as never, {} as never).filter;
      const now = featureFilter(l.filter as never, {} as never).filter;
      const of = [
        ...["locality", "neighbourhood", "macrohood", "region", "country", "island"],
        ...["sea", "ocean", "bay", "strait", "fjord", "lake", "water", "river"],
      ].flatMap((kind) => ["town", "hamlet"].map((kind_detail) => ({ kind, kind_detail, name: kind_detail === "town" ? "5e Arrondissement" : "A" })));
      let some = 0;
      const drawn = (lng: number, lat: number) => {
        const y = 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
        const point = { x: ((lng + 180) / 360) * 8192, y: y * 8192 };
        const all = of.flatMap((properties) => {
          const f = { type: 1, properties, geometry: [[point]] };
          const says = (does: typeof kept) => does({ zoom: 9 } as never, f as never, { z: 0, x: 0, y: 0 } as never);
          return says(kept) ? [says(now)] : (assert.ok(!says(now)), []);
        });
        some += all.length;
        assert.equal(new Set(all).size <= 1, true, l.id);
        return all[0] ?? null;
      };
      assert.equal(drawn(2, 2), inside, `${l.id}: in the country`);
      assert.equal(drawn(12, 2), !inside, `${l.id}: beyond`);
      assert.equal(drawn(4.5, 4.5), !inside, `${l.id}: and in a hole`);
      assert.ok(some > 0);
    }
  }
  // The great towns beyond are named before a French one, the others after: Geneva had left its
  // place to a village. MapLibre places the highest layer first.
  const layer = (id: string) => now.find((l) => l.id === id) as never as Names | undefined;
  const says = (id: string, properties: object) =>
    featureFilter(layer(id)?.filter as never, {} as never).filter(
      { zoom: 9 } as never,
      { type: 1, properties: { kind: "locality", kind_detail: "city", ...properties }, geometry: [[{ x: 7000, y: 4096 }]] } as never,
      { z: 0, x: 0, y: 0 } as never,
    );
  for (const [name, properties, great] of [
    ["Genève", { population_rank: 12, capital: "4" }, true],
    ["Monaco", { population_rank: 7, capital: "yes" }, true],
    ["Meyrin", { population_rank: 7 }, false],
    ["of no known size", {}, false],
  ] as const) {
    assert.equal(says("places_locality_beyond_great", properties), great, name);
    assert.equal(says("places_locality_beyond", properties), !great, `${name}, once`);
  }
  assert.equal(now.findIndex((l) => l.id === "places_locality_beyond_great"), now.findIndex((l) => l.id === "places_locality") + 1);
  // The open commune's own names take over from both halves.
  assert.deepEqual(
    BASE_NAMES.filter((id) => !now.some((l) => l.id === id)),
    [],
  );
  knowCountry(null);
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

test("go: what is under the ground is the streets' line, dashed, over our full lines and under the open roads", async () => {
  // Our tiles do not say which street is a tunnel or a passage: drawn full, only the basemap does.
  const { tunnels } = await import("../src/tunnels.ts");
  const { at: width, curve } = await import("../src/streetwidth.ts");
  const flavour = basemapLayers("protomaps", namedFlavor("light"), { lang: "fr" }) as never[];
  const styled = stacked(
    tunnels(flavour, [2, 1.6]),
    surveillanceLayers(breaks, { publicOnly: false, est: 1 }),
  );
  const ids = styled.map((l) => l.id);
  const kinds = ["other", "minor", "link", "major", "highway"];
  assert.ok(!ids.some((id) => /^roads_tunnels_\w+_casing$/.test(id)), "no casing of its own");
  for (const k of kinds) {
    const near = styled[ids.indexOf(`roads_tunnels_${k}-lifted`)] as unknown as Record<string, never>;
    const far = styled[ids.indexOf(`roads_tunnels_${k}`)] as unknown as Record<string, never>;
    const paint = near.paint as Record<string, unknown>;
    for (const l of [near, far])
      assert.deepEqual((l.paint as Record<string, unknown>)["line-dasharray"], [2, 1.6], k);
    // From where our streets are drawn, never narrower than they are: nothing full is left beside.
    assert.deepEqual(paint["line-opacity"], ["step", ["zoom"], 0, 14, 1]);
    const wide = curve(paint["line-width"]);
    assert.ok(wide && width(wide, 14) >= 3.5 && width(wide, 18) >= 6, k);
    const order = ["streets", `roads_tunnels_${k}-ground`, `roads_tunnels_${k}-lifted`, "portions"];
    const places = order.map((id) => ids.indexOf(id));
    assert.deepEqual(places, [...places].sort((a, b) => a - b), order.join(" < "));
    for (const open of ["roads_minor-lifted", "roads_other-lifted", "roads_bridges_major-lifted"])
      assert.ok(ids.indexOf(open) > places[2] && ids.indexOf(open) < places[3], `${open} over it`);
  }
  assert.ok(ids.indexOf("buildings") < ids.indexOf("streets"));
  assert.equal(new Set(ids).size, ids.length, "no layer twice");
});
