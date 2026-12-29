// What the map's page reads of a kept commune, and when (web/src/offline/index.ts): with a network,
// the small files the site makes again at each deploy are the server's; the device answers for one
// that is gone, mute, cut halfway or in error. In real browsers: bench/smoke-horsligne.mjs.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const TABLES = "/data/jeu/tables.json";
type Way = "answers" | "gone" | "mute" | "cut" | "stops" | "error" | "page" | "absent";
const site = { way: "answers" as Way, asked: [] as { path: string; cache?: string }[] };
const NEW = { kinds: ["new"] };
const OLD = { kinds: ["old"] };

const aborted = (signal?: AbortSignal | null) =>
  new Promise<never>((_, fail) =>
    signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError"))),
  );
/** A body whose first half comes, and then nothing, or an error. */
const half = (end: "cut" | "stops", signal?: AbortSignal | null) =>
  new ReadableStream({
    start: (c) => {
      c.enqueue(new TextEncoder().encode('{"kin'));
      if (end === "cut") c.error(new TypeError("network error"));
      else signal?.addEventListener("abort", () => c.error(new DOMException("", "AbortError")));
    },
  });
const JSONS = { headers: { "Content-Type": "application/json" } };
const fetched = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const path = input.split("?")[0];
  site.asked.push({ path, cache: init.cache });
  if (site.way === "gone") throw new TypeError("fetch failed");
  if (site.way === "mute") return aborted(init.signal);
  if (path === "/tiles/meta.json") return Response.json({ build_id: "b1" });
  if (site.way === "cut" || site.way === "stops")
    return new Response(half(site.way, init.signal), JSONS);
  if (site.way === "error") return new Response("", { status: 502 });
  if (site.way === "absent") return new Response("", { status: 404 });
  if (site.way === "page") return new Response("<html>", { headers: { "Content-Type": "text/html" } });
  return Response.json(NEW);
};

const holds = new Map<string, Response>();
const cache = { match: async (k: string) => holds.get(k)?.clone(), keys: async () => [] };
const waits: number[] = [];
const soon = globalThis.setTimeout;
const heard: Record<string, () => void> = {};
const listen = (type: string, f: () => void) => {
  heard[type] = f;
};
Object.assign(globalThis, {
  fetch: fetched,
  isSecureContext: true,
  location: { origin: "http://site" },
  addEventListener: listen,
  document: {
    addEventListener: listen,
    visibilityState: "visible",
    documentElement: { hasAttribute: () => false, toggleAttribute: () => {} },
  },
  localStorage: { getItem: () => "1", setItem: () => {}, removeItem: () => {} },
  caches: { keys: async () => ["horsligne-92026-a"], open: async () => cache },
  // Each wait noted and cut short; between two tries of the probe, left to the test.
  setTimeout: (f: () => void, ms = 0) => {
    waits.push(ms);
    return ms === 3000 || ms >= 5000 ? soon(() => {}, 0) : soon(f, ms ? 5 : 0);
  },
});
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
const put = (path: string, x: unknown) => holds.set(path, Response.json(x));
const plan = { v: 1, insee: "92026", name: "Courbevoie", dep: "92", frame: [2, 48, 3, 49], build: "b1" };
put("/plan", plan);
put("/fini", { day: "2026-12-29", bytes: 1 });
put(TABLES, OLD);

const { api, keptFetch, offline, pointKept, readMeta, retryNet, startKept } = await import("../src/offline/index.ts");
await startKept();
await readMeta("/tiles/meta.json");
const read = async (path = `${TABLES}?v=b1`) => (await keptFetch(path)).json();

beforeEach(async () => {
  site.way = "answers";
  await retryNet();
  assert.equal(offline(), false);
  site.asked = [];
  waits.length = 0;
});

test("with a network, the server's file, even where the same build's is kept", async () => {
  assert.deepEqual(await read(), NEW);
  // Not the browser's own copy either: it says nothing of a file made again under the same build.
  assert.deepEqual(site.asked, [{ path: TABLES, cache: "no-cache" }]);
});

test("the network gone, mute, cut or stopped halfway, a server in error: the kept one", async () => {
  for (const way of ["gone", "mute", "cut", "stops", "error", "page"] as const) {
    await retryNet();
    site.way = way;
    waits.length = 0;
    assert.deepEqual(await read(), OLD, way);
    if (way === "mute" || way === "stops") assert.ok(waits.includes(4000), `${way}: ${waits}`);
    site.way = "answers";
  }
});

test("a file the server has no more is not brought back by the device", async () => {
  site.way = "absent";
  assert.equal((await keptFetch(TABLES)).status, 404);
});

test("without a network, the kept one at once, nothing asked; what is not kept fails", async () => {
  site.way = "gone";
  await retryNet();
  await retryNet();
  assert.equal(offline(), true);
  site.asked = [];
  waits.length = 0;
  assert.deepEqual(await read(), OLD);
  await assert.rejects(() => keptFetch("/data/jeu/places/13.json"), TypeError);
  assert.deepEqual([site.asked, waits], [[], []]);
});

test("a camera's dot without network: where a visit brings the copy up to date, nowhere else", async () => {
  assert.ok(pointKept([5, 45]), "with a network, all of France's");
  site.way = "gone";
  await retryNet();
  await retryNet();
  // The frame, a tile past it, then the rest of the country.
  assert.deepEqual([[2.5, 48.5], [2.0001, 47.999], [3.05, 48.5], [5, 45]].map((at) => pointKept(at as [number, number])), [
    true, true, false, false,
  ]);
});

// --- a camera taken off the map since ---------------------------------------------------------

const NAMES: Record<string, string> = { n1: "Méduse Rose", n2: "Bulot Vert" };
const sheet = (id: string, kind: string, owner: string, name: string | null = null) => ({
  camera: id,
  name: NAMES[id],
  kind,
  commune: { code: "92026" },
  surveyed: { n: 2, of: 6 },
  lines: {
    position: { status: "surveyed", value: [2.5, 48.5] },
    owner: { status: "surveyed", value: owner, name },
    height: { status: "assumed", value: 4 },
  },
});
const row = (id: string, name: string) => ({
  camera: id,
  name,
  kind: id === "n1" ? "dome" : "fixed",
  surveyed: { n: 2 },
  rarity: null,
});
const live = (id: string, lng: number, removed = false) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lng, 48.5] },
  properties: { c: id, k: "dome", added: !removed, removed },
});
const NONE = { named: "0", names: {} };
const get = (path: string) => api.kept(path) as Promise<any>;

test("one the site shows no more is nowhere without network: sheet, list, counts, search, point, field", async () => {
  put("/cameras", {
    list: {
      rows: [row("n1", "Méduse Rose"), row("n2", "Bulot Vert"), row("c0123456789ab", "Crabe")],
      total: 3,
      counts: { dome: 1, fixed: 2 },
      units: { 92026: 3 },
      owners: { public: 1, private_outdoor: 2 },
      surveyed: { n: 6, of: 18, lines: { position: 3, owner: 3, height: 0 } },
      operators: [["Mairie", 1]],
      todo: { total: 4, rows: [row("n1", "Méduse Rose"), row("n2", "Bulot Vert")] },
    },
    cameras: {
      n1: sheet("n1", "dome", "public", "Mairie"),
      n2: sheet("n2", "fixed", "private_outdoor"),
      c0123456789ab: sheet("c0123456789ab", "fixed", "private_outdoor"),
    },
  });
  put("/vivant", { features: [live("c0123456789ab", 2.4), live("n8", 2.6, true)] });
  put("/montrees", {
    marks: { 1: "a", 2: "b", 3: "c", b: "d" },
    cameras: { 1: ["n1"], 2: ["n2"], 3: ["n3"], b: ["c0123456789ab"] },
    ...NONE,
  });
  const BOX = "/api/live?bbox=2,48,3,49";
  const drawn = async () =>
    Object.fromEntries((await get(BOX)).features.map((f: any) => [f.properties.c, f.properties.removed]));
  assert.equal((await get("/api/camera?camera=n1")).kind, "dome");
  assert.equal((await get("/api/area/cameras?insee=92026&page=0")).total, 3);
  assert.deepEqual(await drawn(), { c0123456789ab: false, n8: true });

  // At a visit with network since: n1, an add, and n3, of the commune beside, are gone.
  put("/montrees-depuis", { marks: { 2: "b" }, cameras: { 2: ["n2"] }, ...NONE });
  assert.equal(await get("/api/camera?camera=n1"), undefined);
  assert.equal(await get("/api/camera?camera=c0123456789ab"), undefined);
  assert.ok(await get("/api/camera?camera=n2"));
  const list = await get("/api/area/cameras?insee=92026&page=0");
  assert.deepEqual(list.rows.map((r: any) => r.camera), ["n2"]);
  assert.deepEqual([list.total, list.matched, list.counts, list.units], [1, 1, { fixed: 1 }, { 92026: 1 }]);
  assert.deepEqual([list.owners, list.operators], [{ public: 0, private_outdoor: 1 }, []]);
  assert.deepEqual(list.surveyed, { n: 2, of: 6, lines: { position: 1, owner: 1, height: 0 } });
  assert.deepEqual([list.todo.total, list.todo.rows.map((r: any) => r.camera)], [3, ["n2"]]);
  assert.equal((await get("/api/search?q=meduse")).cameras.total, 0);
  assert.equal((await get("/api/search?q=bulot")).cameras.total, 1);
  assert.deepEqual(await drawn(), { n1: true, c0123456789ab: true, n3: true, n8: true });

  // Put back, it is there again.
  put("/montrees-depuis", { marks: { 1: "a", 2: "b" }, cameras: { 1: ["n1"], 2: ["n2"] }, ...NONE });
  assert.equal((await get("/api/camera?camera=n1")).kind, "dome");
  assert.equal((await get("/api/area/cameras?insee=92026&page=0")).total, 2);
  assert.deepEqual(await drawn(), { c0123456789ab: true, n3: true, n8: true });
});

test("a name written that the site says no longer is nowhere without network: the drawn one is back", async () => {
  // Kept with a written name on n2 and a drawn one on n1; then n1 is named, and n2 no longer.
  const all = { marks: { 1: "a", 2: "b" }, cameras: { 1: ["n1"], 2: ["n2"] } };
  const live2 = { ...live("n2", 2.4), properties: { ...live("n2", 2.4).properties, name: "Bulot Vert" } };
  put("/vivant", { features: [live2] });
  put("/montrees", { ...all, named: "x", names: { n2: ["Bulot Vert", "Bulot Calme"] } });
  put("/montrees-depuis", { ...all, named: "y", names: { n1: ["Rocade", "Méduse Rose"] } });
  const names = async () => {
    const list = await get("/api/area/cameras?insee=92026&page=0");
    const found = async (q: string) => (await get(`/api/search?q=${q}`)).cameras.rows.map((r: any) => r.name);
    return {
      list: list.rows.map((r: any) => r.name).slice(0, 2),
      todo: list.todo.rows.map((r: any) => r.name),
      sheets: [(await get("/api/camera?camera=n1")).name, (await get("/api/camera?camera=n2")).name],
      map: (await get("/api/live?bbox=2,48,3,49")).features.find((f: any) => f.properties.c === "n2").properties.name,
      found: [await found("bulot"), await found("vert"), await found("rocade"), await found("meduse")],
    };
  };
  const now = {
    list: ["Rocade", "Bulot Calme"],
    todo: ["Rocade", "Bulot Calme"],
    sheets: ["Rocade", "Bulot Calme"],
    map: "Bulot Calme",
    found: [["Bulot Calme"], [], ["Rocade"], []],
  };
  assert.deepEqual(await names(), now);
  // Refused as well: the drawn name of the copy itself.
  put("/montrees-depuis", { ...all, named: "z", names: {} });
  assert.deepEqual((await names()).sheets, ["Méduse Rose", "Bulot Calme"]);
  // No visit since the copy: as it was kept.
  holds.delete("/montrees-depuis");
  assert.deepEqual((await names()).sheets, ["Méduse Rose", "Bulot Vert"]);
});
