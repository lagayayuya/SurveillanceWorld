// The streets a field films, read from the tiles (src/go/filmedstreets.ts): MapLibre gives those in
// view alone, and one it kept comes back into view without a word.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { Pieces } from "../src/go/filmed.ts";

register("./index-flag-hooks.mjs", import.meta.url);
const { FilmedStreets, laneClass, roadClass } = await import("../src/go/filmedstreets.ts");

type Line = [number, number][];
/** A map of one street per tile, 0.01° wide, seen 0.004° around where it stands: 8 × 8 px. */
function fakeMap() {
  let at = 0;
  const heard = new Map<string, (() => void)[]>();
  const drawn = { features: [] as GeoJSON.Feature[], sets: 0, reads: 0 };
  /** The streets' tiles have none here (« bare »), or are still on their way; `way`: what the
   * basemap's road is ("none": it has none). */
  const world = { bare: false, loaded: true, zoom: 15, way: "residential", moving: false, turn: 0 };
  const tile = (x: number) => Math.floor(x / 0.01);
  const at0 = (t: number, share: number): [number, number] => [(t + share) * 0.01, 0];
  return {
    drawn,
    world,
    isSourceLoaded: () => world.loaded,
    isMoving: () => world.moving,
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
    getBounds: () => {
      const a = (world.turn * Math.PI) / 180;
      const r = 0.004 * (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)));
      const [getWest, getEast] = [() => at - r, () => at + r];
      return { getWest, getEast, getSouth: () => -r, getNorth: () => r };
    },
    getBearing: () => world.turn,
    getCanvas: () => ({ clientWidth: 8, clientHeight: 8 }),
    unproject: ([px, py]: [number, number]) => {
      const a = (world.turn * Math.PI) / 180;
      const [x, y] = [(px - 4) / 1000, (4 - py) / 1000];
      const turned = [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a)];
      return { toArray: () => [at + turned[0], turned[1]] };
    },
    querySourceFeatures: (source: string) => {
      const road = { kind: "minor_road", kind_detail: world.way };
      const line = [
        [0, 0.0002],
        [0.01, 0.0002],
      ];
      if (source === "protomaps" && world.way === "none") return [];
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

test("the map turned, a camera beside the screen is not said to film no way", () => {
  const m = fakeMap();
  const s = streets(m);
  Object.assign(m.world, { bare: true, way: "none", turn: 45 });
  const [x, y, r] = [0.005, 0.005, 0.0002];
  const ring: Line = [
    [x - r, y - r],
    [x + r, y - r],
    [x + r, y + r],
    [x - r, y - r],
  ];
  // In the box around the screen, not on it: its tiles are not there.
  m.rest();
  s.drawAll([{ id: "a", pieces: [[ring]] }]);
  m.rest();
  assert.equal(s.missed("a"), false);
  m.go(0.005);
  m.rest();
  s.drawAll([{ id: "a", pieces: [[ring.map(([a, b]) => [a, b - y])]] }]);
  assert.equal(s.missed("a"), true);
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

test("no segment of the tiles around, or none yet: the basemap's roads, at once", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  Object.assign(m.world, { bare: true, loaded: false });
  s.drawAll([{ pieces: field(0.005), lv: 2 }]);
  const [road] = m.drawn.features;
  // Cut to the field, as the others.
  assert.deepEqual((road.geometry as GeoJSON.LineString).coordinates, [
    [0.004, 0.0002],
    [0.006, 0.0002],
  ]);
  assert.deepEqual(road.properties, { c: "minor", lv: 2 });
  m.world.loaded = true;
  m.rest();
  assert.equal(m.drawn.features.length, 1, "the tiles have none: the road stays");
  // The tiles' own take its place once they are all there.
  m.world.bare = false;
  s.drawAll([]);
  m.go(0.025);
  s.drawAll([{ pieces: field(0.025), lv: 2 }]);
  assert.deepEqual(m.drawn.features.map(ours), [true]);
  s.drawAll([]);
  assert.equal(m.drawn.features.length, 0);
});

test("what is drawn stays while the tiles of another level come", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  s.drawAll([{ pieces: field(0.005), lv: 1, id: "c1" }]);
  const before = m.drawn.features;
  assert.equal(before.length, 1);
  assert.equal(s.missed("c1"), false);
  Object.assign(m.world, { bare: true, loaded: false, zoom: 16 });
  m.rest();
  assert.deepEqual(m.drawn.features, before);
  assert.equal(m.drawn.sets, 1, "nothing drawn again");
  Object.assign(m.world, { bare: false, loaded: true });
  m.rest();
  assert.equal(m.drawn.features.length, 3, "the halves and the sidewalk of z16");
});

/** A field on no way at all. */
const aside = (id: string) => ({
  pieces: field(0.005, 0.00001).map((rings) =>
    rings.map((ring) => ring.map(([x, y]): [number, number] => [x, y + 0.001])),
  ),
  lv: 1,
  id,
});

test("no way in a field is said once the tiles are there, at any zoom; found closer in, no longer", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  Object.assign(m.world, { bare: true, zoom: 12, way: "none", loaded: false });
  const one = { pieces: field(0.005), lv: 1, id: "c1" };
  s.drawAll([one]);
  assert.equal(s.missed("c1"), false, "tiles on their way");
  Object.assign(m.world, { loaded: true, moving: true });
  s.drawAll([one]);
  assert.equal(s.missed("c1"), false, "a map that moves");
  Object.assign(m.world, { moving: false });
  m.go(0.0051);
  s.drawAll([one]);
  assert.equal(s.missed("c1"), false, "a jump, its tiles not asked for yet");
  m.rest();
  assert.equal(s.missed("c1"), true);
  assert.equal(s.missed("c2"), false);
  Object.assign(m.world, { loaded: false });
  s.drawAll([one]);
  assert.equal(s.missed("c1"), true, "remembered");
  // Moved: nothing is known of where it is now.
  s.drawAll([{ ...one, pieces: field(0.007) }]);
  assert.equal(s.missed("c1"), false);
  // A way the basemap had not from afar takes the dot's place.
  Object.assign(m.world, { loaded: true, bare: false, zoom: 15 });
  s.drawAll([one]);
  m.rest();
  assert.equal(s.missed("c1"), false);
  assert.deepEqual(m.drawn.features.map(ours), [true]);
});

test("the ways found closer in are drawn at every zoom, cut by the field as it is there", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  s.drawAll([{ pieces: field(0.005), lv: 1, id: "c1" }]);
  m.rest();
  assert.deepEqual(m.drawn.features.map(ours), [true]);
  // Farther out the tiles have none of it, and the field comes simplified; at rest, and after a jump.
  Object.assign(m.world, { bare: true, zoom: 11.6, way: "none" });
  const far = { pieces: field(0.005, 0.00096), lv: 1, id: "c1" };
  s.drawAll([far]);
  assert.deepEqual(m.drawn.features.map(ours), [true]);
  m.rest();
  assert.deepEqual(m.drawn.features.map(ours), [true]);
  assert.equal(s.missed("c1"), false);
  const xs = m.drawn.features.flatMap(({ geometry }) =>
    (geometry as GeoJSON.LineString).coordinates.map(([x]) => x),
  );
  assert.ok(Math.max(...xs) <= 0.00597 && Math.min(...xs) >= 0.00403, String(xs));
  // Another field, somewhere else: not those.
  s.drawAll([{ pieces: field(0.0075), lv: 1, id: "c1" }]);
  assert.equal(m.drawn.features.length, 0);
});

test("a field wider than the screen: in view, what a page opened there draws, wherever it was seen from", () => {
  const wide = { pieces: field(0.005, 0.006), lv: 1, id: "c1" };
  const seen = (m: ReturnType<typeof fakeMap>) =>
    m.drawn.features
      .map((f) => (f.geometry as GeoJSON.LineString).coordinates)
      .filter((at) => Math.max(...at.map(([x]) => x)) > 0.001 && at[0][0] < 0.009)
      .map((at) => JSON.stringify(at))
      .sort();
  const opened = fakeMap();
  opened.world.zoom = 18;
  opened.go(0.005);
  const there = streets(opened);
  there.drawAll([wide]);
  opened.rest();
  assert.equal(seen(opened).length, 3, "the halves and the sidewalk of z16");
  // Seen whole from farther out, where the tiles have no sidewalk and the street in one piece.
  const closer = fakeMap();
  closer.go(0.005);
  const s = streets(closer);
  s.drawAll([{ ...wide, pieces: field(0.005, 0.0035) }]);
  closer.rest();
  s.drawAll([wide]);
  closer.rest();
  closer.world.zoom = 18;
  s.drawAll([wide]);
  closer.rest();
  assert.deepEqual(seen(closer), seen(opened));
  // The basemap's roads and some of the tiles' own, drawn while the others came.
  const waited = fakeMap();
  Object.assign(waited.world, { zoom: 18, loaded: false });
  waited.go(0.005);
  streets(waited).drawAll([wide]);
  assert.equal(seen(waited).length, 4);
  waited.world.loaded = true;
  waited.rest();
  assert.deepEqual(seen(waited), seen(opened));
});

test("the part of a field that comes back into view has its streets while the map moves", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  const wide = { pieces: field(0.01, 0.006), lv: 1, id: "c1" };
  s.drawAll([wide]);
  m.rest();
  m.go(0.015);
  m.rest();
  const both = m.drawn.features;
  assert.equal(both.length, 2);
  // Closer, on one side alone: the other keeps what was found, once however often it is read.
  m.world.zoom = 18;
  for (let i = 0; i < 4; i++) {
    m.go(0.0149 + i * 1e-5);
    s.drawAll([wide]);
    m.rest();
  }
  assert.equal(m.drawn.features.length, 4);
  assert.deepEqual(
    m.drawn.features.filter((f) => both.includes(f)),
    [both[0]],
  );
});

test("a camera turned where it stands has the streets of its new field alone", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  const turned = (to: number): Pieces => [
    [
      [
        [0.005, -0.0001],
        [0.005, -0.00009],
        [0.005 + to, -0.0001],
        [0.005 + to, 0.0001],
        [0.005, -0.0001],
      ],
    ],
  ];
  s.drawAll([{ pieces: turned(0.001), lv: 1, id: "c1" }]);
  m.rest();
  Object.assign(m.world, { bare: true, zoom: 12, way: "none" });
  s.drawAll([{ pieces: turned(-0.001), lv: 1, id: "c1" }]);
  const xs = m.drawn.features.flatMap(({ geometry }) =>
    (geometry as GeoJSON.LineString).coordinates.map(([x]) => x),
  );
  assert.ok(xs.every((x) => x <= 0.005), String(xs));
});

test("a pavement is a way, for a camera that films nothing else", () => {
  const m = fakeMap();
  const s = streets(m);
  Object.assign(m.world, { bare: true, way: "sidewalk" });
  m.go(0.005);
  s.drawAll([{ pieces: field(0.005), lv: 1, id: "c1" }]);
  m.rest();
  assert.equal(m.drawn.features.length, 1);
  assert.equal(s.missed("c1"), false);
  // Beside a street, the street alone.
  m.world.bare = false;
  m.go(0.025);
  s.drawAll([{ pieces: field(0.025), lv: 1, id: "c2" }]);
  m.rest();
  assert.deepEqual(m.drawn.features.map(ours), [true]);
});

test("a field back in view while the map moves has its streets at once", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.005);
  const one = { pieces: field(0.005), lv: 1, id: "c1" };
  s.drawAll([one]);
  m.rest();
  s.drawAll([]);
  assert.equal(m.drawn.features.length, 0);
  // Its tiles are not there again yet.
  Object.assign(m.world, { bare: true, loaded: false, moving: true, way: "none" });
  s.drawAll([one]);
  assert.deepEqual(m.drawn.features.map(ours), [true]);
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

test("those the map does not measure: a car park's aisle, a private road", () => {
  assert.deepEqual(laneClass({ kind: "minor_road", kind_detail: "driveway" }), { c: "minor" });
  assert.deepEqual(laneClass({ kind: "minor_road", kind_detail: "service", service: "parking_aisle" }), { c: "minor" });
  assert.deepEqual(laneClass({ kind: "minor_road", kind_detail: "service", access: "private" }), { c: "minor_service" });
  assert.equal(roadClass({ kind: "minor_road", kind_detail: "service", access: "private" }), null);
  assert.deepEqual(laneClass({ kind: "path", kind_detail: "footway", access: "no" }), {});
  for (const p of [
    { kind: "minor_road", kind_detail: "residential" },
    { kind: "path", kind_detail: "sidewalk", access: "private" },
    { kind: "minor_road", kind_detail: "driveway", is_tunnel: true },
    { kind: "rail", service: "yard", access: "private" },
  ])
    assert.equal(laneClass(p), null, JSON.stringify(p));
});

test("a way the map does not measure is coloured beside its streets, and alone", () => {
  const m = fakeMap();
  const s = streets(m);
  m.world.way = "parking_aisle";
  m.go(0.005);
  s.drawAll([{ pieces: field(0.005), lv: 1, id: "c1" }]);
  assert.deepEqual(m.drawn.features.map(ours), [true, false]);
  const [[ring]] = field(0.005, 0.0001);
  s.drawAll([{ pieces: [[ring.map(([x, y]) => [x, y + 0.0002])] as Pieces[number]], lv: 1, id: "c2" }]);
  assert.deepEqual(m.drawn.features.map(ours), [false]);
  assert.equal(s.missed("c2"), false);
});
