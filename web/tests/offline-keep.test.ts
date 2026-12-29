// A commune kept on the device (web/src/offline/keep.ts, pack.ts): what is asked for and how, what is
// read back, and what is left when it goes wrong halfway. The four archives are the CI extract's
// basemap under four names. In real browsers: bench/smoke-horsligne.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { Compression, PMTiles } from "pmtiles";

const bytes = readFileSync(
  new URL("../../tests/fixtures/ci-basemap.pmtiles", import.meta.url),
) as unknown as Uint8Array<ArrayBuffer>;

const OFF = readFileSync(new URL("../sw/off.js", import.meta.url), "utf8");

class Caches {
  all = new Map<string, Map<string, Response>>();
  /** Told before each write: a full disk throws here. */
  before: (path: string) => void = () => {};
  wrote: string[] = [];
  async open(name: string) {
    if (!this.all.has(name)) this.all.set(name, new Map());
    const m = this.all.get(name) as Map<string, Response>;
    return {
      match: async (k: string) => m.get(k)?.clone(),
      put: async (k: string, r: Response) => {
        this.before(k);
        this.wrote.push(k);
        m.set(k, r);
      },
      keys: async () => [...m.keys()],
      delete: async (k: string) => m.delete(k),
    };
  }
  async keys() {
    return [...this.all.keys()];
  }
  async delete(name: string) {
    return this.all.delete(name);
  }
}

type Asked = { url: string; range: string | null; credentials?: string };
const site = {
  asked: [] as Asked[],
  build: "b1",
  etag: '"a"',
  /** The program as served: its own, the stopping one (off.js as it is), nothing, another page (a
   * portal, a site in repair), or no network at all. */
  program: "on" as "on" | "off" | "absent" | "page" | "down",
  /** Answers in place of the site's. */
  wrong: ((_: string, _n: number) => null) as (url: string, n: number) => Response | null | "cut",
  /** Told of each request as it leaves. */
  then: (_n: number) => {},
  registered: 0,
  /** The shell comes whole. */
  shell: true,
  /** The program begins once it is in. */
  begins: true,
  /** What the browser says this site may use. */
  quota: 1e9,
  /** GET /api/area/shown's answer, when it is not that there is no camera. */
  shown: null as unknown,
};
const basic = (r: Response) => Object.defineProperty(r, "type", { value: "basic" });
const PLACES = "/data/jeu/places/";
const FILES: Record<string, unknown> = {
  "/data/jeu/tables.json": { kinds: [] },
  [`${PLACES}92.json`]: { communes: {} },
  [`${PLACES}border.json`]: { bits: 1 },
  "/data/blasons/index.json": { c: ["92026"], d: [] },
  "/data/blasons/c/92026.png": "png",
  "/api/config": { contributions: true, validation: "live" },
};

const fetched = async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input).replace("http://site", "");
  const range = new Headers(init.headers).get("range");
  if (init.signal?.aborted) throw new DOMException("aborted", "AbortError");
  site.asked.push({ url, range, credentials: init.credentials });
  const n = site.asked.length;
  if (site.program === "down") throw new TypeError("fetch failed");
  site.then(n);
  const wrong = site.wrong(url, n);
  if (wrong === "cut") throw new TypeError("fetch failed");
  if (wrong) return basic(wrong);
  if (url === "/sw.js") {
    if (site.program === "absent") return basic(new Response("", { status: 404 }));
    if (site.program === "page") return basic(new Response("<html>sign in</html>"));
    return basic(new Response(site.program === "on" ? 'const VERSION = "0a1b";\n' : OFF));
  }
  if (range) {
    const [from, to] = range.slice(6).split("-").map(Number);
    const part = bytes.slice(from, to + 1);
    const headers = {
      "Content-Range": `bytes ${from}-${from + part.length - 1}/${bytes.length}`,
      ETag: site.etag,
    };
    return basic(new Response(part, { status: 206, headers }));
  }
  const path = url.split("?")[0];
  const json = (x: unknown) => basic(Response.json(x));
  if (path === "/tiles/meta.json") return json({ build_id: site.build });
  if (path === "/api/area/kept") return json({ build_id: site.build, cameras: {}, list: {} });
  if (path === "/api/area/shown") return site.shown ? json(site.shown) : json({ marks: {}, cameras: {}, named: "0", names: {} });
  if (path === "/api/live") return json({ type: "FeatureCollection", features: [] });
  return path in FILES ? json(FILES[path]) : basic(new Response("", { status: 404 }));
};

/** The browser's locks, as long as one is held: those asked for meanwhile wait, or go without. */
class Locks {
  held: Promise<unknown> | null = null;
  async request(
    _: string,
    how: { ifAvailable?: boolean; signal?: AbortSignal },
    f: (lock: object | null) => Promise<unknown>,
  ): Promise<unknown> {
    while (this.held) {
      if (how.ifAvailable) return f(null);
      if (how.signal?.aborted) throw new DOMException("too long", "AbortError");
      const left = new Promise((done) => how.signal?.addEventListener("abort", done));
      await Promise.race([this.held, left]);
    }
    const mine = f({});
    this.held = mine.catch(() => {});
    try {
      return await mine;
    } finally {
      this.held = null;
    }
  }
}
let locks: Locks | undefined;

const store = new Map<string, string>();
const shell = "habillage-0a1b";
let caches_ = new Caches();
const registration = {
  get active() {
    return site.begins ? {} : null;
  },
  unregister: async () => {
    site.registered = 0;
    return true;
  },
};
const soon = globalThis.setTimeout;
Object.assign(globalThis, {
  fetch: fetched,
  isSecureContext: true,
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
  // What is waited for before another try is not waited for here; one's turn is, a little, and the
  // longest patience whole.
  setTimeout: (f: () => void, ms = 0) => soon(f, ms === 5000 ? 200 : ms < 60_000 ? 0 : ms),
});
Object.defineProperty(globalThis, "caches", { get: () => caches_, configurable: true });
Object.defineProperty(globalThis, "navigator", {
  value: {
    onLine: true,
    get locks() {
      return locks;
    },
    serviceWorker: {
      register: async () => {
        site.registered++;
        const c = await caches_.open(shell);
        if (site.shell) await c.put("/index.html", new Response("<html>"));
        let looked = 0;
        // Just put in: it begins a little later.
        return { installing: null, get active() { return looked++ && site.begins ? {} : null; } };
      },
      getRegistration: async () => (site.registered ? registration : undefined),
    },
    storage: { estimate: async () => ({ quota: site.quota, usage: 0 }) },
  },
  configurable: true,
});

const { agree, keep, keepsWith, kept, onKept, readShelf, refresh, remove, stopKeeping } = await import(
  "../src/offline/keep.ts"
);
const { json, names, NOW, Pack, shelves } = await import("../src/offline/pack.ts");
const { ARCHIVES, around, cover } = await import("../src/offline/cover.ts");

let archives: Record<string, PMTiles> = {};
let build = "b1";
keepsWith({
  archive: (name, anew) => {
    if (anew) delete archives[name];
    archives[name] ??= new PMTiles(`http://site/${name}.pmtiles`);
    return archives[name];
  },
  url: (name) => `http://site/${name}.pmtiles`,
  build: () => build,
});
const reader = new PMTiles("http://site/x.pmtiles");
const header = await new PMTiles("http://site/x.pmtiles").getHeader();
const frame: [number, number, number, number] = [
  header.minLon,
  header.minLat,
  header.maxLon,
  header.maxLat,
];
const city = { insee: "92026", name: "Courbevoie", dep: "92", frame, bytes: 5e5 };
const saved = () => names();
const mark = (name: string) => caches_.all.get(name)?.has("/fini");

beforeEach(async () => {
  locks = new Locks();
  caches_ = new Caches();
  store.clear();
  archives = {};
  build = "b1";
  Object.assign(site, {
    asked: [],
    build: "b1",
    etag: '"a"',
    program: "on",
    wrong: () => null,
    then: () => {},
    registered: 0,
    shell: true,
    begins: true,
    shown: null,
    quota: 1e9,
  });
  await readShelf();
});

test("the shell come, the program not there: not said to be in this device, and nothing left", async () => {
  site.begins = false;
  const real = Date.now;
  let at = real();
  Date.now = () => (at += 200);
  try {
    await keep(city);
  } finally {
    Date.now = real;
  }
  assert.deepEqual([kept().failed?.why, kept().kept.length, await caches_.keys()], ["failed", 0, []]);
});

test("at a visit, a program gone from the browser is put back, the shell there or not; never while stopped", async () => {
  await keep(city);
  for (const program of ["page", "down"] as const) {
    Object.assign(site, { registered: 0, program });
    await refresh(true);
    assert.equal(site.registered, 0, program);
  }
  Object.assign(site, { registered: 0, program: "on" });
  assert.ok(caches_.all.has(shell), "its shell is there");
  await refresh(true);
  assert.equal(site.registered, 1);
  await refresh(true);
  assert.equal(site.registered, 1, "there already: left as it is");
  Object.assign(site, { registered: 0, program: "off" });
  await refresh(true);
  assert.deepEqual([site.registered, await caches_.keys()], [0, []]);
});

test("a commune kept is read back tile by tile as the archives have it", async () => {
  await keep(city);
  assert.equal(kept().failed, null);
  assert.equal(kept().kept.length, 1);
  const pack = new Pack(kept().kept[0], (d) => reader.decompress(d, Compression.Gzip));
  const source = new PMTiles("http://site/again.pmtiles");
  let full = 0;
  for (const name of ARCHIVES)
    for (const [z, x, y] of cover(name, frame)) {
      const want = await source.getZxy(z, x, y);
      const got = await pack.tile(name, z, x, y);
      assert.ok(got, `${name} ${z}/${x}/${y}`);
      assert.deepEqual(new Uint8Array(got), new Uint8Array(want?.data ?? new ArrayBuffer(0)));
      if (want) full++;
    }
  assert.ok(full > 20, `${full} tiles`);
  assert.equal(await pack.tile("basemap", 14, 0, 0), null, "a tile elsewhere is not the pack's");
  assert.equal(await pack.tile("basemap", 15, 16591, 11266), null, "nor a finer one");
  assert.deepEqual(await (await pack.file(`${PLACES}92.json?v=b1&f=3`))?.json(), { communes: {} });
  assert.equal((await pack.file("/data/blasons/c/92026.png"))?.status, 200);
  assert.ok(site.registered, "the program that opens the page came with it");
});

test("the mark that all is there is written last", async () => {
  await keep(city);
  assert.equal(caches_.wrote.at(-1), "/fini");
});

test("not said kept before the site itself is there, whole: it would not open", async () => {
  site.shell = false;
  await keep(city);
  assert.equal(kept().kept.length, 0);
  assert.equal(kept().failed?.why, "network");
  const [half] = await saved();
  assert.equal(mark(half), false);
  site.shell = true;
  await keep(city);
  assert.equal(kept().kept.length, 1);
  assert.deepEqual(await saved(), [half]);
});

test("the API is asked without the session, for what anyone reads, and nothing of an account", async () => {
  await keep(city);
  const api = site.asked.filter((a) => a.url.startsWith("/api/"));
  assert.deepEqual(api.map((a) => a.url.split("?")[0]).sort(), [
    "/api/area/kept",
    "/api/area/shown",
    "/api/config",
    "/api/live",
  ]);
  assert.ok(api.every((a) => a.credentials === "omit"));
});

test("what is asked of the cameras goes as far as the tiles draw them, past the commune's frame", async () => {
  await keep(city);
  await agree();
  const boxes = site.asked.flatMap(({ url }) => /^\/api\/(?:live|area\/shown)\?.*bbox=([\d.,]+)/.exec(url)?.[1] ?? []);
  assert.equal(boxes.length, 3);
  for (const box of boxes) assert.deepEqual(box.split(",").map(Number), around(frame));
});

test("the network lost halfway: nothing is served, and the next try asks for the rest only", async () => {
  let pieces = 0;
  site.wrong = (url) => (url.includes("streets") && ++pieces > 3 ? "cut" : null);
  await keep(city);
  assert.equal(kept().failed?.why, "network");
  assert.equal(kept().kept.length, 0);
  const [half] = await saved();
  assert.equal(mark(half), false);
  const have = [...(caches_.all.get(half)?.keys() ?? [])].filter((k) => k.startsWith("/tuiles/"));
  assert.ok(have.length, "what had come stays");

  site.wrong = () => null;
  site.asked = [];
  await keep(city);
  assert.equal(kept().kept.length, 1);
  assert.deepEqual(await saved(), [half], "the same copy, made whole");
  const all = kept().kept[0].plan.pieces.length;
  const asked = site.asked.filter((a) => a.range && !a.range.startsWith("bytes=0-")).length;
  assert.equal(asked, all - have.length);
});

test("a tab closed halfway: gone on with at the next visit, by itself", async () => {
  site.wrong = (url) => (url.startsWith("/api/live") ? "cut" : null);
  await keep(city);
  site.wrong = () => null;
  await refresh(false);
  assert.equal(kept().kept.length, 0, "not on a network to be spared");
  await refresh(true);
  assert.equal(kept().kept.length, 1);
});

test("the archive replaced while it is read: begun again, never two of them in one", async () => {
  let n = 0;
  site.wrong = (url) => {
    if (url.includes("detail") && ++n === 2) site.etag = '"b"';
    return null;
  };
  await keep(city);
  assert.equal(kept().kept.length, 1);
  const { plan } = kept().kept[0];
  assert.deepEqual([...new Set(ARCHIVES.map((a) => plan.archives[a].etag))], ['"b"']);
  assert.equal((await saved()).length, 1);
});

test("another build of the map online than this page's: nothing is mixed, nothing is left", async () => {
  site.build = "b2";
  await keep(city);
  assert.equal(kept().failed?.why, "failed");
  assert.deepEqual(await saved(), []);
});

test("no error, no part and no page in place of a file is ever kept", async () => {
  const wrong: [string, () => Response][] = [
    [`${PLACES}92.json`, () => new Response("<html>", { status: 200 })],
    [`${PLACES}92.json`, () => new Response("{}", { status: 206 })],
    [`${PLACES}92.json`, () => new Response("", { status: 403 })],
    ["/api/area/kept", () => new Response("{}", { status: 404 })],
    ["/api/area/kept", () => Response.json({ build_id: "other" })],
    ["/streets.pmtiles", () => new Response(bytes, { status: 200 })],
  ];
  for (const [path, r] of wrong) {
    site.wrong = (url) => (url.startsWith(path) ? r() : null);
    await keep(city);
    assert.equal(kept().kept.length, 0, path);
    assert.deepEqual(await saved(), [], path);
  }
});

test("a server in need is asked again, then left alone", async () => {
  site.wrong = (url) => (url.startsWith("/api/live") ? new Response("", { status: 503 }) : null);
  await keep(city);
  assert.equal(site.asked.filter((a) => a.url.startsWith("/api/live")).length, 3);
  // « réessayez », not « the network stopped »; what had come waits for that try.
  assert.equal(kept().failed?.why, "failed");
  assert.equal((await saved()).length, 1);
  assert.equal(kept().kept.length, 0);
  site.wrong = () => null;
  site.asked = [];
  await keep(city);
  assert.equal(kept().kept.length, 1);
  assert.equal(site.asked.filter((a) => a.range && !a.range.startsWith("bytes=0-")).length, 0);
});

test("no room: said, and nothing left", async () => {
  let n = 0;
  caches_.before = (path) => {
    if (path.startsWith("/tuiles/") && ++n > 2)
      throw new DOMException("full", "QuotaExceededError");
  };
  await keep(city);
  assert.equal(kept().failed?.why, "room");
  assert.deepEqual(await saved(), []);
  assert.equal(site.registered, 0, "nothing kept, no program");
});

test("room for the commune, not for the site itself: said before anything is read", async () => {
  site.quota = 1.5e6;
  await keep(city);
  assert.equal(kept().failed?.why, "room");
  assert.deepEqual([await caches_.keys(), site.registered], [[], 0]);
  assert.equal(site.asked.filter((a) => a.range).length, 0);
  // The site there already, for another commune: only the commune has to fit.
  site.quota = 1e9;
  await keep({ ...city, insee: "92027" });
  site.quota = 1.5e6;
  await keep(city);
  assert.equal(kept().kept.length, 2);
});

test("the disk full while the site itself comes: the room is said, not the network, nothing left", async () => {
  site.shell = false;
  caches_.before = () => {
    if (site.registered) throw new DOMException("full", "QuotaExceededError");
  };
  await keep(city);
  assert.equal(kept().failed?.why, "room");
  assert.deepEqual([await caches_.keys(), site.registered], [[], 0]);
});

test("« arrêter » leaves nothing", async () => {
  const off = onKept((s) => {
    if (s.job && s.job.read > 0) stopKeeping();
  });
  await keep(city);
  off();
  assert.deepEqual([kept().job, kept().failed, kept().kept], [null, null, []]);
  assert.deepEqual(await saved(), []);
});

test("« retirer » erases it; the last one takes the program, the shell and the mark away", async () => {
  await keep(city);
  await keep({ ...city, insee: "92027" });
  assert.equal(kept().kept.length, 2);
  await remove("92026");
  assert.deepEqual(kept().kept.map((k) => k.plan.insee), ["92027"]);
  assert.ok(site.registered && store.size);
  await remove("92027");
  assert.deepEqual(await caches_.keys(), []);
  assert.equal(site.registered, 0);
  assert.equal(store.size, 0);
});

test("kept for more than 30 days, or of another build: made again, the old one there until then", async () => {
  await keep(city);
  const [old] = await saved();
  await refresh(true);
  assert.deepEqual(await saved(), [old], "kept today: nothing to do");

  build = "b2";
  site.build = "b2";
  site.wrong = (url) => (url.startsWith("/api/live") ? "cut" : null);
  await refresh(true);
  assert.equal(kept().kept[0].cache, old, "the new one cut short, the old one serves");
  assert.equal(kept().failed, null, "nobody had asked: nothing is said");
  site.wrong = () => null;
  await refresh(true);
  assert.equal((await saved()).length, 1);
  assert.notEqual(kept().kept[0].cache, old);
  assert.equal(kept().kept[0].plan.build, "b2");

  const [now] = await saved();
  const day = new Date(Date.now() - 31 * 86_400_000).toISOString().slice(0, 10);
  const done = caches_.all.get(now) as Map<string, Response>;
  done.set("/fini", Response.json({ day, bytes: 1 }));
  await refresh(true);
  assert.notEqual((await saved())[0], now);
  assert.equal((await shelves()).whole.length, 1);
});

test("the site stops the program: the page erases what is kept; a network that fails does not", async () => {
  await keep(city);
  site.program = "down";
  await refresh(true);
  site.program = "on";
  site.wrong = (url) => (url === "/sw.js" ? new Response("", { status: 502 }) : null);
  await refresh(true);
  assert.equal((await saved()).length, 1);
  site.wrong = () => null;
  // No program, or a page that is not one, is not the stopping version: nothing is erased.
  for (const other of ["absent", "page"] as const) {
    site.program = other;
    await refresh(true);
    assert.equal(kept().kept.length, 1, other);
    assert.ok(site.registered && store.size, other);
    await keep({ ...city, insee: "92027" });
    assert.equal(kept().failed?.why, "off", "nothing more is kept meanwhile");
    assert.equal((await saved()).length, 1);
  }
  site.program = "off";
  await refresh(true);
  assert.deepEqual(await caches_.keys(), []);
  assert.equal(site.registered, 0);
  assert.equal(store.size, 0);
  await keep(city);
  assert.equal(kept().failed?.why, "off");
  assert.deepEqual(await saved(), []);
});

for (const old of [false, true])
  test(`« garder » as a visit tidies${old ? ", in a browser without locks" : ""}: the mark, the name and the program stay`, async () => {
    if (old) locks = undefined;
    let last = 0;
    for (let at = 1; at === 1 || at <= last; at++) {
      caches_ = new Caches();
      store.clear();
      Object.assign(site, { asked: [], registered: 0, then: () => {} });
      await readShelf();
      let tidied: Promise<void> | null = null;
      const first = site.asked.length;
      site.then = (n) => {
        if (n === first + at) tidied ??= refresh(true);
      };
      // What the account's name is kept by (account/session.ts): told once the mark is there.
      let named = false;
      const off = onKept(() => {
        named = store.has("lacarte.gardees");
      });
      await keep({ ...city, insee: "92026" });
      last = Math.max(last, Math.min(site.asked.length, 14));
      await tidied;
      off();
      assert.ok(tidied, `at request ${at}`);
      assert.deepEqual(
        [store.get("lacarte.gardees"), named, kept().kept.length, (await saved()).length],
        ["1", true, 1, 1],
        `tidied at request ${at}`,
      );
      assert.ok(site.registered && caches_.all.has(shell), `the program, at request ${at}`);
    }
    assert.ok(last > 8);
  });

test("another tab is keeping one: nothing of its is tidied; closed halfway, its rest is", async () => {
  store.set("lacarte.gardees", "1");
  site.registered = 1;
  let closed = () => {};
  const other = (locks as Locks).request("lacarte.garder", {}, async () => {
    await caches_.open("horsligne-92026-other"); // Its plan not written yet.
    await new Promise<void>((done) => {
      closed = done;
    });
  });
  await refresh(true);
  assert.deepEqual(await caches_.keys(), ["horsligne-92026-other"]);
  assert.ok(store.has("lacarte.gardees") && site.registered);
  // Pressed here meanwhile: not done, and said.
  await keep(city);
  assert.equal(kept().failed?.why, "failed");
  assert.equal(kept().job, null);
  // The browser gives a closed tab's lock back.
  closed();
  await other;
  await refresh(true);
  assert.deepEqual([await caches_.keys(), site.registered], [[], 0]);
  assert.ok(!store.has("lacarte.gardees"));
});

test("« garder » pressed while a visit tidies: it waits its turn, a moment", async () => {
  const tidying = (locks as Locks).request("lacarte.garder", {}, () => new Promise((d) => soon(d, 60)));
  await keep(city);
  await tidying;
  assert.equal(kept().failed, null);
  assert.equal(kept().kept.length, 1);
});

test("the mark lost while a commune is kept: there at the end, whatever took it", async () => {
  site.then = () => store.delete("lacarte.gardees");
  await keep(city);
  site.then = () => {};
  assert.equal(store.get("lacarte.gardees"), "1");
});

test("at each visit, what the site still shows is written beside the copy, by its changed parts", async () => {
  const names = { n1: ["Rocade", "Méduse Rose"] };
  site.shown = { marks: { 1: "aa", 2: "bb" }, cameras: { 1: ["n1", "n11"], 2: ["n2"] }, named: "dd", names };
  await keep(city);
  const [name] = await saved();
  const now = async () => json(await caches_.open(name), NOW) as Promise<unknown>;
  site.asked = [];
  site.shown = { marks: { 1: "aa", 2: "bb" }, cameras: {}, named: "dd" };
  await agree();
  assert.equal(site.asked.length, 1, "one request a commune, whatever the network");
  assert.match(site.asked[0].url, /^\/api\/area\/shown\?insee=92026&bbox=[\d.,]+&known=1:aa,2:bb,n:dd$/);
  assert.equal(site.asked[0].credentials, "omit");
  assert.equal(await now(), null, "nothing changed, nothing written");
  site.shown = { marks: { 1: "cc", 2: "bb" }, cameras: { 1: ["n11"] }, named: "dd" };
  await agree();
  assert.deepEqual(await now(), {
    marks: { 1: "cc", 2: "bb" },
    cameras: { 1: ["n11"], 2: ["n2"] },
    named: "dd",
    names,
  });
  // The names alone changed.
  site.shown = { marks: { 1: "cc", 2: "bb" }, cameras: {}, named: "ee", names: {} };
  await agree();
  assert.deepEqual(await now(), {
    marks: { 1: "cc", 2: "bb" },
    cameras: { 1: ["n11"], 2: ["n2"] },
    named: "ee",
    names: {},
  });
  // An error, another page, an answer that lacks a part: nothing is said of any camera.
  const wrong = [
    () => new Response("", { status: 503 }),
    () => new Response("<html>"),
    () => Response.json({}),
    () => Response.json({ marks: { 9: "zz" }, cameras: {}, named: "ee" }),
    () => Response.json({ marks: { 1: "cc", 2: "bb" }, cameras: {}, named: "ff" }),
  ];
  const before = await now();
  for (const r of wrong) {
    site.wrong = () => r();
    await agree();
    assert.deepEqual(await now(), before);
  }
});
