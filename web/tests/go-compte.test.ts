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
  nearby,
  todoNear,
} from "../src/go/compte/lists.ts";
import { RULES } from "../src/go/game/rules.ts";
import { bigName, day, dayAdded, type InvCamera, month, n, nextKey, type Tier, tierBar } from "../src/go/compte/model.ts";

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

test("« toujours là ? » not put on it (changed or seen not long ago): nothing to verify, still to complete", () => {
  const unseen = { ...full, vm: undefined };
  const answered = () => true;
  assert.deepEqual(todoNear(AT, [cam("a", 50, unseen)], undefined, answered), []);
  assert.equal(todoNear(AT, [cam("a", 50, {})], undefined, answered)[0]?.what, "complete");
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

test("the next tier: the right it opens, or its own name when it opens none", () => {
  const vigie = RULES.tiers.find((x) => x.tier === "vigie");
  assert.deepEqual(vigie?.rights, [], "asking for a deletion is everyone's");
  assert.ok(RULES.tiers[0].rights.includes("request_deletion"));
  assert.equal(nextKey({ tier: "vigie", rights: [] }), "go.tiers.vigie");
  assert.equal(nextKey({ tier: "arpenteur", rights: ["move_others"] }), "go.rights.move_others");
});

test("the tier's bar: the share done, the pending share after it, kept within the way", () => {
  assert.deepEqual(tierBar(200, 0, tier(next)), { done: 50, wait: 0 });
  assert.deepEqual(tierBar(160, 22, tier(next)), { done: 30, wait: 11 });
  // Pending points never push the bar past the next tier.
  assert.deepEqual(tierBar(280, 500, tier(next)), { done: 90, wait: 10 });
  // Below the tier's floor or past the next one: held at the ends.
  assert.deepEqual(tierBar(50, 0, tier(next)), { done: 0, wait: 0 });
  assert.deepEqual(tierBar(900, 0, tier(next)), { done: 100, wait: 0 });
  // The top tier has no next one: what counts, and what still waits, of them all.
  assert.deepEqual(tierBar(5000, 0, tier(null)), { done: 100, wait: 0 });
  assert.deepEqual(tierBar(960, 40, tier(null)), { done: 96, wait: 4 });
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

test("« autour de moi »: a view near the place, the same for its neighbours, the place in sight", () => {
  const at: [number, number] = [2.2377, 48.8977];
  assert.deepEqual(nearby(at), [2.24, 48.9]);
  assert.deepEqual(nearby([2.2391, 48.8991]), nearby(at));
  // Half a 320 px phone at zoom 15 (tiles of 512 px), from Corsica to Dunkerque.
  for (const lat of [41.4, 46.6, 51.05]) {
    const pixel = (40075016 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** 15);
    const [lon] = nearby([2.23749, lat]);
    const east = Math.abs(lon - 2.23749) * 111320 * Math.cos((lat * Math.PI) / 180);
    assert.ok(east < 160 * pixel, `${lat}: ${east} m`);
  }
});

test("the day a camera was added: its year once the day alone could be this year's", () => {
  const now = new Date("2027-01-02T10:00:00Z");
  assert.equal(dayAdded("2026-12-29", now), "29 déc.");
  assert.equal(dayAdded("2026-03-04", now), "4 mars");
  assert.equal(dayAdded("2026-01-03", now), "3 janv. 2026");
});
