import assert from "node:assert/strict";
import { test } from "node:test";
import { holeIn, past, rings, SEA, seaAround, tilesAround } from "../src/mapedge.ts";

const FRANCE: [number, number, number, number] = [-6, 41, 10, 51.5];

test("the sides of the tiles that touch the bounds, by zoom", () => {
  assert.deepEqual(
    tilesAround(FRANCE, 5).map((v) => Math.round(v * 100) / 100),
    [-11.25, 40.98, 11.25, 55.78],
  );
  const near = tilesAround(FRANCE, 8);
  for (const [i, sign] of [-1, -1, 1, 1].entries())
    assert.ok((near[i] - FRANCE[i]) * sign >= 0, `side ${i}`);
});

test("from the bounds to those sides: nearly nothing, then the whole ground, past the last tile", () => {
  const all = rings(FRANCE, 5);
  const o = all.map((r) => r.properties.o);
  assert.deepEqual(o, [...o].sort((a, b) => a - b));
  assert.ok(o[0] < 0.02);
  assert.equal(o.at(-1), 1);
  // The country is in the first ring's hole, the last ring goes past the tiles.
  assert.deepEqual(all[0].geometry.coordinates[1][0], [FRANCE[0], FRANCE[1]]);
  assert.ok(all.at(-1)!.geometry.coordinates[0][0][0] < -11.25);
});

test("a tile the basemap does not have: the zoom 6 tile over it; nothing for one it has", () => {
  const file = "pmtiles://https://x/basemap/basemap.pmtiles";
  assert.equal(holeIn(`${file}/8/133/94`, 0), "33/23");
  assert.equal(holeIn(`${file}/12/2130/1520`, 0), "33/23");
  assert.equal(holeIn(`${file}/8/134/94`, 83131), null);
  assert.equal(holeIn(`${file}/6/33/23`, 0), null);
  assert.equal(holeIn("pmtiles://https://x/tiles/streets.pmtiles/8/133/94", 0), null);
  assert.equal(holeIn(file, 0), null);
});

test("the sea beside the country: asked for once a hole is seen, there only, in a layer its own tile keeps", async () => {
  const sea = seaAround((async ({ url }: { url: string }) => ({
    data: new Uint8Array(url.endsWith("/8/133/94") ? 0 : 5),
  })) as never);
  const source: { tileSize?: number; hasTile?: (t: object) => boolean } = {};
  let layer: { minzoom?: number } = {};
  let looked = 0;
  sea.install(
    {
      addSource: () => {},
      addLayer: (l: object) => {
        layer = l;
      },
      getSource: (id: string) => (id === SEA ? source : undefined),
      getLayer: () => layer,
      getZoom: () => 8.3,
      on: () => {},
      setPaintProperty: () => {
        looked++;
      },
    } as never,
    "pmtiles://https://x/basemap/basemap.pmtiles",
    "#e8e3dc",
    "earth",
  );
  const has = (x: number, y: number) => source.hasTile?.({ canonical: { z: 6, x, y } });
  const ask = (tile: string) =>
    sea.loader(
      { url: `pmtiles://https://x/basemap/basemap.pmtiles/${tile}` } as never,
      new AbortController(),
    );
  await ask("8/134/94");
  assert.equal(has(33, 23), false);
  assert.equal(looked, 0);
  await ask("8/133/94");
  await ask("8/133/94");
  assert.equal(has(33, 23), true);
  assert.equal(has(33, 22), false);
  assert.equal(looked, 1);
  // MapLibre leaves out of a tile the layers hidden at its own zoom, 6.
  assert.ok((layer.minzoom ?? 0) <= 6);
  assert.equal(source.tileSize, 2048);
});

test("the sea past the file's bounds: asked for from zoom 7, as soon as the view goes there", () => {
  const france = [-5.2, 41.3, 9.6, 51.1] as [number, number, number, number];
  assert.equal(past([2, 48, 3, 49], france), false);
  assert.equal(past([9, 41.2, 9.3, 41.6], france), true);
  let zoom = 10;
  let view = [
    [2, 48],
    [3, 49],
  ];
  const source: { hasTile?: (t: object) => boolean } = {};
  seaAround((async () => ({ data: new Uint8Array(9) })) as never).install(
    {
      addSource: () => {},
      addLayer: () => {},
      getSource: (id: string) => (id === SEA ? source : { bounds: france }),
      getZoom: () => zoom,
      getBounds: () => ({ toArray: () => view }),
      on: () => {},
    } as never,
    "pmtiles://https://x/basemap/basemap.pmtiles",
    "#e8e3dc",
    "earth",
  );
  const has = () => source.hasTile?.({ canonical: { z: 6, x: 33, y: 23 } });
  assert.equal(has(), false);
  view = [
    [9, 41.2],
    [9.3, 41.6],
  ];
  assert.equal(has(), true);
  zoom = 6.9;
  assert.equal(has(), false);
});
