// A link that changes only the end of the address, followed in the page itself (url.ts onArrival):
// the map goes there, back from there with the reader, and nowhere on any other step.
import assert from "node:assert/strict";
import { test } from "node:test";

type Step = { url: URL; state: unknown };
/** A browser's history: a changed fragment adds a step without a state, then `hashchange`. */
const steps: Step[] = [{ url: new URL("http://localhost/?filtres#5.60/46.6/2.5"), state: null }];
let at = 0;
let heard: () => void = () => {};
const visit = (i: number) => {
  const from = steps[at].url.hash;
  at = i;
  if (steps[at].url.hash !== from) heard();
};
const write = (state: unknown, url?: string) => ({ url: new URL(url ?? "", steps[at].url), state });
(globalThis as { window?: unknown }).window = {
  get location() {
    return steps[at].url;
  },
  history: {
    get state() {
      return steps[at].state;
    },
    replaceState: (state: unknown, _: string, url?: string) => {
      steps[at] = write(state, url ?? steps[at].url.href);
    },
    pushState: (state: unknown, _: string, url: string) => {
      steps.splice(at + 1, steps.length, write(state, url));
      at++;
    },
  },
  addEventListener: (_: string, l: () => void) => {
    heard = l;
  },
};
const { onArrival, readHash, writeAddress, writeHash } = await import("../src/url.ts");
const follow = (hash: string) => {
  steps.splice(at + 1, steps.length, write(null, hash));
  visit(at + 1);
};

test("a link to another place of the same screen moves the map, and Back over it; no other step does", () => {
  const seen: number[] = [];
  onArrival(() => seen.push(readHash()?.zoom ?? 0));
  // a screen opened, the map moved, the screen closed by Back: the map stays
  writeAddress("/?insee=69266#5.60/46.6/2.5", { go: { depth: 1 } }, true);
  writeHash(12, 45.77, 4.88);
  visit(at - 1);
  assert.deepEqual(seen, []);
  assert.deepEqual((steps[at].state as { arrival: number }).arrival, 0);
  follow("#16.00/45.7605/4.8355");
  assert.deepEqual(seen, [16]);
  // the map settles, a screen opens and closes there: still
  writeHash(16, 45.7605, 4.8355);
  writeAddress("/?q#16.00/45.76050/4.83550", { go: { depth: 1 } }, true);
  writeHash(17, 45.76, 4.83);
  visit(at - 1);
  assert.deepEqual(seen, [16]);
  visit(0);
  assert.deepEqual(seen, [16, 5.6]);
  visit(1);
  assert.deepEqual(seen, [16, 5.6, 16]);
});
