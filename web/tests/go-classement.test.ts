// The leaderboard's rows without DOM (src/go/classement/rows.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { areaChoices, depOf, type Row, remaining, shown } from "../src/go/classement/rows.ts";

const row = (rank: number, pseudonym: string, me = false): Row => ({
  rank,
  pseudonym,
  town: null,
  cameras: 1,
  towns: 1,
  points: 10,
  me,
});

test("the person's own row comes after the pages when not among them, once", () => {
  const pages = [row(1, "ana"), row(2, "bob")];
  const me = { ...row(14, "ivo"), listed: true };
  assert.deepEqual(
    shown(pages, me).map((r) => [r.rank, r.me]),
    [
      [1, false],
      [2, false],
      [14, true],
    ],
  );
  assert.equal(shown([row(1, "ivo", true)], { ...row(1, "ivo", true), listed: true }).length, 1);
  assert.equal(shown(pages, null).length, 2);
});

test("what is left after the rows asked", () => {
  assert.equal(remaining(294, 10), 284);
  assert.equal(remaining(5, 10), 0);
});

test("a commune's département; the choices: everywhere, then the town's département and town", () => {
  assert.equal(depOf("92026"), "92");
  assert.equal(depOf("97411"), "974");
  assert.equal(depOf("2A004"), "2A");
  const me = {
    ...row(4, "ivo"),
    town: { code: "92026", name: "Courbevoie", town: "92026", town_name: "Courbevoie" },
    listed: true,
  };
  assert.deepEqual(
    areaChoices(me, (c) => (c === "92" ? "Hauts-de-Seine" : null)),
    [
      { code: "", name: null },
      { code: "92", name: "Hauts-de-Seine" },
      { code: "92026", name: "Courbevoie" },
    ],
  );
  // Paris is its own département: one line, not two of the same name.
  const paris = { ...me, town: { code: "75109", name: "x", town: "75056", town_name: "Paris" } };
  assert.deepEqual(
    areaChoices(paris, () => "Paris").map((a) => a.code),
    ["", "75056"],
  );
  assert.deepEqual(areaChoices(null, () => null), [{ code: "", name: null }]);
});
