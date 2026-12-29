// The site's map turns under the hand and never tilts (src/go/flat.ts); the register's drone view
// asks the tilt back. A pinch does not turn it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { handTilts, steadyPinch, type Tilted, TWIST } from "../src/go/flat.ts";

function fake() {
  const is = { max: 60, pitch: true, moving: false };
  const ends: (() => void)[] = [];
  const map = {
    touchPitch: { enable: () => (is.pitch = true), disable: () => (is.pitch = false) },
    setMaxPitch: (v: number) => (is.max = v),
    isMoving: () => is.moving,
    once: (_: string, f: () => void) => ends.push(f),
  } as unknown as Tilted;
  const end = () => {
    is.moving = false;
    for (const f of ends.splice(0)) f();
  };
  return { map, is, end };
}

test("nothing tilts the site's map; the drone view may, for its time", () => {
  const { map, is } = fake();
  handTilts(map, false);
  assert.deepEqual([is.max, is.pitch], [0, false]);
  handTilts(map, true);
  assert.deepEqual([is.max, is.pitch], [60, true]);
  handTilts(map, false);
  assert.deepEqual([is.max, is.pitch], [0, false]);
});

test("the way back to flat is not cut short, nor its end taken for the next drone view's", () => {
  const { map, is, end } = fake();
  handTilts(map, true);
  is.moving = true;
  handTilts(map, false);
  assert.equal(is.max, 60);
  end();
  assert.equal(is.max, 0);
  handTilts(map, true);
  is.moving = true;
  handTilts(map, false);
  handTilts(map, true);
  end();
  assert.equal(is.max, 60);
});

test("the fingers turn the map past TWIST degrees, MapLibre's own threshold kept", () => {
  const vector = (deg: number) => ({
    deg,
    angleWith: (o: { deg: number }) => ((deg - o.deg) * Math.PI) / 180,
  });
  let read = 0;
  const twist = {
    _startVector: vector(0),
    _isBelowThreshold(v: { deg: number }) {
      read++;
      return Math.abs(v.deg) < 9;
    },
  };
  const map = { touchZoomRotate: { _touchRotate: twist } };
  steadyPinch(map as unknown as Parameters<typeof steadyPinch>[0]);
  const below = (deg: number) => twist._isBelowThreshold(vector(deg));
  assert.deepEqual([below(5), below(TWIST - 1), below(1 - TWIST)], [true, true, true]);
  assert.deepEqual([below(TWIST + 1), below(-TWIST - 1)], [false, false]);
  assert.equal(read, 5);
  // Another MapLibre, without it: the pinch is as it comes.
  steadyPinch({ touchZoomRotate: {} } as unknown as Parameters<typeof steadyPinch>[0]);
});
