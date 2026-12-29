// The streets a field films, read from the tiles (src/go/filmedstreets.ts): MapLibre gives those in
// view alone, and one it kept comes back into view without a word.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { Pieces } from "../src/go/filmed.ts";

register("./index-flag-hooks.mjs", import.meta.url);
const { FilmedStreets, roadClass } = await import("../src/go/filmedstreets.ts");

type Line = [number, number][];
/** A map of one street per tile, 0.01° wide, seen 0.004° around where it stands. */
function fakeMap() {
  let at = 0;
  const heard = new Map<string, (() => void)[]>();
  const drawn = { features: [] as GeoJSON.Feature[], sets: 0, reads: 0 };
  /** The streets' tiles have none here (« bare »), or are still on their way. */
  const world = { bare: false, loaded: true, zoom: 15 };
  const tile = (x: number) => Math.floor(x / 0.01);
  const at0 = (t: number, share: number): [number, number] => [(t + share) * 0.01, 0];
  return {
    drawn,
    world,
    isSourceLoaded: () => world.loaded,
    getZoom: () => world.zoom,
    getSource: () => ({
      maxzoom: 16,
      setData: (d: { features: GeoJSON.Feature[] }) => {
        drawn.features = d.features;
        drawn.sets++;
      },
    }),
    getStyle: () => ({ layers: [] }),
    getLayer: () => undefined,
    on: (type: string, f: () => void) => heard.set(type, [...(heard.get(type) ?? []), f]),
    off: (type: string, f: () => void) =>
      heard.set(
        type,
        (heard.get(type) ?? []).filter((g) => g !== f),
      ),
    getBounds: () => ({
      getWest: () => at - 0.004,
      getEast: () => at + 0.004,
      getSouth: () => -0.004,
      getNorth: () => 0.004,
    }),
    querySourceFeatures: (source: string) => {
      const road = { kind: "minor_road", kind_detail: "residential" };
      const line = [
        [0, 0.0002],
        [0.01, 0.0002],
      ];
      if (source === "protomaps")
        return [{ geometry: { type: "LineString", coordinates: line }, properties: road }];
      if (world.bare) return [];
      drawn.reads++;
      const tiles = [...new Set([tile(at - 0.004), tile(at + 0.004)])];
      // From z16 the streets in two pieces and their sidewalk, below them whole and alone (tiles.py).
      const lines = (t: number): Line[] =>
        world.zoom < 16
          ? [[at0(t, 0), at0(t, 1)]]
          : [
              [at0(t, 0), at0(t, 0.5)],
              [at0(t, 0.5), at0(t, 1)],
              [
                [t * 0.01, 0.0001],
                [(t + 1) * 0.01, 0.0001],
              ],
            ];
      return tiles
        .flatMap(lines)
        .map((coordinates) => ({ geometry: { type: "LineString", coordinates }, properties: {} }));
    },
    /** The map there, its tiles in memory: no "sourcedata". */
    go: (x: number) => {
      at = x;
    },
    rest: () => {
      for (const f of heard.get("idle") ?? []) f();
    },
    listening: () => [...heard.values()].flat().length,
  };
}
const field = (x: number, r = 0.001): Pieces => [
  [
    [
      [x - r, -r],
      [x + r, -r],
      [x + r, r],
      [x - r, r],
      [x - r, -r],
    ],
  ],
];
const streets = (m: ReturnType<typeof fakeMap>) =>
  new FilmedStreets(m as unknown as ConstructorParameters<typeof FilmedStreets>[0], "s");

/** Cut from our tiles' segments (they lie at latitude 0), not from the basemap's road. */
const ours = (f: GeoJSON.Feature) =>
  (f.geometry as GeoJSON.LineString).coordinates.every(([, y]) => y === 0);

test("a field drawn before the map is there: its streets once the map rests", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.055);
  s.draw(field(0.005));
  assert.ok(!m.drawn.features.some(ours));
  m.go(0.005);
  m.rest();
  assert.deepEqual(m.drawn.features.map(ours), [true]);
});

test("at rest nothing is read again, but what comes into view", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  // Wider than the screen: over two tiles, one in view.
  s.draw(field(0.01, 0.006));
  m.rest();
  const { reads, sets } = m.drawn;
  assert.equal(m.drawn.features.length, 1);
  for (let i = 0; i < 5; i++) m.rest();
  assert.deepEqual([m.drawn.reads, m.drawn.sets], [reads, sets]);
  m.go(0.015);
  m.rest();
  // The first one stays: back there, nothing goes out.
  assert.equal(m.drawn.features.length, 2);
});

test("closer, from tiles the map had kept: the streets of that level, and those alone", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  s.draw(field(0.005));
  m.rest();
  const at15 = m.drawn.features;
  assert.equal(at15.length, 1);
  // To z18 and back: the tiles of z16 have the sidewalk too, and the street in two.
  m.world.zoom = 18;
  s.draw(field(0.005));
  m.rest();
  assert.equal(m.drawn.features.length, 3, "neither fewer, nor those of z15 with them");
  const { reads, sets } = m.drawn;
  m.world.zoom = 16.5;
  m.rest();
  m.rest();
  assert.deepEqual([m.drawn.reads, m.drawn.sets], [reads, sets], "the same tiles");
  m.world.zoom = 15.2;
  m.rest();
  assert.deepEqual(m.drawn.features, at15);
});

test("read on the way, over tiles still there from the level left: at rest, one level", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  // Already at 18, the map still draws the tiles of z15.
  const { querySourceFeatures } = m;
  Object.assign(m, {
    querySourceFeatures: (source: string) => {
      m.world.zoom = 15;
      const found = querySourceFeatures(source);
      m.world.zoom = 18;
      return found;
    },
  });
  m.world.zoom = 18;
  s.draw(field(0.005));
  assert.equal(m.drawn.features.length, 1);
  Object.assign(m, { querySourceFeatures });
  m.rest();
  assert.equal(m.drawn.features.length, 3);
});

test("removed, it hears the map no more", () => {
  const m = fakeMap();
  const s = streets(m);
  assert.equal(m.listening(), 2);
  Object.assign(m, { getLayer: () => undefined, removeSource: () => {} });
  s.remove();
  assert.equal(m.listening(), 0);
});

test("no segment of the tiles around: the basemap's roads, once the tiles are known to have none", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  Object.assign(m.world, { bare: true, loaded: false });
  s.drawAll([{ pieces: field(0.005), lv: 2 }]);
  assert.equal(m.drawn.features.length, 0, "the streets' tiles may still say");
  m.world.loaded = true;
  m.rest();
  const [road] = m.drawn.features;
  // Cut to the field, as the others.
  assert.deepEqual((road.geometry as GeoJSON.LineString).coordinates, [
    [0.004, 0.0002],
    [0.006, 0.0002],
  ]);
  assert.deepEqual(road.properties, { c: "minor", lv: 2 });
  s.drawAll([]);
  assert.equal(m.drawn.features.length, 0);
});

test("the basemap's roads that are streets, by their width class", () => {
  const of = (p: Record<string, unknown>) => roadClass(p);
  assert.deepEqual(of({ kind: "highway", is_link: true }), { c: "link" });
  assert.deepEqual(of({ kind: "major_road", kind_detail: "primary" }), { c: "major" });
  assert.deepEqual(of({ kind: "minor_road", kind_detail: "service" }), { c: "minor_service" });
  assert.deepEqual(of({ kind: "path", kind_detail: "footway" }), {});
  for (const p of [
    { kind: "rail", kind_detail: "tram" },
    { kind: "major_road", is_tunnel: true },
    { kind: "path", kind_detail: "sidewalk" },
    { kind: "minor_road", kind_detail: "service", service: "driveway" },
  ])
    assert.equal(of(p), null);
});
