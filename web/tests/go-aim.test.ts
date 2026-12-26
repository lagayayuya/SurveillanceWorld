// What a hover, a click and a tap aim at (src/go/commune/hover.ts areaAt), on a stand-in map: an open
// département answers by its communes, everything around it by whole départements.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const { areaAt } = await import("../src/go/commune/hover.ts");
const { outline } = await import("../src/go/commune/mapside.ts");

type Hit = { layer: string; c: string; source: string };
/** The map of a point where the tiles hold `hits`, the topmost first. */
function mapOf(hits: Hit[]) {
  const map = {
    getLayer: (id: string) => ({ id }),
    getSource: () => ({}),
    isStyleLoaded: () => true,
    isSourceLoaded: () => true,
    getZoom: () => 9,
    on: () => map,
    off: () => map,
    once: () => map,
    setFilter: () => map,
    getFilter: () => null,
    setLayoutProperty: () => map,
    getLayoutProperty: () => "visible",
    setPaintProperty: () => map,
    querySourceFeatures: (_: string, { filter }: { filter: [string, unknown, string] }) => [
      { properties: { c: filter[2], n: 1 } },
    ],
    queryRenderedFeatures: (_: unknown, { layers }: { layers: string[] }) =>
      hits
        .filter((h) => layers.includes(h.layer))
        .map((h) => ({
          layer: { id: h.layer },
          properties: { c: h.c },
          source: h.source,
          sourceLayer: h.source === "admin" ? "communes" : "departements",
        })),
  };
  return map as never;
}
const P = { x: 1, y: 1 };
const commune = (c: string): Hit => ({ layer: "communes", c, source: "admin" });
const veil = (c: string): Hit => ({ layer: "around", c, source: "admin-deps" });

test("no département open: the colour drawn there", () => {
  assert.equal(areaAt(mapOf([commune("93066")]), P)?.code, "93066");
  assert.equal(
    areaAt(mapOf([{ layer: "deps", c: "93", source: "admin-deps" }]), P)?.code,
    "93",
  );
  assert.equal(areaAt(mapOf([]), P), null);
});

test("a département open: inside, its communes; outside, a whole département", () => {
  const close = outline(mapOf([]), ["75"], true, null);
  try {
    assert.equal(areaAt(mapOf([commune("75118")]), P)?.code, "75118");
    // The neighbour's commune is in the tiles, under the page's ground: never named nor opened.
    const out = areaAt(mapOf([veil("93"), commune("93066")]), P);
    assert.equal(out?.code, "93");
    assert.equal(out?.source, "admin-deps", "outlined whole, on the départements' own tiles");
    // A hair outside the veil's simpler limit: its département all the same.
    assert.equal(areaAt(mapOf([commune("93066")]), P)?.code, "93");
    // Its own colour, its communes not there yet: nothing, and not itself opened again.
    assert.equal(areaAt(mapOf([{ layer: "deps", c: "75", source: "admin" }]), P), null);
  } finally {
    close();
  }
  assert.equal(areaAt(mapOf([commune("93066")]), P)?.code, "93066", "closed: as before");
});
