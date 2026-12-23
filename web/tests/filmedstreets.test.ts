// The streets a field films, read from the tiles (src/go/filmedstreets.ts): MapLibre gives those in
// view alone, and one it kept comes back into view without a word.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FilmedStreets } from "../src/go/filmedstreets.ts";
import type { Pieces } from "../src/go/filmed.ts";

type Line = [number, number][];
/** A map of one street per tile, 0.01° wide, seen 0.004° around where it stands. */
function fakeMap() {
  let at = 0;
  const heard = new Map<string, (() => void)[]>();
  const drawn = { features: [] as unknown[], sets: 0, reads: 0 };
  const tile = (x: number) => Math.floor(x / 0.01);
  return {
    drawn,
    getSource: () => ({
      setData: (d: { features: unknown[] }) => {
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
    querySourceFeatures: () => {
      drawn.reads++;
      const tiles = [...new Set([tile(at - 0.004), tile(at + 0.004)])];
      return tiles.map((t) => {
        const line: Line = [
          [t * 0.01, 0],
          [(t + 1) * 0.01, 0],
        ];
        return { geometry: { type: "LineString", coordinates: line }, properties: {} };
      });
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

test("a field drawn before the map is there: its streets once the map rests", () => {
  const m = fakeMap();
  const s = streets(m);
  m.go(0.055);
  s.draw(field(0.005));
  assert.equal(m.drawn.features.length, 0);
  m.go(0.005);
  m.rest();
  assert.equal(m.drawn.features.length, 1);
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

test("removed, it hears the map no more", () => {
  const m = fakeMap();
  const s = streets(m);
  assert.equal(m.listening(), 2);
  Object.assign(m, { getLayer: () => undefined, removeSource: () => {} });
  s.remove();
  assert.equal(m.listening(), 0);
});
