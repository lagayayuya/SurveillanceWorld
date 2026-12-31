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

test("the point and the cameras listed stand in the strip the window leaves, never a zoom", async () => {
  const { inStrip } = await import("../src/go/ajouter/clear.ts");
  const free = { left: 8, top: 70, right: 312, bottom: 300 };
  const near = [
    { x: 40, y: 20 },
    { x: -30, y: 45 },
    { x: 0, y: -50 },
  ];
  type Point = { x: number; y: number };
  const inside = (p: Point, c: Point) =>
    p.x + c.x - 26 >= free.left &&
    p.x + c.x + 26 <= free.right &&
    p.y + c.y - 26 >= free.top &&
    p.y + c.y + 26 <= free.bottom;
  // Under the window: brought up.
  const up = inStrip({ x: 160, y: 420 }, near, free);
  assert.ok(near.every((c) => inside(up, c)) && inside(up, { x: 0, y: 0 }));
  // Already there: not moved.
  assert.deepEqual(inStrip({ x: 160, y: 200 }, near, free), { x: 160, y: 200 });
  // Too far apart for the strip: the point and the nearest first.
  const far = [{ x: 30, y: 30 }, { x: 0, y: 700 }];
  const kept = inStrip({ x: 160, y: 420 }, far, free);
  assert.ok(inside(kept, far[0]) && inside(kept, { x: 0, y: 0 }) && !inside(kept, far[1]));
});

test("the bearing's tag: on the side away from the camera, never on it, whole on the map", async () => {
  const { tagSpot } = await import("../src/go/modifier/room.ts");
  const free = { left: 4, top: 60, right: 386, bottom: 560 };
  const size = { w: 150, h: 24 };
  const target = { x: 195, y: 310 };
  // Turned all around the camera, near (50 px) and far.
  for (const r of [50, 90, 180])
    for (let deg = 0; deg < 360; deg += 5) {
      const camera = {
        x: target.x + r * Math.cos((deg * Math.PI) / 180),
        y: target.y + r * Math.sin((deg * Math.PI) / 180),
      };
      const s = tagSpot(target, camera, size, free);
      const box = { left: s.x, right: s.x + size.w, top: s.y, bottom: s.y + size.h };
      assert.ok(
        box.left >= free.left && box.right <= free.right && box.top >= free.top && box.bottom <= free.bottom,
        `${r} px, ${deg}°: whole`,
      );
      const off = Math.hypot(
        Math.max(box.left - camera.x, 0, camera.x - box.right),
        Math.max(box.top - camera.y, 0, camera.y - box.bottom),
      );
      assert.ok(off >= 31, `${r} px, ${deg}°: ${off.toFixed(0)} px from the camera`);
      if (Math.abs(camera.x - target.x) > 25)
        assert.ok(s.side !== (camera.x > target.x ? "right" : "left"), `${r} px, ${deg}°: ${s.side}`);
    }
  // No room beside it: over or under.
  const edge = tagSpot({ x: 370, y: 310 }, { x: 250, y: 300 }, size, free);
  assert.ok(edge.side === "under" && edge.x + size.w <= free.right);
});
