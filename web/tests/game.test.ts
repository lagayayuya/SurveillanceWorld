// Surveillance Go's rules in the browser against Python's: every frozen case of
// tests/fixtures/game-cases.json (written by tests/test_game_cases.py from lacarte_jeu)
// gives the same result with web/src/go/game/, to the character.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { badges, earned } from "../src/go/game/badges.ts";
import { adjectiveIndex, cameraName, checkName, fnv1a32, mix } from "../src/go/game/names.ts";
import {
  contributionPoints,
  knownFromTile,
  lineStates,
  linePoints,
  multiply,
  sendPoints,
  sheetPoints,
  stillTherePoints,
  surveyedCount,
} from "../src/go/game/points.ts";
import {
  communeRarity,
  frequencyStep,
  isLittleSurveyed,
  multiplierPct,
  ownerClassOfTile,
  rarity,
  type Tables,
} from "../src/go/game/rarity.ts";
import { type LineState, RULES, type Step } from "../src/go/game/rules.ts";
import { tierOf } from "../src/go/game/tiers.ts";

// biome-ignore lint/suspicious/noExplicitAny: the cases' JSON, checked field by field.
type Any = any;
const cases = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/game-cases.json", import.meta.url), "utf8"),
) as Any;

/** The cases whose result differs, as readable lines (empty when all agree). */
function wrong<T>(list: T[], got: (c: T) => unknown, want: (c: T) => unknown): string[] {
  const out: string[] = [];
  for (const c of list) {
    const g = got(c);
    const w = want(c);
    if (JSON.stringify(g) !== JSON.stringify(w))
      out.push(`${JSON.stringify(c)}: got ${JSON.stringify(g)}`);
  }
  return out.slice(0, 10);
}

test("the browser's rules have Python's adjectives", () => {
  assert.equal(RULES.names.adjectives.length, cases.adjective_count);
});

test(`${cases.names.length} drawn names are Python's`, () => {
  assert.deepEqual(
    wrong(
      cases.names,
      (c: Any) => cameraName(c.id, c.kind, c.n).text,
      (c: Any) => c.text,
    ),
    [],
  );
});

test("the hash and the draw are Python's, counts that are not prime included", () => {
  const enc = new TextEncoder();
  const hashes = cases.draws.filter((d: Any) => "text" in d);
  assert.deepEqual(
    wrong(
      hashes,
      (d: Any) => [fnv1a32(enc.encode(d.text)), mix(d.text)],
      (d: Any) => [d.fnv, d.mix],
    ),
    [],
  );
  const draws = cases.draws.filter((d: Any) => "id" in d);
  assert.deepEqual(
    wrong(
      draws,
      (d: Any) => [
        mix(`adjective:${d.id}`),
        mix(`step:${d.id}`),
        d.indexes.map((_: number, n: number) => adjectiveIndex(d.id, n, d.count)),
      ],
      (d: Any) => [d.mix_adjective, d.mix_step, d.indexes],
    ),
    [],
  );
  for (const d of draws) assert.equal(new Set(d.indexes.slice(0, d.count)).size, d.count, d.id);
});

test(`${cases.checks.length} hand-written names are checked as Python checks them`, () => {
  assert.deepEqual(
    wrong(
      cases.checks,
      (c: Any) => {
        const r = checkName(c.text);
        return [r.ok, r.reason, r.name, r.maybePerson];
      },
      (c: Any) => [c.ok, c.reason, c.name, c.maybe_person],
    ),
    [],
  );
});

test("rarity: frequency steps, little-surveyed communes, every pair and commune", () => {
  const r = cases.rarity;
  const tables = r.tables as Tables;
  assert.deepEqual(
    wrong(
      r.frequency,
      (c: Any) => frequencyStep(c.count, c.total),
      (c: Any) => c.step,
    ),
    [],
  );
  assert.deepEqual(
    wrong(
      r.little,
      (c: Any) => isLittleSurveyed(c.surveyed, c.lines),
      (c: Any) => c.little,
    ),
    [],
  );
  assert.deepEqual(
    wrong(
      r.direct,
      (c: Any) =>
        rarity(c.kind, c.owner, {
          shapeCount: c.shape_count,
          littleSurveyed: c.little_surveyed,
          pairs: tables.pairs,
        }),
      (c: Any) => c.step,
    ),
    [],
  );
  assert.deepEqual(
    wrong(
      r.commune,
      (c: Any) => communeRarity(c.kind, c.owner, c.commune, tables, c.counted),
      (c: Any) => c.step,
    ),
    [],
  );
  for (const [step, pct] of Object.entries(r.multiplier_pct))
    assert.equal(multiplierPct(step as Step), pct);
  for (const [code, cls] of Object.entries(r.owner_of_tile))
    assert.equal(ownerClassOfTile(code), cls);
});

test("points: every line state at every step, the sheets of tile properties", () => {
  const p = cases.points;
  assert.deepEqual(
    wrong(
      p.lines,
      (c: Any) => linePoints(c.state as LineState, c.step),
      (c: Any) => c.points,
    ),
    [],
  );
  assert.deepEqual(
    wrong(
      p.multiply,
      (c: Any) => multiply(c.base, c.step),
      (c: Any) => c.points,
    ),
    [],
  );
  assert.deepEqual(
    wrong(
      p.contributions,
      (c: Any) => contributionPoints(c.old, c.new_kind, c.known, c.answered, c.step, c.new),
      (c: Any) => c.points,
    ),
    [],
  );
  // Whole sends: each piece at the rarity the ones before it leave.
  assert.ok(p.sends.length > 200);
  assert.deepEqual(
    wrong(
      p.sends,
      (c: Any) =>
        sendPoints(
          { ...c.camera, isNew: c.camera.new },
          c.pieces,
          c.tables ? (cases.rarity.tables as Tables) : null,
        ),
      (c: Any) => ({ lines: c.lines, total: c.total, step: c.step }),
    ),
    [],
  );
  for (const [step, pts] of Object.entries(p.still_there))
    assert.equal(stillTherePoints(step as Step), pts);
  assert.deepEqual(
    wrong(
      p.sheets,
      (c: Any) => {
        const known = knownFromTile(c.tile);
        const states = lineStates(String(c.tile.k ?? "unknown"), known, c.new);
        const sheets: Record<string, unknown> = {};
        for (const step of Object.keys(c.sheets)) sheets[step] = sheetPoints(states, step as Step);
        return [known, states, surveyedCount(states), sheets];
      },
      (c: Any) => [c.known, c.states, c.surveyed, c.sheets],
    ),
    [],
  );
});

test("tiers and badges at their boundaries", () => {
  assert.deepEqual(
    wrong(
      cases.tiers,
      (c: Any) => {
        const t = tierOf(c.at);
        return [t.tier, t.points, t.rights, t.allRights, t.next];
      },
      (c: Any) => [c.tier.tier, c.tier.points, c.tier.rights, c.tier.all_rights, c.tier.next],
    ),
    [],
  );
  assert.deepEqual(
    wrong(
      cases.badges,
      (c: Any) => [badges(c.counts), earned(c.counts)],
      (c: Any) => [c.badges, c.earned],
    ),
    [],
  );
});
