// Surveillance Go's static files (src/go/data.ts): the game tables, a département's panels and
// the coats of arms, each asked once with the build's id, null when missing.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { goData, LENT } from "../src/go/data.ts";

const BUILD = "ci-20260509T085947Z-cd0cc24a";
const TABLES = { version: 1, region: "ci", build_id: BUILD, kinds: [], pairs: {}, communes: {} };
const PLACES = {
  version: 1,
  build_id: BUILD,
  departement: { code: "92", name: "Hauts-de-Seine", cameras: 94, rank: null, of: null },
  communes: { "92026": { name: "Courbevoie", cameras: 94, population: null, epci: null } },
  sources: [],
};
const INDEX = { v: 1, c: ["92026", "75056", "69123", "13055"], d: ["92", "2A"] };

/** A fetch serving `files` (path → JSON, or a Response), noting every address asked. */
function server(files: Record<string, unknown>) {
  const asked: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    const path = url.split("?")[0];
    if (!(path in files)) return new Response("not found", { status: 404 });
    const body = files[path];
    return body instanceof Response ? body : Response.json(body);
  }) as typeof globalThis.fetch;
  return { asked, fetch };
}

const ALL = {
  "/tiles/meta.json": { build_id: BUILD },
  "/data/jeu/tables.json": TABLES,
  "/data/jeu/places/92.json": PLACES,
  "/data/blasons/index.json": INDEX,
};

test("each file is asked once, with the build's id, and kept", async () => {
  const s = server(ALL);
  const d = goData({ buildId: () => BUILD, fetch: s.fetch });
  const [a, b] = await Promise.all([d.tables(), d.tables()]);
  assert.deepEqual(a, TABLES);
  assert.equal(a, b);
  assert.deepEqual(await d.place("92"), PLACES);
  await d.place("92");
  assert.deepEqual(s.asked, [
    `/data/jeu/tables.json?v=${BUILD}`,
    `/data/jeu/places/92.json?v=${BUILD}&f=3`,
  ]);
});

test("without a getter, the build id is tiles/meta.json's, asked once", async () => {
  const s = server(ALL);
  const d = goData({ fetch: s.fetch, base: "" });
  await d.tables();
  await d.place("92");
  assert.deepEqual(s.asked, [
    "/tiles/meta.json",
    `/data/jeu/tables.json?v=${BUILD}`,
    `/data/jeu/places/92.json?v=${BUILD}&f=3`,
  ]);
});

test("a missing file, a failed fetch or a page that is not JSON is null, never an error", async () => {
  const s = server({ ...ALL, "/data/jeu/tables.json": new Response("<!doctype html>") });
  const d = goData({ buildId: () => BUILD, fetch: s.fetch });
  assert.equal(await d.tables(), null);
  assert.equal(await d.place("13"), null);
  const down = goData({
    buildId: () => BUILD,
    fetch: (() => Promise.reject(new TypeError("offline"))) as typeof fetch,
  });
  assert.equal(await down.tables(), null);
  assert.equal(await down.blason("92026"), null);
  const thrown = goData({
    buildId: () => {
      throw new Error("no meta");
    },
    fetch: s.fetch,
  });
  assert.deepEqual(await thrown.place("92"), PLACES);
  assert.equal(s.asked.at(-1), "/data/jeu/places/92.json?f=3");
});

test("a read that failed is asked again by the next screen", async () => {
  let down = true;
  const s = server(ALL);
  const flaky = (async (input: string) => {
    if (!down) return s.fetch(input);
    if (input.includes("index.json")) throw new TypeError("offline");
    return new Response("bad gateway", { status: 502 });
  }) as typeof fetch;
  const d = goData({ buildId: () => BUILD, fetch: flaky });
  assert.equal(await d.blason("92026"), null);
  assert.equal(await d.place("92"), null);
  down = false;
  assert.equal(await d.blason("92026"), `/data/blasons/c/92026.png?v=${BUILD}`);
  assert.deepEqual(await d.place("92"), PLACES);
});

test("a coat of arms: a commune's, a département's, an arrondissement's city's, or null", async () => {
  const s = server(ALL);
  const d = goData({ buildId: () => BUILD, fetch: s.fetch });
  assert.equal(await d.blason("92026"), `/data/blasons/c/92026.png?v=${BUILD}`);
  assert.equal(await d.blason("2A"), `/data/blasons/d/2A.png?v=${BUILD}`);
  assert.equal(await d.blason("75104"), `/data/blasons/c/75056.png?v=${BUILD}`);
  assert.equal(await d.blason("69383"), `/data/blasons/c/69123.png?v=${BUILD}`);
  assert.equal(await d.blason("13216"), `/data/blasons/c/13055.png?v=${BUILD}`);
  assert.equal(await d.blason("92002"), null);
  assert.equal(await d.blason("93"), null);
  assert.equal(s.asked.filter((u) => u.includes("blasons/index.json")).length, 1);
});

// Until 2026-12-28 a missing or cut file was null for as long as the page lived.
test("a file missing, cut or without its fields is no answer: asked again, past the browser's copy", async () => {
  const whole: Record<string, object> = {
    "tables.json": TABLES,
    "places/92.json": PLACES,
    "places/92-outlines.json": { scale: 1, arcs: [], communes: {} },
    "places/positions.json": { scale: 1, x: [], y: [], skip: [], gone: [] },
    "places/france.json": { bits: 1, arcs: "", lengths: "", shapes: {}, breaks: [], departements: {}, towns: [] },
    "places/france-public.json": { bits: 1, arcs: "", lengths: "", shapes: {} },
    "places/border.json": { bits: 1, arcs: "", lengths: "", shapes: {} },
    "places/92-lanes-prudent.json": { scale: 1, n: [], id: [], areas: [], a: [], l: [] },
    "places/streetless.json": { scale: 1, always: 0, n: [], id: [], x: [], y: [], areas: [], a: [] },
  };
  const bad = [
    () => new Response("", { status: 404 }),
    () => new Response('{"bits": 20, "arcs": "ab'),
    () => new Response("{}"),
    () => new Response("[]"),
  ];
  for (const [file, body] of Object.entries(whole))
    for (const [i, answer] of bad.entries()) {
      let down = true;
      const how: (string | undefined)[] = [];
      const d = goData({
        buildId: () => BUILD,
        fetch: (async (_: string, init?: RequestInit) => {
          how.push(init?.cache);
          return down ? answer() : new Response(JSON.stringify(body));
        }) as typeof fetch,
      });
      const read = (): Promise<unknown> =>
        ({
          "tables.json": d.tables,
          "places/92.json": () => d.place("92"),
          "places/92-outlines.json": () => d.outlines("92"),
          "places/positions.json": d.positions,
          "places/france.json": d.france,
          "places/france-public.json": d.francePublic,
          "places/border.json": d.border,
          "places/92-lanes-prudent.json": () => d.lanes("92", 2),
          "places/streetless.json": d.streetless,
        })[file]?.() as Promise<unknown>;
      assert.equal(await read(), null, `${file} ${i}`);
      down = false;
      assert.deepEqual(await read(), body, `${file} ${i}: there now`);
      await read();
      assert.deepEqual(how, [undefined, "reload"], `${file} ${i}: then kept`);
    }
});

test("where each camera stands is asked for by its form too: an older copy is not taken for it", async () => {
  const s = server(ALL);
  await goData({ buildId: () => BUILD, fetch: s.fetch }).positions();
  assert.deepEqual(s.asked, [`/data/jeu/places/positions.json?v=${BUILD}&f=2`]);
  const t = server(ALL);
  await goData({ buildId: () => BUILD, fetch: t.fetch }).streetless();
  assert.deepEqual(t.asked, [`/data/jeu/places/streetless.json?v=${BUILD}&f=2`]);
});

test("without the coats of arms' index, every code is null", async () => {
  const s = server(Object.fromEntries(Object.entries(ALL).filter(([p]) => !p.includes("blasons"))));
  const d = goData({ buildId: () => BUILD, fetch: s.fetch });
  // Two shields drawn together ask once.
  assert.deepEqual(await Promise.all([d.blason("92026"), d.blason("92")]), [null, null]);
  assert.equal(s.asked.filter((u) => u.includes("blasons/")).length, 1);
});

test("an indexed coat of arms whose image does not load is no coat of arms", async () => {
  const s = server(ALL);
  const asked: string[] = [];
  const d = goData({
    buildId: () => BUILD,
    fetch: s.fetch,
    loads: async (url) => {
      asked.push(url);
      return !url.includes("/d/");
    },
  });
  assert.equal(await d.blason("92026"), `/data/blasons/c/92026.png?v=${BUILD}`);
  assert.equal(await d.blason("2A"), null);
  assert.deepEqual(asked, [
    `/data/blasons/c/92026.png?v=${BUILD}`,
    `/data/blasons/d/2A.png?v=${BUILD}`,
  ]);
});

// Read from the device (offline/) for want of a network, an older form of a file stood in for the
// new one for as long as the page lived.
test("a file lent by the device is asked for again as soon as there is a network", async () => {
  let offline = true;
  const old = { ...PLACES, communes: {} };
  let asked = 0;
  const d = goData({
    buildId: () => BUILD,
    offline: () => offline,
    fetch: (async () => {
      asked++;
      return offline
        ? Response.json(old, { headers: { [LENT]: "1" } })
        : Response.json(PLACES);
    }) as typeof fetch,
  });
  assert.deepEqual(await d.place("92"), old);
  assert.equal(await d.place("92"), await d.place("92"), "read once meanwhile");
  offline = false;
  assert.deepEqual(await d.place("92"), PLACES);
  await d.place("92");
  assert.equal(asked, 2);
});

test("a coat of arms is the site's; the device's picture stands in where it does not come", async () => {
  const s = server(ALL);
  let loads = true;
  const d = goData({
    buildId: () => BUILD,
    fetch: s.fetch,
    loads: async () => loads,
    picture: async (url, come) => ((await come()) ? url : "blob:kept"),
  });
  assert.equal(await d.blason("75056"), `/data/blasons/c/75056.png?v=${BUILD}`);
  loads = false;
  assert.equal(await d.blason("92026"), "blob:kept");
  loads = true;
  assert.equal(await d.blason("92026"), `/data/blasons/c/92026.png?v=${BUILD}`);
});
