// The account page's commune « in 3D » without DOM (plan.ts, outlines.ts): the projection in the
// plan's square, the outline rebuilt from the file's shared arcs, the pins apart or gathered.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { InvCamera } from "../src/go/compte/model.ts";
import {
  clipLines,
  clipRing,
  drawn,
  type Ground,
  groundName,
  holds,
  names,
  type Outlines,
} from "../src/go/compte/outlines.ts";
import {
  apart,
  type Bounds,
  boundsAround,
  cameraPins,
  covers,
  EYE_REACH,
  framePath,
  gather,
  type Pin,
  places,
  projector,
  REACH,
  type Standing,
  seen,
  sideFor,
  sweep,
  whole,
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
  assert.deepEqual(
    w.next.map((g) => g.text),
    ["Est"],
  );
  // The shared border is the same points on both sides.
  const pts = (d: string) => d.slice(1, -1).split("L");
  const e = pts(w.around);
  assert.equal(w.borders, w.around);
  assert.equal(pts(w.outline).filter((p) => e.includes(p)).length, 3);
  assert.equal(drawn(FILE, "99999"), null);
});

test("a name on the ground: an arrondissement by its number, a long one smaller or none", () => {
  assert.equal(groundName("69382", "Lyon 2e Arrondissement"), "2e");
  assert.equal(groundName("25056", "Besançon"), "Besançon");
  const long = structuredClone(FILE);
  long.communes["01001"][0] = "Saint-Remy-en-Bouzemont-Isson";
  long.communes["01002"][0] = "Saint-Remy-en-Bouzemont-Isson";
  const got = names(drawn(long, "01001") as NonNullable<ReturnType<typeof drawn>>, [], 580);
  assert.ok(got.own && got.own.size < 6);
  assert.deepEqual(got.next, []);
});

test("the ground ends in front of the eye, its box's corners too, whatever stands around", () => {
  // Past it, Chromium paints the buttons under the plan beneath the ground (seen from a box of
  // 215 on: 215 × √2 = 304).
  assert.ok(REACH * Math.SQRT2 < EYE_REACH * 0.8, `${REACH} ${EYE_REACH}`);
  const wide = structuredClone(FILE);
  // The west commune among one of forty times its size.
  wide.arcs[2] = [10, 0, 400, -200, 0, 410, -400, -200];
  const d = drawn(wide, "01001");
  const all = [...(`${d?.around}${d?.borders}`.matchAll(/(-?[\d.]+),(-?[\d.]+)/g) ?? [])];
  assert.ok(all.length > 8);
  for (const [, x, y] of all)
    assert.ok(Math.hypot(Number(x) - 50, Number(y) - 50) <= REACH + 0.01, `${x},${y}`);
});

test("a shape cut at the ground's end keeps what is inside; no line along the cut", () => {
  const square: [number, number][] = [
    [50, 50],
    [900, 50],
    [900, 60],
    [50, 60],
  ];
  const cut = clipRing(square);
  assert.ok(cut.every(([x, y]) => Math.hypot(x - 50, y - 50) <= REACH));
  assert.ok(Math.max(...cut.map((p) => p[0])) > 50 + REACH * 0.99);
  const lines = clipLines(square);
  // Three sides are left (the far one is gone): never two points of the cut in a row.
  const end = ([x, y]: [number, number]) => Math.hypot(x - 50, y - 50) > REACH * 0.99;
  for (const l of lines) for (let i = 1; i < l.length; i++) assert.ok(!(end(l[i]) && end(l[i - 1])));
  assert.equal(lines.flat().filter(end).length, 2);
  // All inside: as it is; all outside: nothing.
  const near = square.map(([x, y]): [number, number] => [x > 100 ? 90 : x, y]);
  assert.equal(clipRing(near), near);
  assert.deepEqual(clipRing(square.map(([x, y]) => [x + 900, y])), []);
  assert.deepEqual(clipLines(square.map(([x, y]) => [x + 900, y])), []);
});

const PIN_AT = (x: number, y: number): Standing => ({
  x,
  y,
  left: 19,
  right: 28,
  low: 26,
  top: 73,
});

test("names: inside their commune, none on another, as far as can be from the pins", () => {
  const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const at = (text: string, r: [number, number][], x: number, y: number): Ground => ({
    text,
    at: [x, y],
    rings: [r],
  });
  const place = (own: Ground, next: Ground[], standing: Standing[] = []) =>
    names({ bounds: BOX, outline: "", around: "", borders: "", own, next }, standing, 580);
  const own = at("Besançon", box(10, 10, 90, 90), 50, 50);
  // Alone: at its own point, at its size.
  const alone = place(own, []).own;
  assert.deepEqual([alone?.x, alone?.y, alone?.size], [50, 50, 6.06]);
  // A pin on it: beside, where the pin never comes over it.
  const pin = PIN_AT(50, 50);
  const aside = place(own, [], [pin]).own;
  assert.ok(aside);
  for (let a = 0; a < 360; a += 5)
    assert.ok(!covers(pin, aside.box, (a * Math.PI) / 180, 580), `${a}`);
  // A pin at every corner: the name still in its commune, off their feet.
  const corners = [PIN_AT(20, 20), PIN_AT(80, 20), PIN_AT(80, 80), PIN_AT(20, 80)];
  const among = place(own, [], corners).own;
  assert.ok(among && holds(own.rings, among.box));
  // Neighbours: one too narrow for its name has none, even where its box is wide enough.
  const slope = at(
    "Montfaucon",
    [
      [100, 10],
      [122, 10],
      [100, 26],
    ],
    106,
    14,
  );
  const roomy = at("Thise", box(92, 40, 120, 60), 106, 50);
  assert.deepEqual(
    place(own, [slope, roomy]).next.map((l) => l.text),
    ["Thise"],
  );
  // Two names never meet, whatever the communes.
  const twice = place(own, [roomy, at("Chalèze", box(92, 40, 120, 60), 106, 50)]).next;
  assert.equal(twice.length, 2);
  assert.ok(twice[0].box[3] <= twice[1].box[1] || twice[1].box[3] <= twice[0].box[1]);
  assert.ok(holds(roomy.rings, [100, 45, 110, 55]));
  assert.ok(!holds(roomy.rings, [85, 45, 100, 55]));
  assert.ok(!holds(roomy.rings, [200, 45, 210, 55]));
});

test("a pin hides the ground behind it on the screen, and only that, as the plan turns", () => {
  const side = 580;
  const pin = PIN_AT(50, 50);
  // North is up at 0°: what the pin hides is behind it, north; turned half round, south.
  const north: [number, number, number, number] = [47, 32, 53, 36];
  const south: [number, number, number, number] = [47, 64, 53, 68];
  assert.ok(covers(pin, north, 0, side) && !covers(pin, south, 0, side));
  assert.ok(covers(pin, south, Math.PI, side) && !covers(pin, north, Math.PI, side));
  assert.ok(!covers(pin, north, Math.PI / 2, side));
  // Its stem hides what is just behind its foot, not beside it.
  assert.ok(covers(pin, [48, 44, 52, 48], 0, side));
  assert.ok(!covers(pin, [53, 44, 60, 48], 0, side));
  // Out of its reach, never.
  const r = sweep(pin, side);
  for (let a = 0; a < 2 * Math.PI; a += 0.1)
    assert.ok(!covers(pin, [50 + r * 1.3, 48, 60 + r * 1.3, 52], a, side));
  // The middle does not move; what is nearer is larger.
  assert.deepEqual(seen(50, 50, 1, side), [0, 0, 1]);
  assert.ok(seen(50, 90, 0, side)[2] > 1 && seen(50, 10, 0, side)[2] < 1);
});

test("a name shows whole or not: cut by the plan's edge or under a button, it does not", () => {
  const [side, frame] = [580, [-200, -250, 200, 200] as const];
  const name = [30, 47, 70, 53] as const;
  assert.ok(whole(name, 0, side, frame, []));
  // Turned, it still holds; further on the ground, the edge cuts it.
  assert.ok(whole(name, Math.PI / 2, side, frame, []));
  assert.ok(!whole([70, 47, 110, 53], 0, side, frame, []));
  assert.ok(whole([70, 47, 110, 53], Math.PI, side, [-400, -250, 200, 200], []));
  // A button over a corner of it is enough; beside it, none.
  assert.ok(!whole(name, 0, side, frame, [[100, 5, 180, 40]]));
  assert.ok(whole(name, 0, side, frame, [[100, 60, 180, 100]]));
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
