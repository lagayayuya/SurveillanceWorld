// The country from afar (src/go/france.ts): what its file becomes on the map, when it is read, and
// how it hands over to the communes' own tiles.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

const CANVAS = {
  clientWidth: 1200,
  clientHeight: 800,
  getBoundingClientRect: () => ({ left: 0, top: 0 }),
};
register("./index-flag-hooks.mjs", import.meta.url);
Object.assign(globalThis, {
  document: {
    documentElement: { dataset: { ui: "go" } },
    elementFromPoint: (x: number) => (x < 600 ? CANVAS : null),
  },
  getComputedStyle: () => ({
    getPropertyValue: (name: string) => (/opacity/.test(name) ? "0.5" : "#123456"),
  }),
  window: globalThis,
  matchMedia: () => ({ matches: false }),
});
const { classesOf, countryOf, franceUnder, inland, isBeyond, onBeyond, watchFrance } = await import(
  "../src/go/france.ts"
);
const { configureGoData } = await import("../src/go/data.ts");

// lacarte_jeu.france letters(), a small number a letter.
const letters = (list: number[]) =>
  list.map((n) => String.fromCharCode((n >= 0 ? n * 2 : -n * 2 - 1) + 63)).join("");
/** One square of the sixteen by sixteen, the whole country, one département and one class. */
const TOPOLOGY = {
  bits: 4,
  arcs: letters([8, 4, 0, 4, -4, 0, 0, -4, 4, 0]),
  lengths: letters([5]),
};
const ONE = letters([1, 1, 1, 0]);
const FILE = {
  ...TOPOLOGY,
  version: 1,
  build_id: "b",
  breaks: [5, 15, 30, 50],
  shapes: { land: ONE, "01": ONE, 3: ONE },
  departements: { "01": { nm: "Ain", n: 376, n_pub: 40, hi: 0.8, hi_pub: 0.1 } },
  towns: [["Bourg", 6, 6]] as [string, number, number][],
};
const PUBLIC = { ...TOPOLOGY, shapes: { 1: ONE } };

test("the file as the map's layers read it: the figures of the tiles, the class's own share", () => {
  const [out, land, dep, town] = countryOf(FILE).features;
  assert.equal(out.properties?.k, "out");
  assert.equal(land.properties?.k, "land");
  assert.deepEqual(dep.properties, { k: "dep", c: "01", ...FILE.departements["01"] });
  assert.deepEqual(town.properties, { k: "town", nm: "Bourg", i: 0 });
  // Class 3 of 5, 15, 30, 50: from 15 %, counted by its cameras; no public one known.
  assert.deepEqual(
    classesOf(FILE, null).features.map((f) => f.properties),
    [{ n: 1, n_pub: 0, hi: 15, hi_pub: 0 }],
  );
  assert.deepEqual(classesOf(FILE, PUBLIC).features[1].properties, {
    n: 0,
    n_pub: 1,
    hi: 0,
    hi_pub: 0,
  });
});

test("a view well inside the country has no border to read", () => {
  assert.ok(inland([2.2, 48.7, 2.5, 49]), "Paris");
  assert.ok(inland([4.7, 45.6, 5, 45.9]), "Lyon");
  assert.ok(!inland([7.6, 48.5, 7.9, 48.7]), "Strasbourg");
  assert.ok(!inland([2.9, 50.5, 3.2, 50.8]), "Lille");
});

/** A map that says what it is asked. */
function mapAt(zoom: number, box: number[]) {
  const on = new Map<string, (() => void)[]>();
  const paint: Record<string, unknown> = {};
  const map = {
    zoom,
    loaded: true,
    data: {} as Record<string, GeoJSON.FeatureCollection>,
    paint,
    getZoom: () => map.zoom,
    getBounds: () => ({ toArray: () => [box.slice(0, 2), box.slice(2)] }),
    getSource: (id: string) => ({
      setData: (d: GeoJSON.FeatureCollection) => {
        map.data[id] = d;
      },
    }),
    getLayer: () => ({}),
    getLayersOrder: () => ["places_locality", "roads_labels_minor", "inside-places_locality"],
    getPaintProperty: () => "#102030",
    getCanvas: () => CANVAS,
    unproject: () => ({ lng: 170, lat: -80 }),
    queryRenderedFeatures: (_: number[]): object[] => [{}],
    isSourceLoaded: () => map.loaded,
    setPaintProperty: (id: string, prop: string, value: unknown) => {
      paint[`${id} ${prop}`] = value;
    },
    on: (e: string, f: () => void) => on.set(e, [...(on.get(e) ?? []), f]),
    once: (e: string, f: () => void) => {
      on.set(e, [...(on.get(e) ?? []), f]);
    },
    tell: (e: string) => {
      for (const f of on.get(e) ?? []) f();
    },
  };
  return map;
}
const settled = () => new Promise((r) => setTimeout(r, 5));

test("read on the way out only, and its public classes under that filter alone", async () => {
  const read: string[] = [];
  configureGoData({
    buildId: async () => "b",
    fetch: (async (url: string) => {
      const name = /places\/(.+)\.json/.exec(url)?.[1] ?? url;
      read.push(name);
      const body = name === "france" ? FILE : { ...PUBLIC, shapes: { land: ONE, 1: ONE } };
      return new Response(JSON.stringify(body));
    }) as never,
  });
  const map = mapAt(13, [2.2, 48.7, 2.5, 49]);
  await watchFrance(map as never);
  await settled();
  assert.deepEqual(read, [], "the opening of the site reads none of it");

  map.zoom = 10;
  map.tell("move");
  map.tell("move");
  await settled();
  assert.deepEqual(read, ["france"]);
  assert.equal(map.data["france-classes"].features.length, 1);

  franceUnder(map as never, { publicOnly: true, coloured: true });
  await settled();
  assert.deepEqual(read, ["france", "france-public"]);
  assert.equal(map.data["france-classes"].features.length, 2);
  franceUnder(map as never, { publicOnly: false, coloured: true });

  // Its colours stay whole until the communes' tiles are all in, whatever the zoom reached.
  const whole = () => map.paint["france fill-opacity"] === 1;
  map.zoom = 7.9;
  map.tell("render");
  assert.ok(whole());
  map.loaded = false;
  map.zoom = 9;
  map.tell("render");
  assert.ok(whole());
  map.loaded = true;
  map.tell("render");
  assert.ok(!whole());
  // No colour under a filter the communes do not know.
  map.zoom = 7;
  map.tell("render");
  assert.ok(whole());
  franceUnder(map as never, { publicOnly: false, coloured: false });
  assert.ok(!whole());
});

test("past the communes' zoom, a neighbour on the screen is told", async () => {
  const map = mapAt(9, [6.9, 48.3, 8.3, 48.9]);
  let told = 0;
  onBeyond(() => told++);
  await watchFrance(map as never);
  await settled();
  assert.ok(map.data.abroad, "its border read there");
  const pale = Object.keys(map.paint).filter((k) => /text-/.test(k));
  assert.deepEqual(pale, ["places_locality text-color"]);
  assert.equal((map.paint[pale[0]] as unknown[])[3], "#10203040", "with it, the names beyond");
  assert.ok(isBeyond() && told === 1);
  map.queryRenderedFeatures = ([x]) => (x > 600 ? [{}] : []);
  map.tell("idle");
  assert.ok(!isBeyond(), "the sea is no neighbour, nor what a panel hides");
  map.zoom = 6;
  map.tell("idle");
  assert.ok(isBeyond(), "the whole country: its neighbours are not drawn");
});

test("a border read before the map's style is in: the names beyond it wait for that style", async () => {
  // Another opening of the site, its border kept by the browser.
  const early = (await import(
    `../src/go/france.ts?${"early"}`
  )) as typeof import("../src/go/france.ts");
  const map = mapAt(9, [6.9, 48.3, 8.3, 48.9]);
  const { getSource, getLayersOrder } = map;
  Object.assign(map, { getSource: () => undefined, getLayersOrder: () => [] });
  await early.watchFrance(map as never);
  await settled();
  Object.assign(map, { getSource, getLayersOrder });
  map.tell("style.load");
  assert.ok(map.data.abroad, "the veil");
  assert.ok(map.paint["places_locality text-color"], "and the names under it");
});

test("the border is read while the country is seen whole and still, not during the way in", async () => {
  const again = (await import(
    `../src/go/france.ts?${"still"}`
  )) as typeof import("../src/go/france.ts");
  const map = mapAt(6, [-5, 41, 10, 51]);
  await Promise.race([again.watchFrance(map as never), settled()]);
  map.tell("move");
  await settled();
  assert.ok(!map.data.abroad, "moving: not yet");
  map.tell("idle");
  await settled();
  assert.ok(map.data.abroad);
  assert.ok(map.paint["places_locality text-color"]);
});
