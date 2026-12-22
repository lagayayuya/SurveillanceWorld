// The filters' panel read from the filters' state (go/filtres/model.ts): the board's chips
// restrict when pressed, the state keeps the classes shown; both ways.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FilterView } from "../src/filters.ts";
import {
  dotRadius,
  hiddenCount,
  kindTiles,
  mapNote,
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
    counted: "ok",
    streets: "all",
    areas: true,
    publicOnly: ops.length === 1 && ops[0] === "pub",
    ops: OPS.map((op) => ({ op, n: N[op], on: ops.includes(op) })),
    kinds: KINDS.map((kind, i) => ({ kind, n: i, on: kinds.includes(kind) })),
    adv: ["fresh_never", "maybe_gone", "direction_unknown", "height_unknown", "ptz"].map((id) => ({
      id,
      group: "g",
      n: 3,
      on: (o.adv ?? []).includes(id),
    })),
    operatorQuery: "",
    operators: ["Ville A", "Société B", "Ville C"],
    operatorUnknown: false,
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

test("shapes: the boards' seven in their order, pressed restricts", () => {
  const tiles = kindTiles(view());
  assert.deepEqual(
    tiles.map((k) => k.id),
    ["fixed", "dome", "ptz", "multidome", "panorama", "alpr", "unknown"],
  );
  assert.ok(tiles.every((k) => !k.on));
  // none in view: out of reach, unless it is pressed (it can then be released)
  assert.equal(tiles.find((k) => k.id === "dome")?.off, true); // KINDS[0] counted 0
  assert.equal(kindTiles(view({ kinds: ["dome"] })).find((k) => k.id === "dome")?.off, false);
  assert.deepEqual(toggledKinds(view(), "fixed"), ["fixed"]);
  const two = view({ kinds: ["fixed", "dome"] });
  assert.deepEqual(
    kindTiles(two)
      .filter((k) => k.on)
      .map((k) => k.id),
    ["fixed", "dome"],
  );
  assert.deepEqual(toggledKinds(two, "dome"), ["fixed"]);
});

test("an unread count is no number, never 0, and puts nothing out of reach", () => {
  const v = view();
  const unread: FilterView = {
    ...v,
    counted: "wait",
    ops: v.ops.map((o) => ({ ...o, n: null })),
    kinds: v.kinds.map((k) => ({ ...k, n: null })),
    adv: v.adv.map((r) => ({ ...r, n: null })),
    shown: null,
    total: null,
  };
  for (const list of [whoChips(unread), kindTiles(unread), remainChips(unread)])
    assert.ok(list.every((c) => c.n === null && !c.off));
  assert.equal(hiddenCount(unread), null);
});

test("what the map shows of the choices is said below the street level", () => {
  const v = { ...view({ street: false }), active: 1, areas: false } as FilterView;
  // a sentence before any choice too: the first one moves nothing under the finger
  assert.equal(mapNote({ ...v, active: 0 }, true), "ahead");
  assert.equal(mapNote({ ...v, shown: 0 }, true), "ahead");
  assert.equal(mapNote({ ...v, street: true }, false), null);
  assert.equal(mapNote({ ...v, street: true, active: 0 }, false), null);
  // « publiques » alone: the areas' own shares, then dots like any choice
  assert.equal(mapNote({ ...v, areas: true }, true), "areas");
  assert.equal(mapNote({ ...v, areas: true, streets: "kept" }, false), "dots");
  assert.equal(mapNote({ ...v, streets: "kept" }, true), "dots_streets");
  assert.equal(mapNote({ ...v, streets: "kept" }, false), "dots");
  assert.equal(mapNote({ ...v, streets: "zoom" }, false), "dots_streets");
  assert.equal(mapNote({ ...v, counted: "failed" }, true), "closer");
  assert.equal(mapNote({ ...v, mine: true, active: 2, counted: "zoom" }, true), "closer");
  assert.equal(mapNote({ ...v, mine: true, counted: "zoom", streets: "zoom" }, true), "dots_streets");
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
  // what no chip shows pressed is counted as well: one of the two classes of « privées », the
  // doorbells, the cameras verified gone (?qui=pri, ?forme=doorbell, ?f=gone)
  const none = view({ ops: ["pri"] });
  assert.ok(whoChips(none).every((c) => !c.on));
  assert.equal(pressedCount(none), 1);
  assert.equal(pressedCount(view({ ops: ["pri", "unk"] })), 2);
  assert.equal(pressedCount(view({ ops: ["pub", "pro", "pri"] })), 2);
  assert.equal(pressedCount(view({ kinds: ["doorbell"] })), 1);
  assert.equal(pressedCount(view({ kinds: ["fixed", "doorbell"] })), 2);
  assert.equal(pressedCount({ ...view(), active: 1 }), 1);
  assert.equal(hiddenCount(view()), 6);
  assert.equal(operatorExamples(view()), "Ville A, Société B");
});

test("a handful of cameras is drawn larger over a city, no larger among the streets", () => {
  const at = (count: number, zoom: number) => {
    const e = dotRadius(count) as unknown as number[];
    return e[e.indexOf(zoom, 3) + 1];
  };
  assert.ok(at(72, 11) > at(3000, 11) && at(3000, 11) > at(27_000, 11));
  assert.equal(at(72, 13), at(27_000, 13));
});
