// « Modifier » inside the camera's sheet, its pure part (go/modifier/draft.ts): the fields a
// line opens, the choices (« je ne sais pas » first), the count, the points expected, and the
// contributions — frozen from the old editor's send (participate/modify.ts ModifyMode.send) for
// the same answers: day, batch and uuids normalised. Fictitious cameras and names.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changesOf, Draft, type DraftCamera } from "../src/go/modifier/draft.ts";
import type { Questions } from "../src/participate/questions.ts";

// rules/questions.yaml as a build's meta gives it (questions@6).
const Q: Questions = {
  shape_kinds: { dome: "dome", bullet: "fixed", ptz: "ptz", multi: "panorama", multidome: "multidome" },
  dome_count: { min: 2, max: 6 },
  direction_kinds: ["dome", "fixed", "unknown", "alpr"],
  operator_codes: ["unk", "pro", "pri"],
  category_unknown: ["inconnu", "private", "public"],
  min_target_m: 5,
  min_target_px: 48,
  height_m: { ground: 2, first: 4, upper: 7, pole: 4 },
  tilt_classes: ["horizon", "slight", "steep"],
  tilt_kinds: ["fixed"],
  editor_tilt_kinds: ["fixed", "dome"],
  height_excluded_kinds: ["ptz"],
};
const UNKNOWN = { k: "unknown", kc: 0, d: -1, o: "unk", hc: 0 };
const cam = (props: Record<string, unknown>): DraftCamera => ({
  id: "n1",
  lngLat: [2.35, 48.85],
  props,
});
const BASE = { build_id: "B", day: "DAY", on_site: null };
const piece = (body: Record<string, unknown>) => ({ camera: "n1", ...BASE, batch: "BATCH", ...body });
const send = (d: Draft) => d.contributions(BASE, "BATCH");

// The old editor's send for the same answers (ModifyMode with its pick / pickName / propose).
const FROZEN = {
  shape: [piece({ kind: "shape", answer: "bullet" }), piece({ kind: "height", answer: "ground", aim_kind: "fixed" })],
  multidome: [piece({ kind: "shape", answer: "multidome", dome_count: 3 })],
  owner: [piece({ kind: "operator", answer: "household" })],
  proposed: [piece({ kind: "operator", answer: "public", operator_proposed: "Régie Exemple" })],
  listed: [piece({ kind: "operator", answer: "business", operator_name: "Exemple Sécurité" })],
  height: [piece({ kind: "height", answer: "upper" })],
  tilt: [piece({ kind: "height", answer: "first" }), piece({ kind: "tilt", answer: "slight", aim_height: "first" })],
};

test("the shape, then a height on the tube it makes: the height says the kind", () => {
  const d = new Draft(cam(UNKNOWN), Q);
  d.set("shape", "bullet");
  d.set("height", "ground");
  assert.equal(d.count(), 2);
  assert.deepEqual(send(d), FROZEN.shape);
});

test("« Multi-boules » with its number of domes: one piece", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2 }), Q);
  assert.deepEqual(d.fields("shape"), ["shape"]);
  d.set("shape", "multidome");
  assert.deepEqual(d.fields("shape"), ["shape", "count"]);
  d.set("count", "3");
  assert.equal(d.count(), 1);
  assert.deepEqual(send(d), FROZEN.multidome);
});

test("LAPI, the boards' sixth shape: offered once the build names it, with a direction and a height", () => {
  const q7 = { ...Q, shape_kinds: { ...Q.shape_kinds, lapi: "alpr" } };
  const d = new Draft(cam(UNKNOWN), q7);
  assert.deepEqual(d.choices("shape"), ["unknown", "bullet", "dome", "ptz", "multidome", "multi", "lapi"]);
  assert.ok(!new Draft(cam(UNKNOWN), Q).choices("shape").includes("lapi"), "tiles made before questions@7");
  d.set("shape", "lapi");
  assert.equal(d.kindNow(), "alpr");
  d.set("height", "ground");
  assert.deepEqual(send(d), [
    piece({ kind: "shape", answer: "lapi" }),
    piece({ kind: "height", answer: "ground", aim_kind: "alpr" }),
  ]);
  // A camera read as a plate reader shows its shape pressed.
  assert.equal(new Draft(cam({ ...UNKNOWN, k: "alpr", kc: 2 }), q7).ownChoice("shape"), "lapi");
});

test("who films: a class, a proposed name, a listed name", () => {
  const dome = cam({ ...UNKNOWN, k: "dome", kc: 2 });
  const a = new Draft(dome, Q);
  a.set("operator", "household");
  assert.deepEqual(send(a), FROZEN.owner);
  const b = new Draft(dome, Q);
  assert.equal(b.propose("Régie Exemple"), false, "a name only after public or business");
  b.set("operator", "public");
  assert.equal(b.propose("-x"), false, "refused as the API would");
  assert.equal(b.propose("Régie Exemple"), true);
  assert.deepEqual(send(b), FROZEN.proposed);
  const c = new Draft(dome, Q);
  c.set("operator", "public");
  c.pickName({ name: "Exemple Sécurité", class: "business" });
  assert.deepEqual(send(c), FROZEN.listed);
  c.pickName({ name: "Exemple Sécurité", class: "business" });
  assert.deepEqual(c.changes.operator, { answer: "business" }, "a second pick leaves the class");
});

test("a listed name typed whole is picked; the typing that leaves it takes it back", () => {
  const dome = cam({ ...UNKNOWN, k: "dome", kc: 2 });
  const lyon = { name: "Ville de Lyon", class: "public" as const };
  const d = new Draft(dome, Q);
  d.set("operator", "public");
  assert.equal(d.typeName(null), false);
  assert.equal(d.typeName(lyon), true);
  assert.deepEqual(d.changes.operator, { answer: "public", name: "Ville de Lyon" });
  assert.equal(d.typeName(lyon), false);
  assert.equal(d.typeName(null), true);
  assert.deepEqual(d.changes.operator, { answer: "public" });
  // Nothing said yet: its class comes with it, and goes with it; « je ne sais pas » comes back.
  const e = new Draft(dome, Q);
  e.set("operator", "unknown");
  e.typeName(lyon);
  assert.deepEqual(e.changes.operator, { answer: "public", name: "Ville de Lyon" });
  e.typeName(null);
  assert.equal(e.changes.operator, undefined);
  assert.equal(e.pressed("operator", "unknown"), true);
  // Pressed as it is lit: kept, and hers whatever is typed since; pressed again, taken back.
  d.typeName(lyon);
  d.pickName(lyon);
  assert.deepEqual(d.changes.operator, { answer: "public", name: "Ville de Lyon" });
  assert.equal(d.typeName(null), false);
  d.pickName(lyon);
  assert.deepEqual(d.changes.operator, { answer: "public" });
  // Its line closed, opened again: another search takes nothing back.
  d.typeName(lyon);
  d.keepTyped();
  d.typeName(null);
  assert.deepEqual(d.changes.operator, { answer: "public", name: "Ville de Lyon" });
  // Typed again whole, then pressed: kept too.
  assert.equal(d.typeName(lyon), false);
  d.pickName(lyon);
  assert.deepEqual(d.changes.operator, { answer: "public", name: "Ville de Lyon" });
  // Never over another class she has said, nor over what she pressed since.
  const f = new Draft(dome, Q);
  f.set("operator", "business");
  assert.equal(f.typeName(lyon), false);
  assert.deepEqual(f.changes.operator, { answer: "business" });
  f.pickName(lyon);
  f.typeName(lyon);
  f.typeName(null);
  assert.deepEqual(f.changes.operator, { answer: "public", name: "Ville de Lyon" });
});

test("the height; the tilt with the height it is answered with", () => {
  const h = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2 }), Q);
  h.set("height", "upper");
  assert.deepEqual(send(h), FROZEN.height);
  const t = new Draft(cam({ ...UNKNOWN, k: "fixed", kc: 2 }), Q);
  t.set("height", "first");
  assert.equal(t.count(), 1);
  t.set("tilt", "slight");
  assert.equal(t.count(), 2);
  assert.deepEqual(send(t), FROZEN.tilt);
});

test("« je ne sais pas » sends nothing and shows pressed; clear takes an answer back", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2, hc: 2, hk: "first" }), Q);
  assert.equal(d.pressed("height", "first"), true, "the camera's own value");
  d.set("height", "upper");
  d.set("height", "unknown");
  d.set("shape", "unknown");
  assert.equal(d.count(), 0);
  assert.deepEqual(send(d), []);
  assert.equal(d.pressed("height", "unknown"), true);
  assert.equal(d.pressed("height", "first"), false);
  d.set("tilt", "steep");
  d.clear("tilt");
  assert.equal(d.count(), 0);
  // Nothing said of a line: no choice is pressed, « je ne sais pas » neither (it is an answer).
  assert.equal(d.pressed("tilt", "unknown"), false);
  assert.equal(d.pressed("tilt", "steep"), false);
});

test("a shape whose kind asks no height nor tilt sends none", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "fixed", kc: 2 }), Q);
  d.set("height", "first");
  d.set("tilt", "steep");
  d.set("shape", "ptz");
  assert.deepEqual(send(d), [piece({ kind: "shape", answer: "ptz" })]);
  assert.deepEqual(d.fields("height"), []);
  assert.deepEqual(d.fields("tilt"), []);
});

test("trying a shape takes no answer back: they return with one that asks them", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "fixed", kc: 2 }), Q);
  d.set("height", "first");
  d.set("tilt", "steep");
  d.setDirection(123);
  d.set("shape", "multidome");
  d.set("count", "4");
  assert.deepEqual(d.answered(), ["shape", "height"]);
  d.set("shape", "ptz");
  assert.deepEqual(d.answered(), ["shape"]);
  d.set("shape", "bullet");
  assert.deepEqual(d.changes, { shape: "bullet", height: "first", tilt: "steep", direction: 123 });
  d.set("shape", "multidome");
  assert.equal(d.changes.domes, 4);
  // An answer given meanwhile stands.
  d.set("shape", "ptz");
  d.set("shape", "bullet");
  d.set("height", "upper");
  d.set("shape", "ptz");
  d.set("shape", "bullet");
  assert.equal(d.changes.height, "upper");
});

test("a draft put away, or a refused send, is taken up as it was", () => {
  const from = cam({ ...UNKNOWN, k: "fixed", kc: 2 });
  const d = new Draft(from, Q);
  d.setMove({ lon: 4.8301, lat: 45.7601, at: [4.8301, 45.7601], m: 14 });
  d.set("shape", "multidome");
  d.set("count", "3");
  d.set("height", "first");
  d.changes = { ...d.changes, operator: { answer: "public", name: "Ville de Lyon" } };
  const again = new Draft(from, Q);
  again.take(JSON.parse(JSON.stringify(d.kept())));
  assert.deepEqual(send(again), send(d));
  const refused = new Draft(from, Q);
  refused.take({ changes: changesOf(send(d), () => 14), dunno: [] });
  assert.deepEqual(refused.changes, d.changes);
  assert.deepEqual(send(refused), send(d));
});

test("the choices: the rules' values, « je ne sais pas » first", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "fixed", kc: 2 }), Q);
  assert.deepEqual(d.choices("shape"), ["unknown", "bullet", "dome", "ptz", "multidome", "multi"], "the boards' shapes, three by three");
  assert.deepEqual(d.choices("count"), ["unknown", "2", "3", "4", "5", "6"]);
  assert.deepEqual(d.choices("mount"), ["unknown", "ground", "first", "upper"]);
  assert.deepEqual(d.choices("tilt"), ["unknown", "horizon", "slight", "steep"]);
  assert.deepEqual(d.choices("operator"), ["unknown", "public", "business", "household"]);
  const old = new Draft(cam(UNKNOWN), { ...Q, shape_kinds: { dome: "dome", bullet: "fixed", ptz: "ptz", } as Questions["shape_kinds"] });
  assert.deepEqual(old.choices("shape"), ["unknown", "bullet", "dome", "ptz"], "none the build does not name");
  const panorama = new Draft(cam({ ...UNKNOWN, k: "panorama", kc: 2 }), Q);
  assert.ok(panorama.pressed("shape", "multi"), "a panoramic camera's own shape is pressed");
});

test("the gauge: the lines answered, and those a multi-dome newly offers", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2, o: "pub" }), Q);
  d.set("shape", "multidome");
  assert.deepEqual(d.answered(), ["shape"]);
  assert.deepEqual(d.offered(), ["direction", "tilt"]);
  assert.deepEqual(d.pending(), ["shape", "direction", "tilt"]);
  const h = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2 }), Q);
  h.set("height", "first");
  assert.deepEqual(h.pending(), ["height"]);
});

test("« je ne sais pas » answers a line and informs none", () => {
  const d = new Draft(cam(UNKNOWN), Q, "11111111-1111-4111-8111-111111111111");
  d.setMove({ lon: 2.35, lat: 48.85, at: [2.35, 48.85], m: 0 });
  for (const part of ["shape", "direction", "height", "tilt", "operator"] as const)
    d.set(part, "unknown");
  assert.equal(d.answered().length, 6);
  assert.deepEqual(d.informed(), ["position"]);
  assert.deepEqual(d.pending(), ["position"]);
  d.set("shape", "dome");
  assert.deepEqual(d.informed(), ["position", "shape"]);
});

test("a send leaves with its shape and its owner first: the others' rarity follows them", () => {
  const d = new Draft(cam(UNKNOWN), Q);
  d.set("operator", "public");
  d.set("height", "first");
  d.setDirection(10);
  d.setMove({ lon: 2.351, lat: 48.851, at: [2.351, 48.851], m: 5 });
  d.set("shape", "dome");
  assert.deepEqual(
    send(d).map((b) => b.kind),
    ["move", "shape", "operator", "direction", "height"],
  );
});

test("the map's setters: a move and a direction aimed from it, in the old send's order", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2 }), Q);
  d.setMove({ lon: 2.351, lat: 48.851, at: [2.3511, 48.8511], m: 12 });
  d.setDirection(90);
  d.set("height", "first");
  assert.deepEqual(d.origin(), [2.3511, 48.8511]);
  assert.deepEqual(send(d), [
    piece({ kind: "move", lon: 2.351, lat: 48.851, placement: "free" }),
    piece({ kind: "direction", direction: 90, from_lon: 2.3511, from_lat: 48.8511 }),
    piece({ kind: "height", answer: "first", aim_direction: 90 }),
  ]);
  const items = d.items(BASE);
  assert.equal(new Set(items.map((i) => i.body.batch)).size, 1, "one batch");
  assert.equal(new Set(items.map((i) => i.uuid)).size, 3, "a uuid each");
});

test("what waits on the device is drawn under the draft, and never sent again", () => {
  const d = new Draft(cam({ ...UNKNOWN, k: "dome", kc: 2 }), Q);
  const move = { lon: 2.351, lat: 48.851, at: [2.351, 48.851] as [number, number], m: 12 };
  d.waits = { move, shape: "bullet" };
  assert.deepEqual(d.origin(), [2.351, 48.851], "it stands where the move takes it");
  assert.equal(d.kindNow(), Q.shape_kinds.bullet);
  assert.equal(d.count(), 0);
  assert.deepEqual(d.kept().changes, {});
  d.set("height", "first");
  assert.deepEqual(d.drawn(), { move, shape: "bullet", height: "first" });
  assert.deepEqual(send(d), [piece({ kind: "height", answer: "first" })]);
});
