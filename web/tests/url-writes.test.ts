// The address written by the map's moves (url.ts): grouped, and never what stops the code after it.
// Safari refuses more than 100 writes in 10 s by an exception.
import assert from "node:assert/strict";
import { mock, test } from "node:test";

let page = new URL("http://localhost/?cam=n1#17.00/45.00000/4.00000");
let state: unknown = { go: { depth: 1 } };
let refuses = false;
let writes = 0;
const write = (s: unknown, _: string, url?: string) => {
  writes++;
  if (refuses) throw new DOMException("more than 100 times per 10 seconds", "SecurityError");
  state = s;
  page = new URL(url ?? "", page);
};
(globalThis as { window?: unknown }).window = {
  get location() {
    return page;
  },
  history: {
    get state() {
      return state;
    },
    replaceState: write,
    pushState: write,
  },
  addEventListener: () => {},
};
mock.timers.enable({ apis: ["setTimeout"] });
let now = 1e6;
mock.method(performance, "now", () => now);
const pass = (ms: number) => {
  now += ms;
  mock.timers.tick(ms);
};
const { mapAddress, readHash, readParam, setAside, takeBack, writeAddress, writeHash, writeParams } =
  await import("../src/url.ts");

test("a map moved at every frame for ten seconds writes its address some tens of times, the last place always", () => {
  writes = 0;
  for (let i = 0; i < 600; i++) {
    writeHash(17, 45 + i / 1e5, 4);
    pass(1000 / 60);
  }
  assert.ok(writes <= 30, `${writes} writes`);
  // read at once where the map is, the page a moment later
  assert.equal(readHash()?.center[1], 45.00599);
  pass(1000);
  assert.equal(page.hash, "#17.00/45.00599/4.00000");
});

test("one move alone is on the page at once", () => {
  pass(1000);
  writeHash(17, 46, 4);
  assert.equal(page.hash, "#17.00/46.00000/4.00000");
});

test("the filters and the screens written meanwhile keep the map's last place", () => {
  writeHash(17, 47, 4);
  writeParams({ est: "2" });
  assert.equal(page.href, "http://localhost/camera/n1?est=2#17.00/47.00000/4.00000");
  writeHash(17, 48, 4);
  writeAddress(mapAddress().replace("cam=n1&", ""), { go: { depth: 0 } }, false);
  assert.equal(page.search + page.hash, "?est=2#17.00/48.00000/4.00000");
  pass(5000);
  assert.equal(page.search + page.hash, "?est=2#17.00/48.00000/4.00000");
});

test("a refused write stops nothing: read here at once, on the page once it is allowed again", () => {
  refuses = true;
  writeHash(17, 49, 4);
  writeAddress("/?cam=n2#17.00/49.00000/4.00000", { go: { depth: 1 } }, true);
  writeParams({ est: "3" });
  assert.equal(readParam("cam"), "n2");
  assert.equal(readParam("est"), "3");
  pass(3000);
  assert.equal(page.search, "?est=2");
  refuses = false;
  pass(3000);
  assert.equal(page.href, "http://localhost/camera/n2?est=3#17.00/49.00000/4.00000");
});

test("a step back drops what the step left had still to write", () => {
  pass(1000);
  writeHash(17, 50, 4);
  writeHash(17, 51, 4);
  page = new URL("http://localhost/#17.00/40.00000/4.00000"); // the browser's Back
  assert.equal(readHash()?.center[1], 40);
  pass(1000);
  assert.equal(page.hash, "#17.00/40.00000/4.00000");
});

test("the register opened over a map that has just moved: its address is never the map's", () => {
  pass(1000);
  writeHash(17, 52, 4);
  writeHash(17, 53, 4);
  setAside(mapAddress());
  page = new URL("http://localhost/registre/communes");
  pass(1000);
  assert.equal(page.pathname, "/registre/communes");
  assert.equal(takeBack(), "/#17.00/53.00000/4.00000");
});
