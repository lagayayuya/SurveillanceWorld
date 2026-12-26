// Small rules of 2026-12-26 as the screens say them: a place in no commune refused in words, and
// « déjà sur la carte ? » reaching as far as rules/participation.yaml says.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const { whyAddRefused } = await import("../src/go/ajouter/refus.ts");

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const FR = JSON.parse(read("../src/locales/fr.json")) as Record<string, string>;

test("a place in no commune is refused in words, on the add, its sheet and the field", () => {
  assert.equal(whyAddRefused("outside_communes"), FR["go.ajouter.send.refused_sea"]);
  for (const key of ["go.modifier.map.field.sea", "go.fiche.refused.outside_communes"])
    assert.ok(FR[key], key);
  assert.match(read("../src/go/fiche/fiche.ts"), /"outside_communes",/);
  assert.match(read("../src/go/modifier/field.ts"), /"outside_communes"\s*\?\s*"sea"/);
});

test("« déjà sur la carte ? » shows the cameras within add.near_m", () => {
  const near = /^ {2}near_m: (\d+)$/m.exec(read("../../rules/participation.yaml"))?.[1];
  const drawn = /export const NEAR_M = (\d+);/.exec(read("../src/go/ajouter/ajouter.ts"))?.[1];
  assert.ok(near);
  assert.equal(drawn, near);
});
