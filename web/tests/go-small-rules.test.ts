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
  // Each says how far (rules/participation.yaml place.margin_m) and what to do, true on a bridge.
  const margin = /^ {2}margin_m: (\d+)$/m.exec(read("../../rules/participation.yaml"))?.[1];
  for (const key of [
    "go.ajouter.send.refused_sea",
    "go.modifier.map.field.sea",
    "go.fiche.refused.outside_communes",
  ])
    assert.match(FR[key], new RegExp(`à moins de ${margin}.m \\(.*pont\\).*[Rr]approchez`), key);
});

test("« déjà sur la carte ? » shows the cameras within add.near_m", () => {
  const near = /^ {2}near_m: (\d+)$/m.exec(read("../../rules/participation.yaml"))?.[1];
  const drawn = /export const NEAR_M = (\d+);/.exec(read("../src/go/ajouter/ajouter.ts"))?.[1];
  assert.ok(near);
  assert.equal(drawn, near);
});

test("an add left by the version before (near: true) is read with its question to ask", async () => {
  const stored = new Map<string, string>();
  globalThis.sessionStorage = {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v),
    removeItem: (k: string) => void stored.delete(k),
  } as Storage;
  const { keptAdd } = await import("../src/go/modifier/kept.ts");
  const old = { who: "ana", uuid: "u", at: [2, 48], changes: {}, dunno: [], draw: 0 };
  stored.set("go-add", JSON.stringify({ ...old, near: true }));
  assert.deepEqual(keptAdd("ana")?.near, []);
  stored.set("go-add", JSON.stringify({ ...old, near: false }));
  assert.equal(keptAdd("ana")?.near, undefined);
});

test("the point and the cameras listed stand in the strip the window leaves", async () => {
  const { inStrip } = await import("../src/go/ajouter/clear.ts");
  const free = { left: 8, top: 70, right: 312, bottom: 300 };
  const near = [
    { x: 40, y: 20 },
    { x: -30, y: 45 },
    { x: 0, y: -50 },
  ];
  const inside = (p: { x: number; y: number; scale: number }, c: { x: number; y: number }) => {
    const x = p.x + c.x * p.scale;
    const y = p.y + c.y * p.scale;
    return x - 26 >= free.left && x + 26 <= free.right && y - 26 >= free.top && y + 26 <= free.bottom;
  };
  // Under the window: brought up, nothing zoomed.
  const up = inStrip({ x: 160, y: 420 }, near, free, 1);
  assert.equal(up.scale, 1);
  assert.ok(near.every((c) => inside(up, c)) && inside(up, { x: 0, y: 0 }));
  // Already there: not moved.
  assert.deepEqual(inStrip({ x: 160, y: 200 }, near, free, 1), { x: 160, y: 200, scale: 1 });
  // Too far apart for the strip: zoomed out, all of them still.
  const wide = [...near, { x: 0, y: 130 }, { x: 0, y: -130 }];
  const out = inStrip({ x: 160, y: 420 }, wide, free, 1);
  assert.ok(out.scale < 1 && out.scale >= 0.5);
  assert.ok(wide.every((c) => inside(out, c)));
  // Still too far: the point and the nearest first.
  const far = [{ x: 30, y: 30 }, { x: 0, y: 700 }];
  const kept = inStrip({ x: 160, y: 420 }, far, free, 1);
  assert.ok(inside(kept, far[0]) && inside(kept, { x: 0, y: 0 }) && !inside(kept, far[1]));
});
