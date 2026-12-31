// What a visitor's « ajouter » and « modifier » read on the device instead of asking the API: the
// operators around (go/modifier/owners.ts), the commune under the camera (go/ajouter/commune.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { communeOnce } from "../src/go/ajouter/commune.ts";
import names from "../src/go/modifier/operators.json" with { type: "json" };
import { around } from "../src/go/modifier/owners.ts";

const AT: [number, number] = [2.35, 48.85];
/** `m` metres north of AT. */
const north = (m: number): [number, number] => [AT[0], AT[1] + m / 111_195];

test("the operators around: listed names alone, near enough, in the list's order", () => {
  const [a, b] = names.business;
  const [town] = names.public;
  const seen = around(
    [
      { at: north(names.near_m - 5), name: b },
      { at: north(20), name: town },
      { at: north(names.near_m + 5), name: a },
      { at: north(1), name: "Jeanne Exemple" },
      { at: north(1), name: undefined },
    ],
    AT,
  );
  assert.deepEqual(new Set(seen.map((n) => n.name)), new Set([b, town]));
  assert.deepEqual(seen.find((n) => n.name === town)?.class, "public");
  assert.deepEqual(seen, [...seen].sort((x, y) => x.name.localeCompare(y.name, "fr")));
});

test("the operators around: the six nearest", () => {
  const cameras = names.business.slice(0, 8).map((name, i) => ({ at: north(10 * (i + 1)), name }));
  const seen = around(cameras, AT).map((n) => n.name);
  assert.deepEqual(new Set(seen), new Set(names.business.slice(0, 6)));
});

/** A map whose communes come once something draws them, `after` ms later. */
function map(after: number | null) {
  const layers = new Set<string>();
  const heard = new Map<string, Set<() => void>>();
  const say = (e: string) => {
    for (const f of [...(heard.get(e) ?? [])]) f();
  };
  const m = {
    code: null as string | null,
    layers,
    added: 0,
    getSource: () => ({}),
    getLayer: (id: string) => layers.has(id),
    isSourceLoaded: () => true,
    addLayer(l: { id: string }) {
      layers.add(l.id);
      m.added++;
      if (after !== null)
        setTimeout(() => {
          m.code = "92026";
          say("sourcedata");
        }, after);
      else setTimeout(() => say("idle"), 5);
    },
    removeLayer: (id: string) => void layers.delete(id),
    on: (e: string, f: () => void) => void (heard.get(e) ?? heard.set(e, new Set()).get(e))?.add(f),
    off: (e: string, f: () => void) => void heard.get(e)?.delete(f),
  };
  return m;
}

test("the commune: read as it is where the map has it, else its layer added for the time of reading", async () => {
  const m = map(10);
  // Two at once: one layer, gone once both have read.
  const both = [communeOnce(m as never, () => m.code), communeOnce(m as never, () => m.code)];
  assert.deepEqual(await Promise.all(both), ["92026", "92026"]);
  assert.deepEqual([m.added, m.layers.size], [1, 0]);
  assert.equal(await communeOnce(m as never, () => m.code), "92026");
  assert.equal(m.added, 1);
});

test("the commune: at sea, null once the map is at rest; no answer, null after the wait", async () => {
  const sea = map(null);
  assert.equal(await communeOnce(sea as never, () => null), null);
  assert.equal(sea.layers.size, 0);
  const mute = map(200);
  assert.equal(await communeOnce(mute as never, () => null, 20), null);
  assert.equal(mute.layers.size, 0);
});
