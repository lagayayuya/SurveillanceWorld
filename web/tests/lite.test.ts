// « mode léger » (src/lite.ts): when it is on, what is kept of the choice, and the basemap's
// description it is told of. The map itself: bench/smoke-leger.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";

type Net = EventTarget & { saveData?: boolean; effectiveType?: string };
const kept = new Map<string, string>();
const connection = new EventTarget() as Net;
const define = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define("localStorage", {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
});
define("navigator", { connection });
define("window", new EventTarget());

const { chooseLite, initLite, lite, liteChoice, onLite, shallow, spares } = await import(
  "../src/lite.ts"
);

test("auto: only where the browser says to save data, or that the network is slow", () => {
  assert.equal(spares({}), false); // Safari, Firefox: nothing said
  assert.equal(spares({ effectiveType: "4g" }), false);
  assert.equal(spares({ effectiveType: "4g", saveData: true }), true);
  for (const effectiveType of ["slow-2g", "2g", "3g"]) assert.equal(spares({ effectiveType }), true);
});

test("the choice is kept on the device and told once a change", () => {
  initLite();
  const told: boolean[] = [];
  const off = onLite((on: boolean) => told.push(on));
  assert.equal(liteChoice(), "auto");
  chooseLite("oui");
  assert.equal(kept.get("lacarte.leger"), "oui");
  chooseLite("oui");
  chooseLite("non");
  connection.effectiveType = "3g";
  connection.dispatchEvent(new Event("change"));
  assert.equal(lite(), false); // refused: the network changes nothing
  chooseLite("auto");
  assert.deepEqual(told, [true, false, true]);
  // The network better again: the map does not go to and fro.
  connection.effectiveType = "4g";
  connection.dispatchEvent(new Event("change"));
  assert.equal(lite(), true);
  // « auto » chosen again looks again.
  chooseLite("auto");
  assert.equal(lite(), false);
  off();
});

test("another tab's choice is followed, and no storage is no error", () => {
  kept.set("lacarte.leger", "oui");
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "lacarte.leger" }));
  assert.equal(lite(), true);
  define("localStorage", {
    getItem: () => null,
    setItem: () => {
      throw new Error("blocked");
    },
  });
  chooseLite("non");
  assert.deepEqual([liteChoice(), lite()], ["non", false]);
});

test("the light map is told of a basemap that stops at z14, and of nothing else", async () => {
  const load = shallow(async () => ({ data: { tiles: ["t"], maxzoom: 15 } }));
  const ask = async (url: string, type = "json") => {
    const r = await load({ url, type } as never, new AbortController());
    return (r.data as { maxzoom: number }).maxzoom;
  };
  const basemap = "pmtiles://x/basemap/basemap.pmtiles";
  assert.equal(await ask(basemap), 15);
  chooseLite("oui");
  assert.equal(await ask(basemap), 14);
  assert.equal(await ask("pmtiles://x/tiles/streets.pmtiles"), 15);
  assert.equal(await ask(`${basemap}/15/1/1`, "arrayBuffer"), 15);
  chooseLite("non");
  assert.equal(await ask(basemap), 15);
});
