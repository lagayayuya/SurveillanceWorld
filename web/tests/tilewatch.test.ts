import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { FIRST_RETRY_MS, missing, need, RETRY_MS, tileWatch } from "../src/tilewatch.ts";

const page = globalThis as { addEventListener?: unknown; document?: unknown };
page.addEventListener ??= () => {};
page.document ??= { addEventListener: () => {} };
const A = "pmtiles://https://x/tiles/streets.pmtiles";

test("what misses: an archive whole when its description never came, else its tiles", () => {
  const m = missing([`${A}/11/2/3`, `${A}/11/4/5`, "pmtiles://https://x/tiles/admin.pmtiles", "no"]);
  assert.deepEqual(m.get(A), [
    { z: 11, x: 2, y: 3 },
    { z: 11, x: 4, y: 5 },
  ]);
  assert.equal(m.get("pmtiles://https://x/tiles/admin.pmtiles"), "all");
  assert.equal(m.size, 2);
  assert.equal(missing([A, `${A}/1/0/0`]).get(A), "all");
});

test("tiles that fail: asked again by themselves, said only if they fail again, and unsaid", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  let down = true;
  let asked = 0;
  const watch = tileWatch((async () => {
    asked++;
    if (down) throw new TypeError("Failed to fetch");
    return { data: new Uint8Array() };
  }) as never);
  const ask = (url: string) =>
    (watch.loader({ url } as never, new AbortController()) as Promise<unknown>).catch(() => null);
  const told: boolean[] = [];
  const map = {
    on: () => {},
    getStyle: () => ({ sources: { streets: { url: A }, other: {} } }),
    refreshTiles: (_: string, ids: { z: number; x: number; y: number }[]) => {
      for (const { z, x, y } of ids) void ask(`${A}/${z}/${x}/${y}`);
    },
  };
  watch.install(map as never, (on) => told.push(on));
  await ask(`${A}/11/2/3`);
  assert.deepEqual([asked, told.includes(true)], [1, false]);
  mock.timers.tick(FIRST_RETRY_MS);
  await flush();
  assert.equal(asked, 2);
  assert.equal(told.at(-1), true);
  down = false;
  mock.timers.tick(RETRY_MS);
  await flush();
  assert.equal(asked, 3);
  assert.equal(told.at(-1), false);
  // A tile let go because the map moved on is not one that misses.
  down = true;
  const gone = new AbortController();
  gone.abort();
  await (watch.loader({ url: `${A}/12/1/1` } as never, gone) as Promise<unknown>).catch(() => null);
  mock.timers.tick(RETRY_MS);
  await flush();
  assert.equal(told.at(-1), false);
  mock.timers.reset();
});

test("a tile that failed is one frame more: the map says it is ready in a frame alone", () => {
  const heard: Record<string, (e: unknown) => void> = {};
  let frames = 0;
  const on = (type: string, f: (e: unknown) => void) => {
    heard[type] = f;
  };
  const watch = tileWatch((async () => ({ data: new Uint8Array() })) as never);
  watch.install({ on, getStyle: () => ({ sources: {} }), triggerRepaint: () => frames++ } as never, () => {});
  assert.equal(frames, 0);
  const said = mock.method(console, "error", () => {});
  const error = new TypeError("offline");
  heard.error({ error });
  assert.deepEqual([frames, said.mock.calls.map((c) => c.arguments)], [1, [[error]]]);
  said.mock.restore();
});

test("an archive told again (the network back): its tiles in error are asked for before", async () => {
  // After, MapLibre has them « loading », waits for what nobody asked, and never says it is ready.
  const calls: unknown[] = [];
  const watch = tileWatch((async () => {
    throw new TypeError("hors ligne");
  }) as never);
  const map = {
    on: () => {},
    getStyle: () => ({ sources: { streets: { url: A } } }),
    getSource: () => ({ setUrl: (url: string) => calls.push(url) }),
    refreshTiles: (id: string, ids: unknown) => calls.push([id, ids]),
  };
  watch.install(map as never, () => {});
  const lost = watch.loader({ url: `${A}/11/2/3` } as never, new AbortController());
  await (lost as Promise<unknown>).catch(() => null);
  watch.describe([A]);
  watch.retry();
  assert.deepEqual(calls, [["streets", [{ z: 11, x: 2, y: 3 }]], A]);
});

test("a file the map needs: asked again by the same clock, said and unsaid as the tiles are", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const watch = tileWatch((async () => ({ data: new Uint8Array() })) as never);
  const told: boolean[] = [];
  const on: Record<string, () => void> = {};
  const map = {
    on: (e: string, f: () => void) => {
      on[e] = f;
    },
    getStyle: () => ({ sources: {} }),
  };
  watch.install(map as never, (lost) => told.push(lost));
  let [asked, here, wanted, shown] = [0, false, true, true];
  const file = {
    ask: async () => {
      asked++;
      // Read, but not what was expected.
      if (!here && asked % 2) throw new Error("cut");
      return here;
    },
    wanted: () => wanted,
    shown: () => shown,
  };
  await need("a", file);
  assert.equal(told.includes(true), false, "a hiccup is not said");
  await need("a", file);
  assert.equal(asked, 1, "the clock asks, not each movement of the map");
  mock.timers.tick(FIRST_RETRY_MS);
  await flush();
  assert.deepEqual([asked, told.at(-1)], [2, true]);
  mock.timers.tick(RETRY_MS);
  await flush();
  assert.deepEqual([asked, told.at(-1)], [3, true]);
  // The map somewhere it does not serve: neither said nor asked for, then again.
  wanted = false;
  on.moveend();
  assert.equal(told.at(-1), false);
  mock.timers.tick(RETRY_MS);
  await flush();
  assert.equal(asked, 3);
  wanted = true;
  shown = false;
  on.moveend();
  mock.timers.tick(FIRST_RETRY_MS);
  await flush();
  assert.deepEqual([asked, told.at(-1)], [4, false], "asked for beforehand: nothing said");
  shown = true;
  on.moveend();
  assert.equal(told.at(-1), true);
  // « réessayer », and it is there.
  here = true;
  watch.retry();
  await flush();
  assert.deepEqual([asked, told.at(-1)], [5, false]);
  mock.timers.tick(RETRY_MS);
  await flush();
  assert.equal(asked, 5);
  mock.timers.reset();
});

/** A site opened anew, on a clock of its own, one file of it down. */
async function outage(name: string) {
  const { need, needsChanged, tileWatch } = (await import(
    `../src/tilewatch.ts?${name}`
  )) as typeof import("../src/tilewatch.ts");
  const heard: Record<string, () => void> = {};
  Object.assign(globalThis, {
    addEventListener: (e: string, f: () => void) => {
      heard[e] = f;
    },
    document: {
      visibilityState: "visible",
      addEventListener: (e: string, f: () => void) => {
        heard[e] = f;
      },
    },
  });
  mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  const site = { asked: 0, here: false, wanted: true, said: false };
  const watch = tileWatch((async () => ({ data: new Uint8Array() })) as never);
  const map = { on: () => {}, getStyle: () => ({ sources: {} }) };
  watch.install(map as never, (lost) => {
    site.said = lost;
  });
  const file = {
    ask: async () => {
      site.asked++;
      return site.here;
    },
    wanted: () => site.wanted,
  };
  /** `s` seconds go by; how many times it was asked for meanwhile. */
  const pass = async (s: number) => {
    const before = site.asked;
    for (let i = 0; i < s * 10; i++) {
      mock.timers.tick(100);
      await flush();
    }
    return site.asked - before;
  };
  await need(name, file);
  return { site, watch, heard, need, needsChanged, pass, flush };
}

test("a long outage: asked again less and less often, to once a minute, anew at each sign of life", async () => {
  const { site, watch, heard, need, pass, flush } = await outage("long");
  assert.equal(await pass(9.5), 2, "1.2 s, then 8 s");
  const ten = 3 + (await pass(590));
  assert.ok(ten <= 15, `${ten} in ten minutes`);
  assert.equal(await pass(60), 1, "once a minute");
  const signs = {
    "the network back": () => heard.online(),
    "the tab again": () => heard.visibilitychange(),
    "« réessayer »": () => watch.retry(),
  };
  for (const [what, sign] of Object.entries(signs)) {
    await pass(200);
    const before = site.asked;
    sign();
    await flush();
    assert.equal(site.asked, before + 1, `${what}: at once`);
    assert.equal(await pass(9), 1, `${what}: then from the start`);
  }
  // The tab left: nothing asked for that.
  const before = site.asked;
  (globalThis as unknown as { document: { visibilityState: string } }).document.visibilityState = "hidden";
  heard.visibilitychange();
  await flush();
  assert.equal(site.asked, before);
  // Another file, wanted for the first time meanwhile, does not wait for that minute.
  await pass(200);
  let other = 0;
  await need("other", { ask: async () => ++other > 1, wanted: () => true });
  await pass(1.5);
  assert.equal(other, 2);
  site.here = true;
  watch.retry();
  await flush();
  assert.equal(site.said, false);
  mock.timers.reset();
});

test("no longer needed (its filter taken off): the notice goes, the map untouched, by itself or « réessayer »", async () => {
  const { site, watch, needsChanged, pass, flush } = await outage("filter");
  await pass(1.5);
  assert.ok(site.said);
  site.wanted = false;
  needsChanged();
  assert.ok(!site.said);
  assert.equal(await pass(100), 0);
  site.wanted = true;
  needsChanged();
  assert.equal(await pass(1.5), 1, "needed again: asked soon");
  assert.ok(site.said);
  site.wanted = false;
  watch.retry();
  await flush();
  assert.ok(!site.said, "« réessayer »");
  site.here = site.wanted = true;
  watch.retry();
  await flush();
  mock.timers.reset();
});
