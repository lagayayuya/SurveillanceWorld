// A press on the map's ground (src/go/commune/ground.ts), on a stand-in map: outlined at once, open
// within 250 ms; a second press opens nothing where the first one was, and what it aims at elsewhere.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, mock, test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
Object.assign(globalThis, {
  window: globalThis,
  matchMedia: () => ({ matches: false, addEventListener: () => {} }),
});
const { Ground } = await import("../src/go/commune/ground.ts");
const { hovered } = await import("../src/go/commune/hover.ts");

let now = 0;
mock.method(performance, "now", () => now);
mock.timers.enable({ apis: ["setTimeout"] });
const pass = (ms: number) => {
  now += ms;
  mock.timers.tick(ms);
};

/** Communes 100 px wide: « 0 », « 1 »… */
function stand() {
  // What MapLibre hears of the presses on its box: `listens`, our listeners before it.
  const listens = new Map<string, (e: object) => void>();
  /** Does MapLibre hear an event of `type` at (x, y)? */
  const heard = (type: string, x: number, y: number) => {
    let on = true;
    listens.get(type)?.({ type, clientX: x, clientY: y, stopPropagation: () => (on = false) });
    return on;
  };
  const opened: string[] = [];
  const map = {
    getZoom: () => 12.5,
    getLayer: () => ({}),
    on: () => {},
    setFeatureState: () => {},
    removeFeatureState: () => {},
    queryRenderedFeatures: ([x]: [number, number], { layers }: { layers: string[] }) =>
      layers.includes("communes-count")
        ? [{ properties: { c: `6900${Math.floor(x / 100)}` }, source: "admin" }]
        : [],
    getContainer: () => ({
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
      addEventListener: (type: string, f: (e: object) => void) => listens.set(type, f),
      removeEventListener: (type: string) => listens.delete(type),
    }),
  };
  const ground = new Ground(map as never, {
    open: (code) => opened.push(code),
    bare: () => false,
    host: null as never,
  });
  return { ground, opened, heard };
}
const code = () => hovered()?.c ?? null;
beforeEach(() => pass(5000));

test("a press shows what it aims at now, and opens it within 250 ms", () => {
  for (const touch of [false, true]) {
    pass(5000);
    const { ground, opened } = stand();
    ground.press({ x: 250, y: 50 }, touch);
    assert.equal(code(), "69002");
    // A tap has waited 60 ms before it comes here.
    pass(touch ? 190 : 250);
    assert.deepEqual(opened, ["69002"]);
  }
});

test("a second press at the same place: nothing opens, the map zooms", () => {
  const { ground, opened, heard } = stand();
  ground.press({ x: 250, y: 50 }, false);
  pass(150);
  assert.ok(heard("mousedown", 254, 52));
  ground.press({ x: 254, y: 52 }, false);
  assert.ok(heard("dblclick", 254, 52));
  pass(1000);
  assert.deepEqual(opened, []);
});

test("two presses on two communes 150 ms apart: the second one opens", () => {
  const { ground, opened } = stand();
  ground.press({ x: 250, y: 50 }, false);
  pass(150);
  ground.press({ x: 350, y: 50 }, false);
  assert.equal(code(), "69003");
  pass(1000);
  assert.deepEqual(opened, ["69003"]);
});

test("a slow double press: open under the first, the second neither zooms nor opens another", () => {
  for (const [slow, touch] of [
    [350, false],
    [450, false],
    [300, true],
  ] as const) {
    pass(5000);
    const { ground, opened, heard } = stand();
    ground.press({ x: 250, y: 50 }, touch);
    pass(slow);
    assert.deepEqual(opened, ["69002"]);
    for (const type of ["mousedown", "touchstart", "dblclick"])
      assert.ok(!heard(type, 250, 50), `${type}: the glide goes on, no zoom`);
    assert.ok(heard("mousedown", 420, 50), "elsewhere it is another press");
    // The map glides: another commune is under the pointer now.
    ground.press({ x: touch ? 270 : 250, y: 50 }, touch);
    pass(300);
    assert.deepEqual(opened, ["69002"], `${slow} ms`);
    pass(1000);
    assert.ok(heard("dblclick", 250, 50), "only then");
  }
});
