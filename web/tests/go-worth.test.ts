// What a draft announces before it leaves (go/modifier/worth.ts): the sum the API pays
// (sendPoints, held to the server's by tests/fixtures/game-cases.json and tests/test_game_api.py)
// on the made-up tables of the frozen cases.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { CameraAnswer } from "../src/go/fiche/model.ts";
import type { SendCamera } from "../src/go/game/points.ts";
import type { Tables } from "../src/go/game/rarity.ts";
import type { Info } from "../src/go/game/rules.ts";
import { Draft } from "../src/go/modifier/draft.ts";
import { changesWorth, piecesOf, worthOf } from "../src/go/modifier/worth.ts";
import type { Questions } from "../src/participate/questions.ts";

const { rarity } = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/game-cases.json", import.meta.url), "utf8"),
);
/** 01001 is little surveyed, with a dome and two tubes; 69382 has some of each. */
const T = rarity.tables as Tables;
const Q = {
  shape_kinds: { dome: "dome", bullet: "fixed", ptz: "ptz", multi: "panorama", multidome: "multidome" },
  direction_kinds: ["dome", "fixed", "unknown", "alpr"],
  operator_codes: ["unk", "pro", "pri"],
  min_target_m: 5,
  min_target_px: 48,
  height_m: { ground: 2, first: 4, upper: 7 },
  tilt_classes: ["horizon", "slight", "steep"],
  tilt_kinds: ["fixed"],
  editor_tilt_kinds: ["fixed", "dome"],
  height_excluded_kinds: ["ptz"],
} as unknown as Questions;
const NEW: SendCamera = {
  kind: "unknown",
  owner: "unknown",
  known: {},
  commune: "69382",
  counted: false,
  isNew: true,
};

function added(): Draft {
  const d = new Draft(
    { id: "c111111111111", lngLat: [4.8, 45.7], props: { k: "unknown", kc: 0, d: -1, o: "unk" } },
    Q,
    "11111111-1111-4111-8111-111111111111",
  );
  d.setMove({ lon: 4.8, lat: 45.7, at: [4.8, 45.7], m: 0 });
  return d;
}

test("an add is announced at the rarity it will have, never at ×1 by rote", () => {
  // The only PTZ of a little-surveyed commune: unique once its shape is said.
  const d = added();
  const at = { ...NEW, commune: "01001" };
  const placed = worthOf(d, at, T);
  assert.ok(placed.step && placed.step !== "unique");
  assert.equal(placed.total, placed.lines.position);
  d.set("shape", "ptz");
  const w = worthOf(d, at, T);
  assert.equal(w.step, "unique");
  // The shape, and what it offers, are paid at the rarity it finds, the lines after it at ×2.
  assert.equal(w.lines.shape, placed.lines.shape);
  assert.equal(w.total, w.lines.position + 4 * w.lines.shape);
  assert.ok(placed.lines.owner < 40);
  assert.equal(w.lines.owner, 40);
});

test("« je ne sais pas » is announced for what it brings: nothing", () => {
  const d = added();
  const placed = worthOf(d, NEW, T).total;
  d.set("operator", "unknown");
  d.set("height", "unknown");
  assert.equal(worthOf(d, NEW, T).total, placed);
});

test("a multi-dome's offered lines are paid with its shape", () => {
  const d = added();
  d.set("shape", "multidome");
  const w = worthOf(d, NEW, null);
  assert.equal(w.total, 80);
  assert.deepEqual([w.lines.direction, w.lines.tilt], [20, 20]);
  assert.equal(w.step, null);
});

const answer = (o: {
  kind?: string;
  status?: Partial<Record<Info, string>>;
  under?: Partial<Record<Info, string>>;
  paid?: Info[];
  step?: string;
  points?: Record<string, number>;
}): CameraAnswer =>
  ({
    kind: o.kind ?? "dome",
    added: false,
    commune: { code: "69382" },
    paid: o.paid ?? [],
    rarity: { step: o.step ?? "common", multiplier_pct: 100 },
    points: o.points ?? null,
    lines: Object.fromEntries(
      ["position", "shape", "owner", "height", "direction", "tilt"].map((i) => [
        i,
        {
          value: i === "owner" ? "public" : null,
          status: o.status?.[i as Info] ?? "surveyed",
          ...(o.under?.[i as Info] ? { under: o.under[i as Info] } : {}),
        },
      ]),
    ),
  }) as unknown as CameraAnswer;
const mapped = (k: string) =>
  new Draft({ id: "n1", lngLat: [4.8, 45.7], props: { k, kc: 2, d: -1, o: "pub" } }, Q);

test("« Modifier »: a line already paid to her is announced at nothing", () => {
  const d = mapped("dome");
  d.set("shape", "bullet");
  d.set("height", "first");
  const status = { height: "empty" };
  const fresh = changesWorth(d, answer({ status }), T);
  const again = changesWorth(d, answer({ status, paid: ["shape"] }), T);
  assert.ok(fresh.lines.shape > 0);
  assert.equal(again.lines.shape, 0);
  assert.equal(again.total, fresh.total - fresh.lines.shape);
});

test("« Modifier »: what the old shape offered is a line again with the new one", () => {
  const d = mapped("ptz");
  const a = answer({
    kind: "ptz",
    step: "very_rare",
    status: { direction: "offered", tilt: "offered", height: "offered" },
    under: { direction: "surveyed", tilt: "empty", height: "assumed" },
  });
  d.set("shape", "dome");
  d.setDirection(90);
  d.set("tilt", "slight");
  const w = changesWorth(d, a, T);
  // The PTZ's shape at its own rarity; then a common public dome: a direction OSM had, a tilt none.
  assert.equal(w.lines.direction, 5);
  assert.equal(w.lines.tilt, 20);
});

test("the build's tables of another rarity than the API's: its own amounts, whole", () => {
  const d = mapped("dome");
  d.set("shape", "multidome");
  const points = { position: 9, shape: 9, owner: 9, height: 35, direction: 35, tilt: 9 };
  const status = { height: "empty", direction: "empty" };
  const w = changesWorth(d, answer({ step: "very_rare", status, points }), T);
  assert.equal(w.total, 9 + 35, "the shape, the direction it offers; its tilt was surveyed");
  assert.equal(w.step, "very_rare");
});

test("a send still on its way is counted before, once", () => {
  const d = mapped("dome");
  d.set("height", "first");
  const a = answer({ status: { height: "empty", direction: "empty" } });
  const alone = changesWorth(d, a, T);
  const sent = [{ kind: "shape", answer: "multidome", camera: "n1" }] as never;
  const after = changesWorth(d, a, T, sent);
  assert.equal(alone.total, alone.lines.height);
  assert.notEqual(after.step, alone.step);
  assert.equal(after.total, after.lines.height, "the shape's own points are the other send's");
});

test("the pieces: nothing for « je ne sais pas », the owner by the rules' classes", () => {
  const b = (x: object) => x as never;
  assert.deepEqual(
    piecesOf(
      [
        b({ kind: "add" }),
        b({ kind: "shape", answer: "multi" }),
        b({ kind: "operator", answer: "household" }),
        b({ kind: "direction", answer: "not_visible" }),
        b({ kind: "direction", direction: 0 }),
        b({ kind: "tilt", answer: "unknown" }),
        b({ kind: "verify", answer: "present" }),
      ],
      Q.shape_kinds,
    ),
    [
      { line: "position" },
      { line: "shape", kind: "panorama" },
      { line: "owner", owner: "private_outdoor" },
      { line: "direction" },
    ],
  );
});
