// The account page's lists and figures without DOM (src/go/compte/lists.ts, model.ts): the
// inventory's rarity bars, « à faire tout près » chosen among the loaded tiles' cameras, the
// distances' words, the months' and days' words, the tier's bar, the pseudonym's big title.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALMOST_EMPTY,
  capital,
  distance,
  NEAR_M,
  NEAR_MAX,
  rarityBars,
  type TileCamera,
  todoNear,
} from "../src/go/compte/lists.ts";
import { bigName, day, type InvCamera, month, n, type Tier, tierBar } from "../src/go/compte/model.ts";
import {
  type Bounds,
  boundsAround,
  cameraPins,
  framePath,
  outlinePath,
  type Piece,
  places,
  projector,
  todoPins,
  wholeOutline,
} from "../src/go/compte/plan.ts";

test("a rarity step lights one bar per step reached, none when unknown", () => {
  assert.deepEqual(rarityBars("common"), ["on", "", "", "", ""]);
  assert.deepEqual(rarityBars("rare"), ["on", "on", "on", "", ""]);
  assert.deepEqual(rarityBars("unique"), ["on", "on", "on", "on", "on"]);
  assert.deepEqual(rarityBars(null), ["", "", "", "", ""]);
});

// About 111 m per 0.001° of latitude.
const AT: [number, number] = [2.25, 48.9];
const north = (m: number): [number, number] => [AT[0], AT[1] + m / 111_195];
const full = { kc: 1, o: "pub", hc: 1, dc: 1, t: "flat", vm: "2026-05" };
const cam = (id: string, m: number, props: Record<string, unknown>): TileCamera => ({
  lngLat: north(m),
  props: { id, k: "fixed", ...props },
});

test("a camera almost empty is to complete, with its lines surveyed", () => {
  const rows = todoNear(AT, [cam("a", 100, { o: "unk" })]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].what, "complete");
  assert.equal(rows[0].n, 1);
  assert.ok(rows[0].n <= ALMOST_EMPTY);
  assert.equal(rows[0].letter, "A");
});

test("a public camera nobody saw on site is to verify; one seen is not", () => {
  const unseen = { ...full, vm: undefined };
  assert.equal(todoNear(AT, [cam("a", 50, unseen)])[0]?.what, "verify");
  assert.deepEqual(todoNear(AT, [cam("a", 50, full)]), []);
  assert.deepEqual(todoNear(AT, [cam("a", 50, { ...unseen, os: 1 })]), []);
  assert.deepEqual(todoNear(AT, [cam("a", 50, { ...unseen, o: "pri" })]), []);
});

test("nearest first, within the radius, at most NEAR_MAX, each camera once", () => {
  const far = cam("z", NEAR_M + 50, {});
  const many = Array.from({ length: NEAR_MAX + 3 }, (_, i) => cam(`c${i}`, 400 - i * 40, {}));
  const rows = todoNear(AT, [far, ...many, many[0]]);
  assert.equal(rows.length, NEAR_MAX);
  assert.deepEqual(
    rows.map((r) => r.letter),
    ["A", "B", "C", "D", "E"],
  );
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].metres <= rows[i].metres);
  assert.ok(!rows.some((r) => r.id === "z"));
});

test("a camera verified gone or removed since the build is left out", () => {
  assert.deepEqual(todoNear(AT, [cam("a", 10, { gm: "2026-04" })]), []);
  assert.deepEqual(
    todoNear(AT, [cam("a", 10, {})], (id) => id === "a"),
    [],
  );
});

test("distances as the boards write them", () => {
  assert.equal(distance(118), "120 m");
  assert.equal(distance(3), "10 m");
  assert.equal(distance(1240), "1,2 km");
  assert.equal(capital("demi-boule"), "Demi-boule");
});

test("months and days as the page writes them: the day only where the API gave one", () => {
  assert.equal(month("2026-10", "long"), "octobre 2026");
  assert.match(month("2026-10", "short"), /^oct/);
  assert.equal(month(null, "long"), "");
  assert.equal(month("n'importe quoi", "short"), "");
  assert.match(day("2026-09-03"), /^3 sept/);
  assert.match(day("2026-09-03T08:30:00Z"), /^3 sept/); // the hour is dropped
  assert.equal(day(null), "");
});

test("figures with the French thousands' space", () => {
  assert.equal(n(0), "0");
  assert.equal(n(1234567).replace(/\s/g, " "), "1 234 567");
});

const tier = (next: Tier["next"]): Tier => ({ tier: "repereur", points: 100, rights: [], next });
const next = { tier: "arpenteur", points: 300, rights: [], missing: 100 };

test("the tier's bar: the share done, the pending share after it, kept within the way", () => {
  assert.deepEqual(tierBar(200, 0, tier(next)), { done: 50, wait: 0 });
  assert.deepEqual(tierBar(160, 22, tier(next)), { done: 30, wait: 11 });
  // Pending points never push the bar past the next tier.
  assert.deepEqual(tierBar(280, 500, tier(next)), { done: 90, wait: 10 });
  // Below the tier's floor or past the next one: held at the ends.
  assert.deepEqual(tierBar(50, 0, tier(next)), { done: 0, wait: 0 });
  assert.deepEqual(tierBar(900, 0, tier(next)), { done: 100, wait: 0 });
  // The top tier is full, whatever is pending.
  assert.deepEqual(tierBar(5000, 40, tier(null)), { done: 100, wait: 0 });
});

test("the big pseudonym: upper case, its box grows with its letters, a pattern id of its own", () => {
  const a = bigName("rev");
  const b = bigName("revision");
  assert.equal(a.text, "REV");
  assert.equal(a.box, `0 0 ${a.w} 122.2`);
  assert.ok(b.w > a.w);
  assert.notEqual(a.pid, b.pid);
  assert.equal(a.fill, `url(#${a.pid})`);
});

// --- the commune « in 3D » (plan.ts) ---------------------------------------------------------

const BOX: Bounds = [2.2, 48.8, 2.4, 48.9];
const inv = (camera: string, code: string | null, kind = "fixed"): InvCamera => ({
  camera,
  name: null,
  kind,
  rarity: null,
  commune: code ? { code, name: `C${code}`, town: code, town_name: `C${code}` } : null,
  surveyed: { n: 1, of: 6 },
  created: false,
});

test("the projection keeps the bounds' proportions, centred, the longer side at 87 %", () => {
  const p = projector(BOX);
  assert.deepEqual(p(2.3, 48.85), [50, 50]);
  // 0.2° of longitude is wider than 0.1° of latitude at this latitude: the width rules.
  const [west] = p(2.2, 48.85);
  const [east] = p(2.4, 48.85);
  assert.ok(Math.abs(east - west - 87) < 0.1);
  const [, top] = p(2.3, 48.9);
  const [, bottom] = p(2.3, 48.8);
  assert.ok(bottom - top < 87 && bottom - top > 60);
  // The plane is a square: a wide commune fills the width, a tall one the height.
  const wide = projector([0, 45, 1, 45.01]);
  assert.ok(Math.abs(wide(1, 45)[0] - wide(0, 45)[0] - 87) < 0.1);
  const tall = projector([0, 45, 0.01, 46]);
  assert.ok(Math.abs(tall(0, 46)[1] - tall(0, 45)[1] + 87) < 0.1);
});

test("an outline is a closed path of the plane; a ring too short is dropped", () => {
  const ring: [number, number][] = [
    [2.2, 48.8],
    [2.4, 48.8],
    [2.4, 48.9],
    [2.2, 48.9],
    [2.2, 48.8],
  ];
  const d = outlinePath([ring], BOX);
  assert.match(d, /^M[\d.,-]+(L[\d.,-]+){3}Z$/);
  assert.equal(outlinePath([[[2.2, 48.8], [2.3, 48.8]]], BOX), "");
  // Points on a line are simplified away.
  const line: [number, number][] = [];
  for (let i = 0; i <= 50; i++) line.push([2.2 + i * 0.004, 48.8]);
  line.push([2.4, 48.9], [2.2, 48.9]);
  assert.ok((outlinePath([line], BOX).match(/L/g) ?? []).length <= 4);
});

test("no outline: the frame has the bounds' proportions", () => {
  const d = framePath([2.2, 48.8, 2.4, 48.81]);
  const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  assert.equal(nums.length, 8);
  const w = Math.abs(nums[2] - nums[0]);
  const h = Math.abs(nums[5] - nums[1]);
  assert.ok(w > h * 5);
});

test("communes, most cameras first; cameras numbered as the list shows them", () => {
  const list = [inv("a", "2"), inv("b", "1"), inv("c", "2"), inv("d", null), inv("e", "1")];
  const got = places(
    [
      { code: "1", name: "Un", cameras: 2 },
      { code: "2", name: "Deux", cameras: 5 },
    ],
    list,
  );
  assert.deepEqual(
    got.map((p) => [p.code, p.items.map((i) => i.n)]),
    [
      ["2", [1, 3]],
      ["1", [2, 5]],
    ],
  );
  // A commune only the page names is added, at the count the page shows.
  const more = places([], [inv("a", "9"), inv("b", "9")]);
  assert.deepEqual([more[0].code, more[0].cameras], ["9", 2]);
  assert.deepEqual(places([], []), []);
});

test("a pin where its camera stands; none for a camera the tiles do not hold", () => {
  const place = places([{ code: "1", name: "Un", cameras: 2 }], [inv("a", "1"), inv("b", "1")])[0];
  const at = (id: string): [number, number] | null => (id === "a" ? [2.3, 48.85] : null);
  const pins = cameraPins(place, at, BOX);
  assert.equal(pins.length, 1);
  assert.deepEqual([pins[0].mark, pins[0].left, pins[0].top], ["1", "50%", "50%"]);
  // Kept inside the plane.
  const edge = cameraPins(place, () => [9, 9], BOX);
  assert.equal(edge[0].left, "98%");
});

test("what is to do nearby keeps its letters, only inside the commune drawn", () => {
  const rows = [
    { id: "x", kind: "dome", lngLat: [2.25, 48.85] as [number, number], letter: "A" },
    { id: "y", kind: "fixed", lngLat: [3, 49] as [number, number], letter: "B" },
  ];
  const pins = todoPins(rows, BOX);
  assert.deepEqual(
    pins.map((p) => p.mark),
    ["A"],
  );
});

test("bounds drawn around points, never thinner than a few hundred metres", () => {
  assert.equal(boundsAround([]), null);
  const b = boundsAround([[2.3, 48.85]]) as Bounds;
  assert.ok(b[2] - b[0] >= 0.006 && b[3] - b[1] >= 0.004);
});

test("an outline from the tiles counts when one piece spans the commune, else it is cut", () => {
  const sq = (w: number, s: number, e: number, n: number): [number, number][][] => [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ];
  const of = (c: string): Bounds | null => (c === "1" ? BOX : null);
  const whole: Piece = { code: "1", rings: sq(2.2, 48.8, 2.4, 48.9) };
  const half: Piece = { code: "1", rings: sq(2.2, 48.8, 2.3, 48.9) };
  assert.deepEqual(wholeOutline([half, whole], ["1"], of), whole.rings);
  assert.equal(wholeOutline([half], ["1"], of), null);
  assert.equal(wholeOutline([whole], ["2"], of), null);
  assert.equal(wholeOutline([whole], [], of), null);
  // Two units (a city's arrondissements): both whole, or none.
  const both = (c: string): Bounds | null => (c === "1" || c === "2" ? BOX : null);
  assert.equal(wholeOutline([whole], ["1", "2"], both), null);
  assert.equal(wholeOutline([whole, { ...whole, code: "2" }], ["1", "2"], both)?.length, 2);
});
