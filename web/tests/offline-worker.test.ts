// The service worker's own rules (web/sw/sw.js), run here as a browser runs it, its events sent by
// hand: which requests it answers, what it keeps of an answer, which shell serves and when one
// leaves. In real browsers: bench/smoke-horsligne.mjs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { listed, shellFiles, writeWorker } from "../scripts/offline-shell.mjs";

const HOST = "https://site.example";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Cache Storage, in memory: its names in the order they were made. */
class Store {
  all = new Map<string, Map<string, Response>>();
  open(name: string) {
    if (!this.all.has(name)) this.all.set(name, new Map());
    const m = this.all.get(name) as Map<string, Response>;
    const at = (k: string | Request) => (typeof k === "string" ? k : new URL(k.url).pathname);
    return Promise.resolve({
      match: async (k: string) => m.get(at(k))?.clone(),
      put: async (k: string, r: Response) => void m.set(at(k), r),
      keys: async () => [...m.keys()],
    });
  }
  keys() {
    return Promise.resolve([...this.all.keys()]);
  }
  delete(name: string) {
    return Promise.resolve(this.all.delete(name));
  }
}

type Init = { cache?: string; signal?: AbortSignal; mode?: string; redirect?: string };
type Net = (path: string, init?: Init) => Promise<Response> | Response;
const answer = (body: string, status = 200) => {
  const r = new Response(body, { status, headers: { "Content-Security-Policy": "strict" } });
  Object.defineProperty(r, "type", { value: "basic" });
  return r;
};

/** sw.js (or off.js) loaded for a shell, over `store` and `net`. */
function worker(
  shell: Record<string, string>,
  store: Store,
  net: Net,
  { version = "v1", source = "sw.js", wait = (ms: number) => ms } = {},
) {
  const on: Record<string, (e: unknown) => void> = {};
  const registration = { installing: null, waiting: null, unregistered: false } as {
    installing: unknown;
    waiting: unknown;
    unregistered: boolean;
    unregister?: () => Promise<boolean>;
  };
  registration.unregister = async () => {
    registration.unregistered = true;
    return true;
  };
  let skipped = false;
  const clients = { open: 1 };
  const self = {
    location: new URL(HOST),
    registration,
    clients: {
      claim: async () => {},
      matchAll: async () => Array.from({ length: clients.open }),
    },
    skipWaiting: () => {
      skipped = true;
    },
    addEventListener: (type: string, f: (e: unknown) => void) => {
      on[type] = f;
    },
  };
  const code = readFileSync(new URL(`../sw/${source}`, import.meta.url), "utf8")
    .replace('const VERSION = "dev"', `const VERSION = "${version}"`)
    .replace(
      "const SHELL = [];",
      `const SHELL = ${JSON.stringify(Object.entries(shell).map(([p, s]) => [p, sha(s)]))};`,
    );
  vm.runInNewContext(code, {
    self,
    caches: store,
    crypto: globalThis.crypto,
    URL,
    Headers,
    Response,
    TextDecoder,
    TextEncoder,
    Uint8Array,
    Array,
    Date,
    setTimeout: (f: (v: unknown) => void, ms: number, v: unknown) => setTimeout(f, wait(ms), v),
    AbortController,
    fetch: async (q: string | { url: string }, init?: Init) =>
      net(new URL(typeof q === "string" ? q : q.url, HOST).pathname, init),
  });
  const send = async (type: string, data?: unknown, ports: unknown[] = []) => {
    let done: Promise<unknown> = Promise.resolve();
    on[type]?.({
      data,
      ports,
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    await done;
  };
  /** The worker's answer to a request, or null when it lets it go past. */
  const ask = (path: string, q: Record<string, unknown> = {}): Promise<Response> | null => {
    let given: Promise<Response> | null = null;
    const url = path.startsWith("http") ? path : HOST + path;
    on.fetch({
      request: { url, method: "GET", mode: "cors", headers: new Headers(), ...q },
      respondWith: (r: Promise<Response>) => {
        given = r;
      },
    });
    return given;
  };
  return { send, ask, registration, clients, skipped: () => skipped };
}

const V1 = {
  "/index.html": "<!doctype html><html lang=fr>one",
  "/assets/main-1.js": "one",
  "/assets/lib-0.js": "lib",
  "/carte-prepaint.js": "paint one",
};
const V2 = {
  "/index.html": "<!doctype html><html lang=fr>two",
  "/assets/main-2.js": "two",
  "/assets/lib-0.js": "lib",
  "/carte-prepaint.js": "paint two",
};
const serve =
  (files: Record<string, string>, asked: string[] = []): Net =>
  (path) => {
    asked.push(path);
    const at = path === "/" ? "/index.html" : path;
    return at in files ? answer(files[at]) : answer("", 404);
  };
const dead: Net = () => Promise.reject(new TypeError("no network"));
const NAV = { mode: "navigate" };

test("a request that is not the shell's goes past the worker", () => {
  const w = worker(V1, new Store(), dead);
  for (const path of [
    "/api/me",
    "/api/camera?camera=n1",
    "/api/review/contributions",
    "/revue-prepaint.js",
    "/registre/index.json",
    "/tiles/meta.json",
    "/tiles/streets.pmtiles",
    "/basemap/basemap.pmtiles",
    "/data/jeu/tables.json",
    "/sw.js",
    "https://elsewhere.example/assets/main-1.js",
  ])
    assert.equal(w.ask(path), null, path);
  for (const path of ["/revue", "/revue.html", "/registre/commune/1", "/licences.txt", "/og.jpg"])
    assert.equal(w.ask(path, NAV), null, path);
  // No place's, no camera's: the server's own 404, and a camera's picture is no page.
  for (const path of ["/commune/", "/camera/n1/image.png", "/partage/ab.png", "/communes"])
    assert.equal(w.ask(path, NAV), null, path);
  assert.equal(w.ask("/", { ...NAV, method: "POST" }), null);
  assert.equal(w.ask("/assets/main-1.js", { method: "HEAD" }), null);
  assert.equal(w.ask("/assets/main-1.js", { headers: new Headers({ range: "bytes=0-1" }) }), null);
});

test("the shell is kept whole, the page last, and said to be the device's", async () => {
  const store = new Store();
  const w = worker(V1, store, serve(V1));
  await w.send("install");
  const c = store.all.get("habillage-v1") as Map<string, Response>;
  assert.deepEqual([...c.keys()].sort(), Object.keys(V1).sort());
  assert.equal([...c.keys()].at(-1), "/index.html");
  const page = c.get("/index.html") as Response;
  assert.equal(await page.clone().text(), '<!doctype html><html data-kept="" lang=fr>one');
  assert.equal(page.headers.get("content-security-policy"), "strict");
});

for (const [what, bad] of [
  ["an error", () => answer("one", 500)],
  ["a part", () => answer("one", 206)],
  ["another page (a network that asks to sign in)", () => answer("<html>sign in")],
  [
    "a redirect",
    () => {
      const r = answer("one");
      Object.defineProperty(r, "redirected", { value: true });
      return r;
    },
  ],
  ["an answer cut midway", () => {
    const r = answer("one");
    r.arrayBuffer = () => Promise.reject(new TypeError("cut"));
    return r;
  }],
] as [string, () => Response][])
  test(`${what} is never kept, and the shell without it never serves`, async () => {
    const store = new Store();
    const good = serve(V1);
    const w = worker(V1, store, (p, i) => (p === "/assets/main-1.js" ? bad() : good(p, i)));
    await assert.rejects(w.send("install"));
    const c = store.all.get("habillage-v1") as Map<string, Response>;
    assert.equal(c.has("/assets/main-1.js"), false);
    assert.equal(c.has("/index.html"), false);
    // Without network, nothing pretends to be the page.
    const later = worker(V1, store, dead, { wait: () => 1 });
    await assert.rejects(later.ask("/", NAV) as Promise<Response>);
  });

test("cut short, the next visit reads only what was missing", async () => {
  const store = new Store();
  const half: Net = (p) => (p === "/carte-prepaint.js" ? answer("", 503) : serve(V1)(p));
  await assert.rejects(worker(V1, store, half).send("install"));
  const asked: string[] = [];
  await worker(V1, store, serve(V1, asked)).send("install");
  assert.deepEqual(asked, ["/carte-prepaint.js", "/index.html"]);
});

test("the page is the network's, whatever it answers; the kept one without it or when it is mute", async () => {
  const store = new Store();
  await worker(V1, store, serve(V1)).send("install");
  const online = worker(V1, store, serve(V2));
  assert.match(await ((await online.ask("/?insee=1", NAV)) as Response).text(), /two/);
  const broken = worker(V1, store, () => answer("", 502));
  assert.equal(((await broken.ask("/", NAV)) as Response).status, 502);
  const cut = worker(V1, store, dead);
  assert.match(await ((await cut.ask("/?insee=1", NAV)) as Response).text(), /data-kept.*one/);
  // At a place's, a camera's or a text's own address too: the kept page opens the same screen.
  for (const path of [
    "/commune/villeurbanne-69266",
    "/commune/69266?forme=dome",
    "/departement/corse-du-sud-2A",
    "/camera/n998633844",
    "/projet",
    "/vos-donnees",
    "/sources",
  ])
    assert.match(await ((await cut.ask(path, NAV)) as Response).text(), /data-kept.*one/, path);
  assert.equal(await ((await cut.ask("/assets/main-1.js")) as Response).text(), "one");
  assert.equal(await ((await cut.ask("/carte-prepaint.js?v=2")) as Response).text(), "paint one");
  const waits: number[] = [];
  const mute = worker(V1, store, () => new Promise(() => {}), {
    wait: (ms) => {
      waits.push(ms);
      return 1;
    },
  });
  assert.match(await ((await mute.ask("/", NAV)) as Response).text(), /data-kept.*one/);
  assert.deepEqual(waits, [4000]);
  // Its own small files after it: not another wait each.
  assert.equal(await ((await mute.ask("/carte-prepaint.js")) as Response).text(), "paint one");
  assert.deepEqual(waits, [4000]);
});

test("a mute network is let go once the kept page answers: it would hold the next visit's request", async () => {
  const store = new Store();
  await worker(V1, store, serve(V1)).send("install");
  const signals: (AbortSignal | undefined)[] = [];
  const never: Net = (_, init) => {
    signals.push(init?.signal);
    return new Promise(() => {});
  };
  const mute = worker(V1, store, never, { wait: () => 1 });
  assert.match(await ((await mute.ask("/", NAV)) as Response).text(), /one/);
  assert.deepEqual(signals.map((s) => s?.aborted), [true]);
  // Nothing kept to answer with: still waited for.
  signals.length = 0;
  void worker(V1, new Store(), never, { wait: () => 1 }).ask("/", NAV);
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(signals.map((s) => s?.aborted), [false]);
});

test("a new shell: whole before it serves, the old one's files there while a page uses them", async () => {
  const store = new Store();
  const one = worker(V1, store, serve(V1));
  await one.send("install");
  await one.send("activate");
  // The new one cut: the old one serves, whole.
  const half: Net = (p) => (p === "/assets/main-2.js" ? answer("", 500) : serve(V2)(p));
  await assert.rejects(worker(V2, store, half, { version: "v2" }).send("install"));
  const cut = worker(V1, store, dead);
  assert.match(await ((await cut.ask("/", NAV)) as Response).text(), /one/);
  // Whole: it serves without network, the old page's code still answered.
  const asked: string[] = [];
  const two = worker(V2, store, serve(V2, asked), { version: "v2" });
  await two.send("install");
  assert.ok(!asked.includes("/assets/lib-0.js"), "the unchanged code is not asked again");
  assert.match(await ((await cut.ask("/", NAV)) as Response).text(), /two/);
  assert.equal(await ((await cut.ask("/assets/main-1.js")) as Response).text(), "one");
  assert.deepEqual(await store.keys(), ["habillage-v1", "habillage-v2"]);
  await two.send("activate");
  assert.deepEqual(await store.keys(), ["habillage-v2"]);
});

test("builds that follow each other under an open page leave three shells at most", async () => {
  const store = new Store();
  for (const v of ["v1", "v2", "v3", "v4", "v5"])
    await worker({ ...V1, "/index.html": `<html >${v}` }, store, serve({ ...V1, "/index.html": `<html >${v}` }), {
      version: v,
    }).send("install");
  assert.deepEqual(await store.keys(), ["habillage-v1", "habillage-v4", "habillage-v5"]);
});

test("nothing hurries the browser: an open page keeps its worker", async () => {
  const w = worker(V1, new Store(), serve(V1));
  await w.send("install");
  await w.send("activate");
  assert.equal(w.skipped(), false);
});

test("a new program takes over for a page of its build, alone; for no other", async () => {
  const store = new Store();
  await worker(V1, store, serve(V1)).send("install");
  const two = worker(V2, store, serve(V2), { version: "v2" });
  await two.send("install");
  two.registration.waiting = {};
  await two.send("message", { entry: "/assets/main-1.js" }); // a page of the build before
  await two.send("message", { entry: null });
  await two.send("message", undefined);
  two.clients.open = 2;
  await two.send("message", { entry: "/assets/main-2.js" });
  assert.equal(two.skipped(), false);
  two.clients.open = 1;
  await two.send("message", { entry: "/assets/main-2.js" });
  assert.equal(two.skipped(), true);
  assert.deepEqual(await store.keys(), ["habillage-v1", "habillage-v2"]);
  // Safari, opened again: active without an « activate », the old shell still there.
  two.registration.waiting = null;
  await two.send("message", { entry: "/assets/main-2.js" });
  assert.deepEqual(await store.keys(), ["habillage-v2"]);
});

test("taken away and wanted again under an open page, the program reads its shell again", async () => {
  const store = new Store();
  const w = worker(V1, store, serve(V1));
  await w.send("install");
  await store.delete("habillage-v1");
  const heard: unknown[] = [];
  const port = { postMessage: (x: unknown) => heard.push(x) };
  await w.send("message", { fill: true }, [port]);
  assert.equal(store.all.get("habillage-v1")?.has("/index.html"), true);
  await worker(V1, new Store(), dead).send("message", { fill: true }, [port]);
  assert.deepEqual(heard, [true, false]);
});

test("the stopping version empties the shell and the communes, nothing else, and leaves", async () => {
  const store = new Store();
  await worker(V1, store, serve(V1)).send("install");
  await store.open("horsligne-27056-france-1");
  await store.open("another");
  const off = worker({}, store, dead, { source: "off.js" });
  await off.send("install");
  assert.equal(off.skipped(), true);
  await off.send("activate");
  assert.deepEqual(await store.keys(), ["another"]);
  assert.equal(off.registration.unregistered, true);
  const code = readFileSync(new URL("../sw/off.js", import.meta.url), "utf8").replace(/^\/\/.*$/gm, "");
  assert.doesNotMatch(code, /indexedDB|localStorage|fetch/);
});

test("the build's worker lists the shell's files with their prints, /revue's left out", () => {
  const dist = mkdtempSync(join(tmpdir(), "shell-"));
  try {
    for (const d of ["assets", "logo", "tiles", "basemap/sprites", "basemap/fonts"])
      mkdirSync(join(dist, d), { recursive: true });
    const files: Record<string, string> = {
      "index.html": "<html lang=fr>",
      "revue.html": "<html>",
      "carte-prepaint.js": "p",
      "carte-chargement.js": "c",
      "revue-prepaint.js": "r",
      "manifest.webmanifest": "{}",
      "favicon.ico": "i",
      "icon-192.png": "i",
      "og.jpg": "o",
      "licences.txt": "l",
      "logo/a.svg": "a",
      "tiles/meta.json": "{}",
      "basemap/sprites/grayscale.json": "{}",
      "assets/main-1.js": "m",
      "assets/revue-1.js": "r",
    };
    for (const [f, s] of Object.entries(files)) writeFileSync(join(dist, f), s);
    const paths = shellFiles(dist, new Set(["/assets/revue-1.js"]));
    const version = writeWorker(dist, paths);
    const code = readFileSync(join(dist, "sw.js"), "utf8");
    assert.match(code, new RegExp(`^const VERSION = "${version}";$`, "m"));
    assert.deepEqual(listed(dist), [
      "/assets/main-1.js",
      "/basemap/sprites/grayscale.json",
      "/carte-chargement.js",
      "/carte-prepaint.js",
      "/favicon.ico",
      "/icon-192.png",
      "/index.html",
      "/logo/a.svg",
      "/manifest.webmanifest",
    ]);
    assert.ok(code.includes(sha("m")));
    writeFileSync(join(dist, "assets/main-1.js"), "changed");
    assert.notEqual(writeWorker(dist, paths), version);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
