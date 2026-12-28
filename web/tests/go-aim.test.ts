// What a hover, a click and a tap aim at (src/go/commune/hover.ts areaAt), on a stand-in map: the
// commune there at every zoom before the cameras', an open département answering by its communes,
// everything around it by whole départements.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const hover = await import("../src/go/commune/hover.ts");
const { areaAt, hovered, watchHover } = hover;
const { betweenTwo, isOpen, openUnits, outline } = await import("../src/go/commune/mapside.ts");

type Hit = { layer: string; c: string; source: string };
/** The map of a point where the tiles hold `hits`, the topmost first. */
function mapOf(hits: Hit[], zoom = 9) {
  const map = {
    getLayer: (id: string) => ({ id }),
    getSource: () => ({}),
    isStyleLoaded: () => true,
    isSourceLoaded: () => true,
    getZoom: () => zoom,
    on: () => map,
    off: () => map,
    once: () => map,
    setFilter: () => map,
    getFilter: () => null,
    setLayoutProperty: () => map,
    getLayoutProperty: () => "visible",
    setPaintProperty: () => map,
    querySourceFeatures: (_: string, { filter }: { filter: [string, unknown, string] }) => [
      { properties: { c: filter[2], n: 1 } },
    ],
    queryRenderedFeatures: (_: unknown, { layers }: { layers: string[] }) =>
      hits
        .filter((h) => layers.includes(h.layer))
        .map((h) => ({
          layer: { id: h.layer },
          properties: { c: h.c },
          source: h.source,
          sourceLayer: h.source === "admin" ? "communes" : "departements",
        })),
  };
  return map as never;
}
const P = { x: 1, y: 1 };
const commune = (c: string): Hit => ({ layer: "communes-count", c, source: "admin" });
const around = (c: string): Hit => ({ layer: "around", c, source: "admin-deps" });

test("no département open: the colour drawn there", () => {
  assert.equal(areaAt(mapOf([commune("93066")]), P)?.code, "93066");
  assert.equal(
    areaAt(mapOf([{ layer: "france-land", c: "93", source: "france" }]), P)?.code,
    "93",
  );
  assert.equal(areaAt(mapOf([]), P), null);
  // Among the streets too, the colours gone; not where a click aims at the cameras.
  for (const zoom of [11.6, 13, 14.9])
    assert.equal(areaAt(mapOf([commune("93066")], zoom), P)?.code, "93066", `z${zoom}`);
  assert.equal(areaAt(mapOf([commune("93066")], 15), P), null);
});

test("a département open: inside, its communes; outside, a whole département", () => {
  const close = outline(mapOf([]), ["75"], true, null);
  try {
    assert.equal(areaAt(mapOf([commune("75118")]), P)?.code, "75118");
    // The neighbour's commune is drawn there: never named nor opened.
    const out = areaAt(mapOf([around("93"), commune("93066")]), P);
    assert.equal(out?.code, "93");
    assert.equal(out?.source, "admin-deps", "outlined whole, on the départements' own tiles");
    // A hair inside the département's simpler limit: its own all the same.
    assert.equal(areaAt(mapOf([around("75"), commune("93066")]), P)?.code, "93");
    // Its own colour, its communes not there yet: nothing, and not itself opened again.
    assert.equal(areaAt(mapOf([{ layer: "france-land", c: "75", source: "france" }]), P), null);
  } finally {
    close();
  }
  assert.equal(areaAt(mapOf([commune("93066")]), P)?.code, "93066", "closed: as before");
});

test("a commune open: its neighbours answer, and it is known as the open one", () => {
  const close = outline(mapOf([]), ["75118"], false, null);
  assert.equal(areaAt(mapOf([commune("75117")], 13), P)?.code, "75117");
  assert.equal(isOpen("75118"), true);
  assert.equal(isOpen("75117"), false);
  // Another opened from it: the first one's end no longer counts.
  const next = outline(mapOf([]), ["75117"], false, null);
  close();
  assert.equal(isOpen("75117"), true);
  next();
  assert.equal(isOpen("75117"), false);
});

test("a city open whole: each arrondissement answers, and what is around it too", () => {
  const cities = {
    Paris: ["75101", "75111", "75120"],
    Lyon: ["69381", "69383", "69389"],
    Marseille: ["13201", "13208", "13216"],
  };
  for (const [city, units] of Object.entries(cities)) {
    const lines: Record<string, string> = {};
    const map = {
      ...(mapOf([]) as object),
      setLayoutProperty: (id: string, _: string, v: string) => {
        lines[id] = v;
      },
      getLayoutProperty: (id: string) => lines[id] ?? "none",
    } as never;
    const close = outline(map, units, false, null);
    try {
      for (const c of [...units, "93066"])
        for (const zoom of [10.4, 13, 14.9]) {
          assert.equal(areaAt(mapOf([commune(c)], zoom), P)?.code, c);
          assert.equal(isOpen(c), false, `${city}: ${c} opens by a click`);
        }
      assert.deepEqual([...openUnits()], units, "its streets shown, all of them");
      assert.equal(lines["communes-units"], "visible", "its arrondissements in thin lines");
      assert.notEqual(lines["communes-selected"], "visible", "not each outlined as open");
    } finally {
      close();
    }
  }
});

test("the streets' own bounds are given back once a commune closes", () => {
  class Source {
    tileSize = 512;
    hasTile() {
      return false;
    }
  }
  const streets = new Source();
  const map = {
    ...(mapOf([]) as object),
    getSource: (id: string) => (id === "streets" ? streets : {}),
  } as never;
  const close = outline(map, ["75118"], false, [2.32, 48.88, 2.37, 48.9]);
  assert.ok(Object.hasOwn(streets, "hasTile"));
  const next = outline(map, ["75117"], false, null);
  assert.ok(!Object.hasOwn(streets, "hasTile"));
  assert.equal(streets.hasTile(), false, "the source's own answers");
  close();
  next();
});

test("from one commune to the next the map is not drawn with none open in between", async () => {
  const set: string[] = [];
  let seen: string | null = null;
  const map = {
    ...mapOf([]),
    getLayer: () => ({}),
    getFilter: () => ["all"],
    setFilter: (id: string, f: unknown) => {
      if (id === "communes-selected") set.push(JSON.stringify(f));
    },
    getLayoutProperty: (id: string) => (id === "communes-selected" ? (seen ?? "none") : "none"),
    setLayoutProperty: (id: string, _p: string, v: string) => {
      if (id === "communes-selected") seen = v;
      if (id === "communes-selected") set.push(v);
    },
    setPaintProperty: () => {},
    getSource: () => undefined,
    on: () => {},
    off: () => {},
  } as never;
  const close = outline(map, ["75118"], false, null);
  Object.assign(globalThis, { location: { search: "?insee=75117" } });
  close();
  assert.equal(betweenTwo(), true, "the legend waits for the next one");
  const next = outline(map, ["75117"], false, null);
  assert.equal(betweenTwo(), false);
  await new Promise((ok) => setTimeout(ok, 120));
  assert.ok(!set.includes("none"), set.join(" "));
  Object.assign(globalThis, { location: { search: "" } });
  next();
  assert.equal(betweenTwo(), false, "closed for good: it says how to open one at once");
  assert.equal(isOpen("75117"), false);
});

test("the mouse there before the areas are drawn: named once they are, unless the map moved", () => {
  const w = globalThis as { window?: unknown };
  const before = w.window;
  w.window = { matchMedia: () => ({ matches: true }) };
  try {
    const hits: Hit[] = [];
    const on = new Map<string, (e?: unknown) => void>();
    const map = Object.assign(mapOf(hits) as object, {
      on: (e: string, f: () => void) => on.set(e, f),
      isMoving: () => false,
      setFeatureState: () => {},
      removeFeatureState: () => {},
    }) as never;
    const tell = (e: string) => on.get(e)?.({ point: P });
    watchHover(map);
    tell("mousemove");
    tell("idle");
    assert.equal(hovered(), null);
    hits.push(commune("93066"));
    tell("idle");
    assert.equal(hovered()?.c, "93066");
    // The map gone elsewhere under a still mouse: nothing until it moves, as before.
    tell("movestart");
    tell("idle");
    assert.equal(hovered(), null);
    tell("mousemove");
    tell("mouseout");
    tell("idle");
    assert.equal(hovered(), null, "nor once it has left the map");
  } finally {
    w.window = before;
  }
});

test("on a camera without a street, the camera is said and no area: what the click opens", () => {
  const { onCamera } = hover;
  const on = new Map<string, (e?: object) => void>();
  let dot = false;
  const map = {
    ...(mapOf([commune("93066")]) as object),
    on: (e: string, f: () => void) => on.set(e, f),
    isMoving: () => false,
    setFeatureState: () => {},
    removeFeatureState: () => {},
    queryRenderedFeatures: (_: unknown, { layers }: { layers: string[] }) =>
      layers.includes("streetless-hit")
        ? dot
          ? [{ properties: { id: "n1" } }]
          : []
        : layers.includes("communes-count")
          ? [{ properties: { c: "93066" }, source: "admin", sourceLayer: "communes" }]
          : [],
  };
  Object.assign(globalThis, { window: { matchMedia: () => ({ matches: true }) } });
  watchHover(map as never);
  let told = 0;
  const off = hover.onHover(() => told++);
  on.get("mousemove")?.({ point: P });
  assert.deepEqual([hovered()?.c, onCamera(), told], ["93066", false, 1]);
  dot = true;
  on.get("mousemove")?.({ point: P });
  assert.deepEqual([hovered(), onCamera(), told], [null, true, 2]);
  on.get("mousemove")?.({ point: P });
  assert.equal(told, 2);
  on.get("mouseout")?.();
  assert.deepEqual([hovered(), onCamera(), told], [null, false, 3]);
  off();
});
