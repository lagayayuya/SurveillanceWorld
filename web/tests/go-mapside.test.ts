// An open département's communes held from its z8 tiles until the map's own have come (go/commune/
// mapside.ts outline): their colours, and their borders with them.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const { outline } = await import("../src/go/commune/mapside.ts");

test("just past z8.5: colours and borders held as long as the communes' own tiles miss, then both gone", () => {
  const on: Record<string, (() => void)[]> = {};
  const paint: Record<string, unknown> = {};
  let loaded = false;
  const map = {
    getLayer: () => ({}),
    getSource: () => ({}),
    getZoom: () => 8.51,
    isSourceLoaded: () => loaded,
    getFilter: () => null,
    setFilter: () => {},
    getLayoutProperty: () => "none",
    setLayoutProperty: () => {},
    setPaintProperty: (id: string, name: string, v: unknown) => {
      if (/opacity$/.test(name)) paint[id] = v;
    },
    on: (e: string, f: () => void) => {
      on[e] = [...(on[e] ?? []), f];
    },
    off: () => {},
  };
  const drawn = () => {
    for (const f of on.render ?? []) f();
    return ["near-none", "near", "near-line"].map((id) => paint[id] ?? 1);
  };
  const off = outline(map as never, ["69"], true, [4.2, 45.4, 5.2, 46.3]);
  assert.deepEqual(drawn(), [1, 1, 1]);
  loaded = true;
  assert.deepEqual(drawn(), [0, 0, 0]);
  off();
  // The next one opened: held again until its own tiles are in.
  loaded = false;
  outline(map as never, ["01"], true, [4.7, 45.6, 6.2, 46.5])();
  assert.deepEqual(
    ["near-none", "near", "near-line"].map((id) => paint[id]),
    [1, 1, 1],
  );
});

test("a commune opened once: the streets keep their width past their tiles' last zoom", () => {
  const on: Record<string, (e: unknown) => void> = {};
  const map = {
    getLayer: () => undefined,
    getSource: () => ({}),
    getZoom: () => 20,
    on: (e: string, f: (e: unknown) => void) => {
      on[e] = f;
    },
    off: () => {},
  };
  outline(map as never, ["75119"], false, [2.36, 48.87, 2.42, 48.91])();
  // As MapLibre makes them: z17's tile drawn at 17 and at 20, and one read below its zoom.
  const sizes = [
    [17, 17, 512],
    [20, 17, 4096],
    [12, 12, 128],
  ].map(([overscaledZ, z, tileSize]) => {
    const tile = { tileSize, tileID: { overscaleFactor: () => 2 ** (overscaledZ - z) } };
    on.sourcedataloading({ sourceId: "streets", tile });
    return tile.tileSize;
  });
  assert.deepEqual(sizes, [512, 4096, 512]);
});
