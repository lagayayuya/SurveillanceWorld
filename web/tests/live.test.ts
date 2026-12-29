// The living layer's client (src/go/live.ts): the tiles' feature ids, the cells, the state's
// merge by camera id, the masking filters' composition, the live features in the tiles' shape,
// and the fetching (debounce, freshness, supersession, silent failure).
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  area,
  type Box,
  CELL_TTL_MS,
  type Call,
  cameraProps,
  cellBox,
  cellsOf,
  drawn,
  extents,
  fromCamera,
  isUnread,
  type LiveFeature,
  LiveClient,
  type LiveProps,
  MAX_DEG2,
  maskedIds,
  merge,
  numericId,
  readAnswer,
  requestBoxes,
  stateOf,
  unionBox,
  withMask,
} from "../src/go/live.ts";

const live = (c: string, at: [number, number], p: Partial<LiveProps> = {}): LiveFeature => ({
  at,
  p: { c, k: "fixed", added: false, moved: false, reshaped: false, removed: false, name: null, ...p },
});
/** A square band of `m` metres east and north of `at`. */
const band = (at: [number, number], lv: number, b: number, m: number): GeoJSON.Feature => {
  const dLat = m / 111_320;
  const dLon = dLat / Math.cos((at[1] * Math.PI) / 180);
  const [x, y] = at;
  return {
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [[[x, y], [x + dLon, y], [x + dLon, y + dLat], [x, y + dLat], [x, y]]],
    },
    properties: { lv, b, r: m },
  };
};

test("a camera's tiles' feature id, as tiles.numeric_id writes it", () => {
  assert.equal(numericId("n998633844"), 998633844 * 3);
  assert.equal(numericId("w12"), 37);
  assert.equal(numericId("r5"), 17);
  // An added camera: 2^52 + its 48 bits, exact under 2^53.
  assert.equal(numericId("c000000000001"), 2 ** 52 + 1);
  assert.equal(numericId("cffffffffffff"), 2 ** 52 + 2 ** 48 - 1);
  assert.ok(Number.isSafeInteger(numericId("cffffffffffff") as number));
  assert.equal(numericId("x12"), null);
  assert.equal(numericId("cABC"), null);
});

test("a state in one word: removed, then added, moved, reshaped", () => {
  const p = live("n1", [0, 0]).p;
  assert.equal(stateOf(p), null);
  assert.equal(stateOf({ ...p, reshaped: true, moved: true }), "moved");
  assert.equal(stateOf({ ...p, added: true, moved: true }), "added");
  assert.equal(stateOf({ ...p, removed: true, moved: true }), "removed");
});

test("cells: a box's z14 tiles, each cell's box holding its own corner", () => {
  const box: Box = [2.23, 48.89, 2.25, 48.9];
  const cells = cellsOf(box);
  assert.ok(cells.length >= 1 && cells.length <= 4);
  for (const k of cells) {
    const [w, s, e, n] = cellBox(k);
    assert.ok(w < e && s < n);
    assert.deepEqual(cellsOf([w + 1e-9, s + 1e-9, w + 1e-9, s + 1e-9]), [k]);
  }
  // A street-level view in one request; a box over the API's bound, one per cell.
  assert.equal(requestBoxes(cells).length, 1);
  const wide = cellsOf([1.5, 48.5, 2.5, 49.2]);
  // Over the bound: its halves, as few as it takes, and together the whole of it.
  const boxes = requestBoxes(wide);
  assert.ok(boxes.length <= 8 && boxes.length < wide.length);
  assert.ok(boxes.every((b) => area(b) <= MAX_DEG2));
  const all = unionBox(wide);
  assert.ok(Math.abs(boxes.reduce((n, b) => n + area(b), 0) - area(all)) < 1e-9);
  assert.deepEqual(requestBoxes([]), []);
});

test("an answer replaces the cameras it lists and drops those of its box it no longer lists", () => {
  const box: Box = [2, 48, 3, 49];
  const before = new Map([
    ["n1", live("n1", [2.5, 48.5], { reshaped: true })], // in the box: undone
    ["n2", live("n2", [5, 45], { moved: true, from: [2.4, 48.4] })], // its tiles' place in the box
    ["n3", live("n3", [5, 45], { moved: true, from: [6, 46] })], // elsewhere: kept
    ["n4", live("n4", [2.6, 48.6], { removed: true })],
  ]);
  const after = merge(before, box, [live("n4", [2.6, 48.6], { removed: true }), live("c000000000002", [9, 9], { added: true })]);
  assert.deepEqual([...after.keys()].sort(), ["c000000000002", "n3", "n4"]);
});

test("an answer read defensively: points with an id only", () => {
  const fc = {
    type: "FeatureCollection",
    features: [
      { type: "Feature", geometry: { type: "Point", coordinates: [2, 48] }, properties: { c: "n1", k: "dome" } },
      { type: "Feature", geometry: { type: "LineString", coordinates: [] }, properties: { c: "n2" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [Number.NaN, 1] }, properties: { c: "n3" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [1, 1] }, properties: null },
    ],
  };
  assert.deepEqual(readAnswer(fc).map((f) => f.p.c), ["n1"]);
  assert.deepEqual(readAnswer(null), []);
  assert.deepEqual(readAnswer({ error: "bbox" }), []);
});

test("the mask: every camera the state holds, composed with the layer's own filter", () => {
  const state = new Map([
    ["n10", live("n10", [0, 0], { moved: true })],
    ["c000000000001", live("c000000000001", [0, 0], { added: true })],
    ["n2", live("n2", [0, 0], { removed: true })],
  ]);
  const ids = maskedIds(state);
  assert.deepEqual(ids, [6, 30, 2 ** 52 + 1]);
  const own = ["==", ["get", "b"], 0];
  assert.deepEqual(withMask(own, ["get", "i"], ids), [
    "all",
    ["!", ["in", ["get", "i"], ["literal", ids]]],
    own,
  ]);
  // No mask: the filter untouched (the same object); no filter: the mask alone.
  assert.equal(withMask(own, ["id"], []), own);
  assert.deepEqual(withMask(null, ["id"], [6]), ["!", ["in", ["id"], ["literal", [6]]]]);
});

test("a live camera in the tiles' shape: its tiles' properties, the live kind and extent", () => {
  const at: [number, number] = [2.24, 48.9];
  const f = live("n10", at, {
    k: "dome",
    reshaped: true,
    name: "Un nom",
    bands: { type: "FeatureCollection", features: [band(at, 1, 0, 20), band(at, 1, 1, 40), band(at, 3, 0, 5)] },
  });
  const tile = { id: "n10", n: 412, k: "fixed", o: "pub", fl: 5, op: 3, d: 90, ds: "90", x0: "0,0,9,9", h: 4, nested: { a: 1 } };
  const p = cameraProps(f, tile);
  assert.equal(p.id, "n10");
  assert.equal(p.k, "dome");
  assert.equal(p.o, "pub");
  assert.equal(p.fl, 5);
  assert.equal(p.op, 3);
  assert.equal(p.h, 4);
  assert.equal(p.n, -1); // no filmed street in focus: the build's
  assert.equal(p.d, undefined); // reshaped: a new direction may be published
  assert.equal(cameraProps({ ...f, p: { ...f.p, reshaped: false, moved: true } }, tile).d, 90);
  assert.equal(p.nested, undefined);
  assert.equal(p.name, "Un nom");
  assert.equal(p.live, "reshaped");
  assert.equal(p.x0, "0,0,20,20");
  assert.equal(p.x1, "0,0,40,40");
  // An add has no tiles' feature: who films unknown, no flag.
  const added = cameraProps(live("c000000000003", at, { added: true }), null);
  assert.deepEqual(
    { o: added.o, fl: added.fl, k: added.k, n: added.n, live: added.live },
    { o: "unk", fl: 0, k: "fixed", n: -1, live: "added" },
  );
  // Who films as the published answers say (the API's `o`), over the tiles' or the default.
  assert.equal(cameraProps(live("c000000000003", at, { added: true, o: "pub" }), null).o, "pub");
  assert.equal(cameraProps(live("n1", at, { moved: true, o: "pro" }), { o: "unk", k: "dome" }).o, "pro");
  assert.deepEqual(extents(live("n1", at)), []);
});

test("a field too small to say what it films: the tiles' word, the living layer's own over it", () => {
  const wall = { id: "n10", o: "pub", pv: 1 };
  assert.deepEqual([isUnread(wall, null, 1), isUnread(wall, null, 2)], [true, true]);
  // Indoors a camera has no field to check, and nothing says so of one that has a field.
  assert.equal(isUnread({ ...wall, o: "pri" }, null, 1), false);
  assert.equal(isUnread({ id: "n10", o: "pub" }, null, 1), false);
  // Moved out of its wall: the tiles' word is of where it was.
  const at: [number, number] = [2.24, 48.9];
  const moved = live("n10", at, { moved: true });
  assert.equal(isUnread(wall, moved.p, 1), false);
  assert.equal(cameraProps(moved, wall).pv, undefined);
  // By estimate; an API of before says nothing of it.
  const turned = live("n10", at, { reshaped: true, unread: [1] });
  assert.deepEqual([isUnread({}, turned.p, 1), isUnread({}, turned.p, 2)], [true, false]);
});

test("what the layers draw: cameras by their tiles' id, their bands with `i`, never a removed one", () => {
  const at: [number, number] = [2.24, 48.9];
  const bands = { type: "FeatureCollection" as const, features: [band(at, 2, 1, 10)] };
  const state = new Map([
    ["n10", live("n10", at, { moved: true, bands })],
    ["n11", live("n11", at, { removed: true, bands })],
  ]);
  const out = drawn(state, new Map([["n10", { o: "pri", fl: 2 }]]));
  assert.equal(out.cameras.features.length, 1);
  assert.equal(out.cameras.features[0].id, 30);
  assert.deepEqual(out.cameras.features[0].geometry, { type: "Point", coordinates: at });
  assert.equal(out.bands.features.length, 1);
  assert.deepEqual(out.bands.features[0].properties, { lv: 2, b: 1, r: 10, i: 30, o: "pri", k: "fixed", fl: 2 });
});

test("a camera out of the fetched views, from GET /api/camera", () => {
  const got = fromCamera({
    camera: "n10",
    kind: "fixed",
    lines: {
      position: { value: [2.2, 48.9], status: "surveyed" },
      owner: { value: "public", status: "surveyed" },
      height: { value: 4, status: "assumed" },
      direction: { value: [90.4, 180], status: "surveyed" },
    },
  });
  assert.deepEqual(got, {
    at: [2.2, 48.9],
    props: { id: "n10", k: "fixed", n: -1, fl: 0, o: "pub", h: 4, d: 90, ds: "90;180" },
  });
  assert.equal(fromCamera({ error: "removed" }), null);
  const owned = fromCamera({ camera: "c000000000001", lines: { position: { value: [1, 2] }, owner: { value: { class: "private_outdoor" } } } });
  assert.equal(owned?.props.o, "pro");
  assert.equal(owned?.props.d, -1);
});

// --- the client ------------------------------------------------------------------------------

const POINT = (c: string, at: [number, number], extra: object = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: at },
  properties: { c, k: "fixed", added: false, moved: false, reshaped: true, removed: false, name: null, ...extra },
});

function api(answers: ((path: string) => unknown)[]) {
  const asked: string[] = [];
  let i = 0;
  const call: Call = async <T>(_m: string, path: string, _b?: unknown, signal?: AbortSignal) => {
    asked.push(path);
    const answer = answers[Math.min(i++, answers.length - 1)];
    await new Promise((r) => setTimeout(r, 5));
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    const out = answer(path);
    if (out instanceof Error) throw out;
    return out as T;
  };
  return { call, asked };
}

const VIEW = { zoom: 17, box: [2.238, 48.896, 2.242, 48.898] as Box };

/** Wait for `ready`, whatever the machine is doing meanwhile (a fixed 30 ms failed on a busy one). */
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !ready(); i++) await new Promise((r) => setTimeout(r, 5));
}

test("the client asks once per settled view, keeps its cells fresh, asks again on refresh", async () => {
  let t = 0;
  const { call, asked } = api([() => ({ features: [POINT("n10", [2.24, 48.897])] })]);
  const c = new LiveClient({ call, view: () => VIEW, minZoom: 13, now: () => t, debounce: 1 });
  let told = 0;
  const off = c.on(() => told++);
  c.moved();
  c.moved(); // a fling: several moveends, one request
  assert.ok(c.busy());
  await until(() => told > 0);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^\/api\/live\?bbox=[-0-9.]+,[-0-9.]+,[-0-9.]+,[-0-9.]+$/);
  assert.equal(c.state.get("n10")?.p.reshaped, true);
  assert.equal(told, 1);
  assert.ok(c.seen);
  // A pan back within the freshness: nothing asked.
  t += CELL_TTL_MS - 1;
  c.moved();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(asked.length, 1);
  // Past it: asked again; the same answer draws nothing new.
  t += 2;
  c.moved();
  await until(() => asked.length > 1 && !c.busy());
  assert.equal(asked.length, 2);
  assert.equal(told, 1);
  // refresh: asked now, resolved once drawn.
  await c.refresh();
  assert.equal(asked.length, 3);
  assert.ok(!c.busy());
  off();
});

test("below the served zoom nothing is asked; a failure is silent and asked again next move", async () => {
  let zoom = 12;
  const { call, asked } = api([() => new TypeError("offline"), () => ({ features: [] })]);
  const c = new LiveClient({ call, view: () => ({ ...VIEW, zoom }), minZoom: 13, debounce: 1 });
  await c.refresh();
  assert.equal(asked.length, 0);
  zoom = 16;
  await c.refresh();
  assert.equal(asked.length, 1);
  assert.equal(c.state.size, 0);
  c.moved(); // the failed cells were not marked fresh
  await until(() => asked.length > 1);
  assert.equal(asked.length, 2);
});

test("a newer request supersedes the one under way; an undo takes the camera off", async () => {
  const { call, asked } = api([
    () => ({ features: [POINT("n10", [2.24, 48.897])] }),
    () => ({ features: [POINT("n10", [2.24, 48.897]), POINT("n11", [2.239, 48.897])] }),
    () => ({ features: [] }),
  ]);
  const c = new LiveClient({ call, view: () => VIEW, minZoom: 13 });
  const first = c.refresh();
  const second = c.refresh(); // aborts the first
  await Promise.all([first, second]);
  assert.equal(asked.length, 2);
  assert.deepEqual([...c.state.keys()].sort(), ["n10", "n11"]);
  await c.refresh(); // both undone
  assert.equal(c.state.size, 0);
  c.stop();
});

test("from afar the places alone are asked for, and no field already known is lost to them", async () => {
  const at: [number, number] = [2.24, 48.897];
  const bands = { type: "FeatureCollection", features: [band(at, 1, 1, 30)] };
  const point = (over: object) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: at },
    properties: { ...live("c000000000001", at, { added: true }).p, ...over },
  });
  let zoom = 16;
  const { call, asked } = api([
    () => ({ features: [point({ bands })] }),
    () => ({ features: [point({})] }),
    () => ({ features: [point({ k: "dome" })] }),
    () => ({ features: [point({ k: "dome", bands })] }),
  ]);
  const c = new LiveClient({
    call,
    view: () => ({ ...VIEW, zoom }),
    minZoom: 13,
    pointsFrom: 11.5,
    debounce: 1,
  });
  const has = () => !!c.state.get("c000000000001")?.p.bands;
  await c.refresh();
  assert.ok(!asked[0].includes("points"));
  zoom = 12;
  await c.refresh();
  assert.match(asked[1], /&points=1$/);
  assert.ok(has(), "the same camera keeps its field");
  await c.refresh();
  assert.ok(!has(), "of another kind, its field is no longer that one");
  // Closer, the places known are not the fields known: asked again.
  zoom = 14;
  c.moved();
  await until(() => asked.length > 3 && !c.busy());
  assert.ok(has());
  zoom = 11;
  await c.refresh();
  assert.equal(asked.length, 4);
});
