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

const { keptFetch, offline, readMeta, retryNet, startKept } = await import("../src/offline/index.ts");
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
