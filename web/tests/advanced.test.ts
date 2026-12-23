// The filters by property (src/advanced.ts): one rule for every question, its choices add up, the
// questions cross; the same on a camera's properties, on the map's filter and on the streets' bits.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The page's modules are resolved by Vite: without their extension, the catalogue as JSON.
registerHooks({
  resolve: (specifier, context, next) =>
    next(/^\..*\/[a-z0-9]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context),
  load: (url, context, next) =>
    url.endsWith(".json")
      ? next(url, { ...context, importAttributes: { type: "json" } })
      : next(url, context),
});
const { AdvancedFilters } = await import("../src/advanced.ts");

const names = ["maybe_gone", "legacy_import", "direction_unknown", "type_unknown", "height_unknown"];
const more = ["in_building", "plate_reading", "ptz", "night_vision", "analytics"];
const flag_bits = Object.fromEntries(
  [...names, ...more, "identifies_far_0"].map((name, i) => [name, i + 2]),
);
const NEVER = 3;
const camera = (...flags: string[]) => ({
  fl: NEVER + flags.reduce((sum, name) => sum + 2 ** flag_bits[name], 0),
  op: 0,
});
const filters = (...ids: string[]) => {
  const a = new AdvancedFilters({
    operators: ["Ville A"],
    flag_bits,
    segment_bits: {},
    identify_beyond_m: 20,
  });
  for (const id of ids) a.active.add(id);
  return { keeps: (...flags: string[]) => a.matches(camera(...flags), 0, new Set()), a };
};

test("what is left to survey is one question: its choices add up", () => {
  const two = filters("direction_unknown", "height_unknown");
  assert.ok(two.keeps("direction_unknown") && two.keeps("height_unknown"));
  assert.ok(!two.keeps("ptz"));
  // « jamais vérifiée » and « peut-être disparue » too, once apart from the others
  assert.ok(filters("fresh_never", "direction_unknown").keeps());
  assert.ok(filters("fresh_lt1", "direction_unknown").keeps("direction_unknown"));
  assert.ok(!filters("fresh_lt1", "direction_unknown").keeps());
  assert.ok(filters("maybe_gone", "height_unknown").keeps("height_unknown"));
  assert.deepEqual(two.a.bitGroups(0), [["direction_unknown", "height_unknown"]]);
  assert.equal((two.a.expression(0) as unknown[])[0], "any");
});

test("an older link's other question crosses it", () => {
  const f = filters("direction_unknown", "ptz");
  assert.ok(f.keeps("direction_unknown", "ptz"));
  assert.ok(!f.keeps("ptz") && !f.keeps("direction_unknown"));
  assert.deepEqual(f.a.bitGroups(0), [["direction_unknown"], ["ptz"]]);
  assert.equal((f.a.expression(0) as unknown[])[0], "all");
});

test("a private person's name among the operators is neither proposed nor found", () => {
  const a = new AdvancedFilters({
    operators: ["Ville A", "M. Untel", "Société Untel", "Untel et Louise Quelque-Part"],
    flag_bits,
    segment_bits: {},
    identify_beyond_m: 20,
  });
  assert.deepEqual(a.named, ["Ville A", "Société Untel"]);
  // The numbers are the tiles': the ones after a blank keep theirs.
  a.operatorQuery = "untel";
  assert.deepEqual(a.operatorIds(), [2]);
  a.operatorQuery = "louise";
  assert.deepEqual(a.operatorIds(), []);
});
