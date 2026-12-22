// The account page's commune « in 3D » without DOM (plan.ts, outlines.ts): the projection in the
// plan's square, the outline rebuilt from the file's shared arcs, the pins apart or gathered.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { InvCamera } from "../src/go/compte/model.ts";
import { drawn, groundName, type Outlines } from "../src/go/compte/outlines.ts";
import {
  apart,
  type Bounds,
  boundsAround,
  cameraPins,
  framePath,
  gather,
  type Pin,
  places,
  projector,
  sideFor,
  todoPins,
} from "../src/go/compte/plan.ts";

const BOX: Bounds = [2.2, 48.8, 2.4, 48.9];
const inv = (
  camera: string,
  code: string | null,
  at: [number, number] | null = null,
): InvCamera => ({
  camera,
  name: null,
  kind: "fixed",
  rarity: null,
  commune: code ? { code, name: `C${code}`, town: code, town_name: `C${code}` } : null,
  surveyed: { n: 1, of: 6 },
  created: false,
  at,
});

test("the projection keeps the bounds' proportions, centred, the longer side at 87 %", () => {
  const p = projector(BOX);
  assert.deepEqual(p(2.3, 48.85), [50, 50]);
  // 0.2° of longitude is wider than 0.1° of latitude at this latitude: the width rules.
  const [west] = p(2.2, 48.85);
  const [east] = p(2.4, 48.85);
  assert.ok(Math.abs(east - west - 87) < 0.1);
  const [, top] = p(2.3, 48.9);
  const [, bottom] = p(2.3, 48.8);
  assert.ok(bottom - top < 87 && bottom - top > 60);
  // The plane is a square: a wide commune fills the width, a tall one the height.
  const wide = projector([0, 45, 1, 45.01]);
  assert.ok(Math.abs(wide(1, 45)[0] - wide(0, 45)[0] - 87) < 0.1);
  const tall = projector([0, 45, 0.01, 46]);
  assert.ok(Math.abs(tall(0, 46)[1] - tall(0, 45)[1] + 87) < 0.1);
});

test("the plane's side: the board's column gives 580, the phone's block 348", () => {
  assert.equal(sideFor(648, 860), 580);
  assert.equal(sideFor(390, 420), 348);
  assert.ok(sideFor(260, 300) >= 240);
  assert.ok(sideFor(1128, 1040) > 580);
});

test("no outline: the frame has the bounds' proportions", () => {
  const d = framePath([2.2, 48.8, 2.4, 48.81]);
  const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  assert.equal(nums.length, 8);
  const w = Math.abs(nums[2] - nums[0]);
  const h = Math.abs(nums[5] - nums[1]);
  assert.ok(w > h * 5);
});

// Two communes side by side (1° squares near the equator, three points on their shared border),
// a third far away: lacarte_jeu/outlines.py's file, scale 10.
const FILE: Outlines = {
  scale: 10,
  arcs: [
    // the shared border, going north, with a bend
    [10, 0, 1, 5, -1, 5],
    // the west one's own side: from its top right corner around to its bottom right one
    [10, 10, -10, 0, 0, -10, 10, 0],
    // the east one's own side: from the bottom left corner around to its top left one
    [10, 0, 10, 0, 0, 10, -10, 0],
    [500, 0, 10, 0, 0, 10, -10, -10],
  ],
  communes: {
    "01001": ["Ouest", 5, 5, [[0, 1]]],
    "01002": ["Est", 15, 5, [[2, ~0]]],
    "01003": ["Loin", 505, 5, [[3]]],
  },
};

test("a commune's outline is rebuilt from the arcs it shares, its neighbours around it", () => {
  const w = drawn(FILE, "01001");
  assert.ok(w);
  assert.deepEqual(
    w.bounds.map((x) => Math.round(x * 100) / 100),
    [0, 0, 1.1, 1],
  );
  // Six points (the closing one dropped), one closed path.
  assert.match(w.outline, /^M[\d.,-]+(L[\d.,-]+){4}Z$/);
  assert.equal(w.around.length, 1);
  assert.equal(w.around[0].label?.text, "Est");
  // The shared border is the same points on both sides.
  const pts = (d: string) => d.slice(1, -1).split("L");
  const e = pts(w.around[0].d);
  assert.equal(pts(w.outline).filter((p) => e.includes(p)).length, 3);
  assert.equal(drawn(FILE, "99999"), null);
});

test("a name on the ground: an arrondissement by its number, a long one smaller or none", () => {
  assert.equal(groundName("69382", "Lyon 2e Arrondissement"), "2e");
  assert.equal(groundName("25056", "Besançon"), "Besançon");
  const long = structuredClone(FILE);
  long.communes["01001"][0] = "Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson";
  long.communes["01002"][0] = "Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson";
  const got = drawn(long, "01001");
  assert.ok(got?.label && got.label.size < 6);
  assert.equal(got?.around[0].label, null);
});

test("communes, most cameras first; each with its cameras of the list", () => {
  const list = [inv("a", "2"), inv("b", "1"), inv("c", "2"), inv("d", null), inv("e", "1")];
  const got = places(
    [
      { code: "1", name: "Un", cameras: 2 },
      { code: "2", name: "Deux", cameras: 5 },
    ],
    list,
  );
  assert.deepEqual(
    got.map((p) => [p.code, p.items.map((i) => i.id)]),
    [
      ["2", ["a", "c"]],
      ["1", ["b", "e"]],
    ],
  );
  // A commune only the page names is added, at the count the page shows.
  const more = places([], [inv("a", "9"), inv("b", "9")]);
  assert.deepEqual([more[0].code, more[0].cameras], ["9", 2]);
  assert.deepEqual(places([], []), []);
});

test("a pin where its camera stands; none for a camera without a position", () => {
  const at = (p: [number, number] | null) =>
    cameraPins(places([], [inv("a", "1", p), inv("b", "1")])[0], BOX);
  const pins = at([2.3, 48.85]);
  assert.equal(pins.length, 1);
  assert.deepEqual([pins[0].id, pins[0].x, pins[0].y], ["a", 50, 50]);
  // Kept inside the plane.
  assert.equal(at([9, 9])[0].x, 98);
});

test("what is to do nearby keeps its letters, only inside the commune drawn", () => {
  const rows = [
    { id: "x", kind: "dome", lngLat: [2.25, 48.85] as [number, number], letter: "A" },
    { id: "y", kind: "fixed", lngLat: [3, 49] as [number, number], letter: "B" },
  ];
  const pins = todoPins(rows, BOX);
  assert.deepEqual(
    pins.map((p) => p.letter),
    ["A"],
  );
});

test("pins closer than a pin's side at the worst of the turn are one; the others stand", () => {
  const pin = (id: string, x: number, y: number): Pin => ({
    id,
    kind: "fixed",
    name: null,
    created: false,
    letter: null,
    x,
    y,
  });
  const got = gather([pin("a", 50, 50), pin("b", 51, 50), pin("c", 52, 50), pin("d", 80, 50)], 10);
  assert.deepEqual(
    got.map((g) => g.pins.map((p) => p.id).sort()),
    [["a", "b", "c"], ["d"]],
  );
  assert.ok(Math.abs(got[0].x - 51) < 0.1);
  // Two stands never closer than the gap, whatever the pins.
  const many = Array.from({ length: 60 }, (_, i) => pin(`p${i}`, (i * 37) % 100, (i * 61) % 100));
  const gap = apart(44, 348);
  const stands = gather(many, gap);
  assert.equal(stands.reduce((n, g) => n + g.pins.length, 0), 60);
  for (const a of stands)
    for (const b of stands)
      if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= gap, "too close");
  // On the phone's smaller plane, a pin needs more of it.
  assert.ok(apart(44, 348) > apart(38, 580));
  // The tilt squashes the depth: that far apart, one behind the other shows whole.
  assert.ok((apart(38, 580) / 100) * 580 * Math.cos((58 * Math.PI) / 180) * 0.87 >= 38 - 1e-6);
});

test("bounds drawn around points, never thinner than a few hundred metres", () => {
  assert.equal(boundsAround([]), null);
  const b = boundsAround([[2.3, 48.85]]) as Bounds;
  assert.ok(b[2] - b[0] >= 0.006 && b[3] - b[1] >= 0.004);
});
