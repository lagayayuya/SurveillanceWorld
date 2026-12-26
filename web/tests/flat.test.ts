// No gesture tilts or turns the site's map (src/go/flat.ts); the register's drone view asks it back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { handTurns, type Turned } from "../src/go/flat.ts";

test("every gesture that turns or tilts, off then on; the pinch and the arrows stay", () => {
  const on = { drag: true, pitch: true, twist: true, keys: true };
  const map = {
    dragRotate: { enable: () => (on.drag = true), disable: () => (on.drag = false) },
    touchPitch: { enable: () => (on.pitch = true), disable: () => (on.pitch = false) },
    touchZoomRotate: {
      enableRotation: () => (on.twist = true),
      disableRotation: () => (on.twist = false),
      disable: () => assert.fail("a pinch zooms"),
    },
    keyboard: {
      enableRotation: () => (on.keys = true),
      disableRotation: () => (on.keys = false),
      disable: () => assert.fail("the arrows move the map"),
    },
  } as unknown as Turned;
  handTurns(map, false);
  assert.deepEqual(on, { drag: false, pitch: false, twist: false, keys: false });
  handTurns(map, true);
  assert.deepEqual(on, { drag: true, pitch: true, twist: true, keys: true });
});
