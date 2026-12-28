// With or without network (web/src/offline/net.ts): what makes it said, and what takes it back.
import assert from "node:assert/strict";
import { test } from "node:test";

let server: "answers" | "errors" | "gone" | "mute" = "answers";
let asked = 0;
let online = true;
let kept = false;
const heard: Record<string, () => void> = {};
const listen = (type: string, f: () => void) => {
  heard[type] = f;
};
const waits: number[] = [];
const soon = globalThis.setTimeout;
Object.assign(globalThis, {
  addEventListener: listen,
  document: {
    addEventListener: listen,
    visibilityState: "visible",
    documentElement: { hasAttribute: () => kept },
  },
  fetch: async (_: string, { signal }: { signal: AbortSignal }) => {
    asked++;
    if (server === "gone") throw new TypeError("fetch failed");
    if (server === "mute")
      return new Promise((_ok, fail) =>
        signal.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError"))),
      );
    return new Response(null, { status: server === "errors" ? 502 : 200 });
  },
  // Each wait noted and cut short; those before another try while down are left to the test.
  setTimeout: (f: () => void, ms = 0) => {
    waits.push(ms);
    return ms === 3000 || ms >= 5000 ? soon(() => {}, 0) : soon(f, 0);
  },
});
Object.defineProperty(globalThis, "navigator", {
  value: {
    get onLine() {
      return online;
    },
  },
});
const { offline, onNet, probe, retryNet, suspect, watchNet } = await import("../src/offline/net.ts");
const told: boolean[] = [];
onNet((off) => told.push(off));

test("a page that comes from the server, a browser with a network: nothing is asked", () => {
  watchNet();
  assert.equal(offline(), false);
  assert.equal(asked, 0);
});

test("one request failed: the server asked, it answers, even by an error: nothing is said", async () => {
  for (const s of ["answers", "errors"] as const) {
    server = s;
    suspect();
    await probe();
    assert.equal(offline(), false);
  }
  assert.deepEqual(told, []);
});

test("two silences: without network, said once; asked again less and less often", async () => {
  server = "gone";
  asked = 0;
  waits.length = 0;
  suspect();
  suspect();
  await probe();
  assert.equal(offline(), true);
  assert.equal(asked, 2, "asked twice before it is said, whoever suspects");
  for (let i = 0; i < 6; i++) await probe();
  assert.deepEqual(told, [true]);
  assert.deepEqual(
    waits.filter((ms) => ms === 3000 || ms >= 5000),
    [3000, 5000, 10_000, 20_000, 30_000, 30_000, 30_000],
  );
});

test("the server answers again: taken back at once", async () => {
  server = "answers";
  await retryNet();
  assert.equal(offline(), false);
  assert.deepEqual(told, [true, false]);
});

test("a network that says nothing is none, after four seconds", async () => {
  server = "mute";
  waits.length = 0;
  suspect();
  await probe();
  assert.equal(offline(), true);
  assert.equal(waits.filter((ms) => ms === 4000).length, 2);
  server = "answers";
  heard.online();
  await probe();
  assert.equal(offline(), false);
});

test("the browser says that there is no network: believed at once, and checked", async () => {
  server = "answers";
  told.length = 0;
  heard.offline();
  assert.equal(offline(), true);
  await probe();
  assert.deepEqual(told, [true, false], "it was wrong: the server is there");
});

test("a page that comes from the device is without network until the server answers", async () => {
  kept = true;
  server = "gone";
  watchNet();
  assert.equal(offline(), true);
  await probe();
  assert.equal(offline(), true);
  server = "answers";
  heard.visibilitychange();
  await probe();
  assert.equal(offline(), false);
});
