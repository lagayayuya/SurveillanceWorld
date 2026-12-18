// The filters' panel read from the filters' state (go/filtres/model.ts): the board's chips
// restrict when pressed, the state keeps the classes shown; both ways.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FilterView } from "../src/filters.ts";
import {
  hiddenCount,
  kindTiles,
  operatorExamples,
  pressedCount,
  remainChips,
  toggledKinds,
  toggledOps,
  whoChips,
} from "../src/go/filtres/model.ts";
import type { Kind } from "../src/icons.ts";

// icons.ts KINDS (tests/kinds.test.ts holds it to the build's list)
const KINDS: Kind[] = ["dome", "multidome", "fixed", "ptz", "panorama", "alpr", "doorbell", "unknown"];

const OPS = ["pub", "pro", "pri", "unk"];
const N: Record<string, number> = { pub: 14, pro: 5, pri: 15, unk: 2 };

function view(o: { ops?: string[]; kinds?: string[]; adv?: string[]; street?: boolean } = {}) {
  const ops = o.ops ?? OPS;
  const kinds = o.kinds ?? [...KINDS];
  return {
    zoom: o.street === false ? 13 : 16,
    street: o.street !== false,
    approx: o.street === false,
    publicOnly: ops.length === 1 && ops[0] === "pub",
    ops: OPS.map((op) => ({ op, n: N[op], on: ops.includes(op) })),
    kinds: KINDS.map((kind, i) => ({ kind, n: i, on: kinds.includes(kind) })),
    adv: ["fresh_never", "maybe_gone", "direction_unknown", "height_unknown", "ptz"].map((id) => ({
      id,
      group: "g",
      n: o.street === false ? null : 3,
      on: (o.adv ?? []).includes(id),
    })),
    operatorQuery: "",
    operators: ["Ville A", "Société B", "Ville C"],
    mine: false,
    shown: 30,
    total: 36,
    active: 0,
  } satisfies FilterView;
}

test("who films: three chips, « privées » the professional and private ones", () => {
  const chips = whoChips(view());
  assert.deepEqual(
    chips.map((c) => [c.id, c.n, c.on]),
    [
      ["pub", 14, false],
      ["priv", 20, false],
      ["unk", 2, false],
    ],
  );
  // every class shown: nothing pressed; « publiques » pressed keeps the public ones only
  assert.deepEqual(toggledOps(view(), "pub"), ["pub"]);
  const pub = view({ ops: ["pub"] });
  assert.deepEqual(
    whoChips(pub).map((c) => c.on),
    [true, false, false],
  );
  assert.deepEqual(toggledOps(pub, "priv"), ["pub", "pro", "pri"]);
  // released: none pressed, every class again
  assert.deepEqual(toggledOps(pub, "pub"), []);
});

test("shapes: the boards' seven in their order, pressed restricts, counted at the street level", () => {
  const tiles = kindTiles(view());
  assert.deepEqual(
    tiles.map((k) => k.kind),
    ["fixed", "dome", "ptz", "multidome", "panorama", "alpr", "unknown"],
  );
  assert.ok(tiles.every((k) => !k.on));
  assert.equal(tiles.find((k) => k.kind === "dome")?.zero, true); // KINDS[0] counted 0
  assert.deepEqual(toggledKinds(view(), "fixed"), ["fixed"]);
  const two = view({ kinds: ["fixed", "dome"] });
  assert.deepEqual(
    kindTiles(two)
      .filter((k) => k.on)
      .map((k) => k.kind),
    ["fixed", "dome"],
  );
  assert.deepEqual(toggledKinds(two, "dome"), ["fixed"]);
  // below the street level: no count (unread), never 0
  assert.ok(kindTiles(view({ street: false })).every((k) => k.n === null && !k.zero));
});

test("what is left to survey, the pressed count, the hidden ones, the operator's examples", () => {
  assert.deepEqual(
    remainChips(view({ adv: ["maybe_gone"] })).map((c) => [c.id, c.n, c.on]),
    [
      ["fresh_never", 3, false],
      ["maybe_gone", 3, true],
      ["direction_unknown", 3, false],
      ["height_unknown", 3, false],
    ],
  );
  // an old link's row the board does not draw (?f=ptz) still counts
  const v = view({ ops: ["pub"], kinds: ["fixed", "dome"], adv: ["ptz"] });
  assert.equal(pressedCount(v), 4);
  assert.equal(pressedCount(view()), 0);
  assert.equal(hiddenCount(view()), 6);
  assert.equal(operatorExamples(view()), "Ville A, Société B");
});
