// Surveillance Go's static files (src/go/data.ts): the game tables, a département's panels and
// the coats of arms, each asked once with the build's id, null when missing.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { goData } from "../src/go/data.ts";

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
    `/data/jeu/places/92.json?v=${BUILD}`,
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
    `/data/jeu/places/92.json?v=${BUILD}`,
  ]);
});

test("a missing file, a failed fetch or a page that is not JSON is null, never an error", async () => {
  const s = server({ ...ALL, "/data/jeu/tables.json": new Response("<!doctype html>") });
  const d = goData({ buildId: () => BUILD, fetch: s.fetch });
  assert.equal(await d.tables(), null);
  assert.equal(await d.place("13"), null);
  await d.place("13");
  assert.equal(s.asked.filter((u) => u.includes("places/13")).length, 1);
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
  assert.equal(s.asked.at(-1), "/data/jeu/places/92.json");
});

test("a read that failed is asked again by the next screen; one that is missing is not", async () => {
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

test("without the coats of arms' index, every code is null", async () => {
  const s = server(Object.fromEntries(Object.entries(ALL).filter(([p]) => !p.includes("blasons"))));
  const d = goData({ buildId: () => BUILD, fetch: s.fetch });
  assert.equal(await d.blason("92026"), null);
  assert.equal(await d.blason("92"), null);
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
