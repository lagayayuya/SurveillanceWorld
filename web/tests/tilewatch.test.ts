import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { FIRST_RETRY_MS, missing, RETRY_MS, tileWatch } from "../src/tilewatch.ts";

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
  (globalThis as { addEventListener?: unknown }).addEventListener ??= () => {};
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
