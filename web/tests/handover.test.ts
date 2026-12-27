// The communes' colours and the streets (src/handover.ts), on a stand-in map: held to the cameras'
// level while a territory is open, the open commune's own off, and left on ✕ without a movement.
import assert from "node:assert/strict";
import { register } from "node:module";
import { mock, test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
Object.assign(globalThis, {
  window: Object.assign(globalThis, { matchMedia: () => ({ matches: false }) }),
  document: { documentElement: { dataset: {} } },
  getComputedStyle: () => ({ getPropertyValue: () => "" }),
});
const { communesDrawn, holdColours, watchHandover } = await import("../src/handover.ts");

test("a territory open among the streets: the colours back, its own first off; closed, they leave", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  mock.method(performance, "now", () => now);
  const on: Record<string, (() => void)[]> = {};
  const filters: Record<string, unknown> = {
    communes: [">", ["get", "n"], 0],
    "communes-none": ["==", ["get", "n"], 0],
    "communes-far": [">", ["get", "n"], 0],
  };
  const paint: Record<string, unknown> = {};
  let zoom = 13;
  let loaded = true;
  const fire = (e: string) => {
    for (const f of on[e] ?? []) f();
  };
  const map = {
    getZoom: () => zoom,
    getLayer: () => ({}),
    isMoving: () => false,
    isSourceLoaded: () => loaded,
    triggerRepaint: () => {},
    getFilter: (id: string) => filters[id],
    setFilter: (id: string, f: unknown) => {
      filters[id] = f;
    },
    setPaintProperty: (id: string, _: string, v: unknown) => {
      paint[id] = v;
    },
    on: (e: string, f: () => void) => {
      on[e] = [...(on[e] ?? []), f];
    },
  } as never;
  const out = () => /"!",\["in",\["get","c"\],\["literal",\["69256"\]\]/.test(JSON.stringify(filters.communes));
  const frame = (ms = 16) => {
    now += ms;
    mock.timers.tick(ms);
    fire("render");
  };

  watchHandover(map, () => false);
  frame();
  assert.equal(communesDrawn(), false, "a map opened on its streets");

  loaded = false;
  holdColours(map, ["69256"]);
  assert.ok(out(), "its own colour off");
  frame();
  frame();
  assert.equal(communesDrawn(), false, "its neighbours' wait for it");
  loaded = true;
  frame();
  assert.equal(communesDrawn(), true);
  zoom = 14.8;
  fire("zoom");
  assert.equal(communesDrawn(), true, "held past the streets' own zoom");
  zoom = 15;
  fire("zoom");
  assert.equal(communesDrawn(), false, "not at the cameras' level");
  zoom = 14;
  fire("zoom");
  assert.equal(communesDrawn(), true);

  holdColours(map, null);
  assert.equal(communesDrawn(), false, "closed: the streets, the map at rest");
  assert.ok(out(), "its colour does not come back over them");
  frame(800);
  frame(800);
  assert.ok(!out(), "it has it again once they are gone");

  zoom = 11;
  fire("zoom");
  assert.equal(communesDrawn(), true);
  holdColours(map, []);
  assert.ok(!out(), "a département: every commune has its colour");
  mock.reset();
  mock.timers.reset();
});
