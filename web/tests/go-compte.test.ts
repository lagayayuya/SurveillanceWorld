// The account page's lists without DOM (src/go/compte/lists.ts): the inventory's rarity bars,
// « à faire tout près » chosen among the loaded tiles' cameras, the distances' words.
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
