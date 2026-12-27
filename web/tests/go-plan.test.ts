// The account's plan without DOM (plan.ts, outlines.ts): the towns and their cameras, the ground of
// a town of several arrondissements, the tilted view's arithmetic, whose turn a wheel is.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { InvCamera } from "../src/go/compte/model.ts";
import { drawn, groundName, type Outlines } from "../src/go/compte/outlines.ts";
import {
  boundsAround,
  cameraPins,
  fits,
  gather,
  held,
  lngLat,
  places,
  type Pin,
  seen,
  sideFor,
  todoPins,
  Wheel,
  wholeZoom,
  world,
} from "../src/go/compte/plan.ts";

const inv = (
  camera: string,
  [code, name]: [string, string],
  [town, townName]: [string, string],
  at: [number, number] | null = null,
): InvCamera => ({
  camera,
  name: null,
  kind: "fixed",
  rarity: null,
  commune: { code, name, town, town_name: townName },
  surveyed: { n: 1, of: 6 },
  created: false,
  at,
});
const PARIS: [string, string] = ["75056", "Paris"];

test("a town of arrondissements is one place, its cameras of every arrondissement in it", () => {
  const got = places(
    [
      { code: "25056", name: "Besançon", cameras: 4 },
      { code: "75056", name: "Paris", cameras: 30 },
    ],
    [
      inv("n1", ["75104", "Paris 4e Arrondissement"], PARIS, [2.35, 48.85]),
      inv("n2", ["75118", "Paris 18e Arrondissement"], PARIS, [2.34, 48.89]),
      inv("n3", ["25056", "Besançon"], ["25056", "Besançon"]),
    ],
  );
  assert.deepEqual(
    got.map((p) => [p.code, p.name, p.cameras, p.items.map((c) => c.id)]),
    [
      ["75056", "Paris", 30, ["n1", "n2"]],
      ["25056", "Besançon", 4, ["n3"]],
    ],
  );
});

test("the towns: most cameras first, then by name", () => {
  const got = places(
    [
      { code: "69123", name: "Lyon", cameras: 2 },
      { code: "27229", name: "Évreux", cameras: 5 },
      { code: "13055", name: "Marseille", cameras: 5 },
      { code: "21231", name: "Dijon", cameras: 5 },
    ],
    [],
  );
  assert.deepEqual(
    got.map((p) => p.name),
    ["Dijon", "Évreux", "Marseille", "Lyon"],
  );
});

test("a camera of a town the figures do not name yet adds it; one without a commune, nothing", () => {
  const lost = { ...inv("n9", PARIS, PARIS), commune: null };
  const got = places([], [inv("n1", ["75104", "Paris 4e"], PARIS), lost]);
  assert.deepEqual(
    got.map((p) => [p.code, p.cameras]),
    [["75056", 1]],
  );
});

// Two arrondissements of Paris side by side, a commune to their east: the first two share arc 0,
// the second and the commune arc 3.
const FILE: Outlines = {
  scale: 10,
  arcs: [
    [10, 0, 0, 10],
    [10, 10, -10, 0, 0, -10, 10, 0],
    [10, 0, 10, 0],
    [20, 0, 0, 10],
    [20, 10, -10, 0],
    [20, 0, 10, 0, 0, 10, -10, 0],
  ],
  communes: {
    "75101": ["Paris 1er Arrondissement", 5, 5, [[0, 1]]],
    "75102": ["Paris 2e Arrondissement", 15, 5, [[2, 3, 4, ~0]]],
    "93001": ["Aubervilliers", 25, 5, [[5, ~3]]],
  },
};

test("a town drawn from its arrondissements: one edge around, thin lines between them", () => {
  const d = drawn(FILE, "75056");
  assert.ok(d);
  assert.deepEqual(d.bounds, [0, 0, 2, 1]);
  const of = (kind: string) => d.lines.features.filter((f) => f.properties?.kind === kind);
  // Between the two arrondissements: arc 0 alone; the commune's own side is a border.
  assert.equal(of("in").length, 1);
  assert.equal(of("edge").length, 4);
  assert.equal(of("border").length, 1);
  assert.deepEqual(
    d.areas.features.map((f) => f.properties?.own),
    [true, true, false],
  );
  assert.deepEqual(
    d.labels.map((l) => [l.text, l.own]),
    [
      ["1er", true],
      ["2e", true],
      ["Aubervilliers", false],
    ],
  );
});

test("a commune alone: its own edge, no line inside; one the file does not hold: nothing", () => {
  const d = drawn(FILE, "93001");
  assert.ok(d);
  assert.equal(d.lines.features.filter((f) => f.properties?.kind === "in").length, 0);
  assert.equal(d.lines.features.filter((f) => f.properties?.kind === "edge").length, 2);
  assert.equal(drawn(FILE, "99999"), null);
});

test("an enclave is a hole in its commune's ground, an exclave a ground of its own", () => {
  const square = (x: number, y: number, side: number) => [x, y, side, 0, 0, side, -side, 0, 0, -side];
  const d = drawn(
    {
      scale: 1,
      arcs: [square(0, 0, 10), square(4, 4, 2), square(20, 0, 3)],
      communes: { "01001": ["Une", 1, 1, [[0], [1], [2]]] },
    },
    "01001",
  );
  const g = d?.areas.features[0].geometry as GeoJSON.MultiPolygon;
  assert.deepEqual(
    g.coordinates.map((p) => p.map((r) => r[0])),
    [
      [
        [0, 0],
        [4, 4],
      ],
      [[20, 0]],
    ],
  );
});

test("a name on the ground: an arrondissement by its number", () => {
  assert.equal(groundName("69382", "Lyon 2e Arrondissement"), "2e");
  assert.equal(groundName("25056", "Besançon"), "Besançon");
});

test("a name is written where its commune holds it", () => {
  const d = drawn(FILE, "75056");
  const l = d?.labels[0];
  assert.ok(l);
  assert.equal(fits(l, 40, 0), false);
  assert.equal(fits(l, 40, 14), true);
});

test("the plane's side: the board's column gives 580, the phone's block 348", () => {
  assert.equal(sideFor(648, 860), 580);
  assert.equal(sideFor(390, 420), 348);
  assert.ok(sideFor(260, 300) >= 240);
  assert.ok(sideFor(1128, 1040) > 580);
});

test("the whole town: its longer side takes 87 % of the plane, whatever its shape", () => {
  for (const b of [
    [2.2, 48.8, 2.4, 48.9],
    [2.2, 48.8, 2.21, 48.9],
  ] as const) {
    const z = wholeZoom([...b], 580);
    const [x0, y0] = world([b[0], b[3]]);
    const [x1, y1] = world([b[2], b[1]]);
    const px = Math.max(x1 - x0, y1 - y0) * 512 * 2 ** z;
    assert.ok(Math.abs(px - 0.87 * 580) < 0.01, String(px));
  }
});

test("lon, lat to the world's square and back", () => {
  const [lng, lat] = lngLat(world([2.35, 48.85]));
  assert.ok(Math.abs(lng - 2.35) < 1e-9 && Math.abs(lat - 48.85) < 1e-9);
});

test("the view stays over the town: in its middle when it is whole, up to its edges closer", () => {
  const b: [number, number, number, number] = [2, 48, 3, 49];
  const [mx, my] = world([2, 49]).map((v, i) => (v + world([3, 48])[i]) / 2);
  const far = held([2.9, 48.9], 9, 10, 20, b);
  assert.equal(far.zoom, 10);
  assert.ok(Math.abs(world(far.center)[0] - mx) < 1e-9 && Math.abs(world(far.center)[1] - my) < 1e-9);
  const near = held([5, 48.5], 18, 10, 20, b);
  assert.ok(near.center[0] > 2.98 && near.center[0] <= 3);
  assert.deepEqual(held([2.4, 48.6], 18, 10, 20, b), { center: [2.4, 48.6], zoom: 18 });
  assert.equal(held([2.4, 48.6], 25, 10, 20, b).zoom, 20);
});

const pin = (id: string, lon: number, letter: string | null = null): Pin => ({
  id,
  kind: "fixed",
  name: null,
  letter,
  at: world([lon, 48.85]),
});

test("pins too close to be told apart are one; closer to the ground, they part", () => {
  const pins = [pin("a", 2.35), pin("b", 2.3501), pin("c", 2.37)];
  assert.deepEqual(
    gather(pins, 95, 11).map((s) => s.pins.map((p) => p.id)),
    [["a", "b", "c"]],
  );
  assert.deepEqual(
    gather(pins, 95, 14).map((s) => s.pins.map((p) => p.id).sort()),
    [["a", "b"], ["c"]],
  );
  assert.equal(gather(pins, 95, 20).length, 3);
});

test("a group stands at one of its cameras, and takes no pin for being near one it took", () => {
  // A row of pins, each 40 px from the next: the middle one takes its two neighbours only.
  const px = (n: number) => world([2.35, 48.85])[0] + n / (512 * 2 ** 11);
  const row = [0, 40, 80, 120, 160, 200].map((x, i) => ({
    ...pin(`n${i}`, 2.35),
    at: [px(x), 0.34] as [number, number],
  }));
  const all = gather(row, 50, 11);
  assert.deepEqual(
    all.map((s) => s.pins.map((p) => p.id)),
    [
      ["n1", "n0", "n2"],
      ["n4", "n3", "n5"],
    ],
  );
  for (const s of all) assert.deepEqual(s.at, s.pins[0].at);
});

test("two cameras at the same spot stay one, however close one looks", () => {
  assert.equal(gather([pin("a", 2.35), pin("b", 2.35)], 95, 20).length, 1);
});

test("a camera without a position has no pin; what is to do, only over the town", () => {
  const [p] = places(
    [],
    [inv("n1", ["75104", "Paris 4e"], PARIS, [2.35, 48.85]), inv("n2", ["75104", "Paris 4e"], PARIS)],
  );
  assert.deepEqual(
    cameraPins(p).map((x) => x.id),
    ["n1"],
  );
  const rows = [
    { id: "n5", kind: "dome", lngLat: [2.3, 48.85] as [number, number], letter: "A" },
    { id: "n6", kind: "dome", lngLat: [5, 48.85] as [number, number], letter: "B" },
  ];
  assert.deepEqual(
    todoPins(rows, [2.2, 48.8, 2.4, 48.9]).map((x) => [x.id, x.letter]),
    [["n5", "A"]],
  );
});

test("the ground as the eye has it: nearer is lower and larger; behind the eye, nothing", () => {
  const near = seen(0, 100, 0, 1500);
  const far = seen(0, -100, 0, 1500);
  assert.ok(near && far);
  assert.ok(near[1] > 0 && far[1] < 0 && near[2] > 1 && far[2] < 1);
  // A quarter of a turn takes the east to the front.
  const east = seen(100, 0, Math.PI / 2, 1500);
  assert.ok(east && Math.abs(east[0]) < 1e-9 && east[1] > 0);
  assert.equal(seen(0, 5000, 0, 1500), null);
});

test("bounds drawn around points, never thinner than a few hundred metres", () => {
  assert.equal(boundsAround([]), null);
  const b = boundsAround([[2.35, 48.85]]);
  assert.ok(b && b[2] - b[0] >= 0.006 && b[3] - b[1] >= 0.004);
});

test("a wheel begun over the page scrolls it to its end, over the plan too", () => {
  const w = new Wheel();
  w.outside(0);
  assert.equal(w.turn(100, 1, true), "page");
  assert.equal(w.turn(200, 1, true), "page");
  // At rest, then turned again over the plan: the plan's.
  assert.equal(w.turn(900, 1, true), "map");
});

test("nothing left to zoom: the page scrolls; a zoom come to its end keeps its wheel", () => {
  const w = new Wheel();
  assert.equal(w.turn(0, 1, false), "page");
  assert.equal(w.turn(1000, -1, true), "map");
  assert.equal(w.turn(1100, -1, false), "map");
  assert.equal(w.turn(1200, -1, false), "map");
  assert.equal(w.turn(2000, -1, false), "page");
  // The other way at once: a turn of its own.
  assert.equal(w.turn(2050, 1, true), "map");
});
