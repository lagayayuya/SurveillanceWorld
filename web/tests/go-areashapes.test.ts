// The names of the areas around an open commune and the outer edge of a city of arrondissements
// (src/go/commune/areashapes.ts): where each name goes in the part of the map left free.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  outerEdge,
  type Placed,
  type Point,
  placeNames,
  type Rings,
  type Shape,
  type Town,
  within,
  wraps,
} from "../src/go/commune/areashapes.ts";

const rect = (l: number, t: number, r: number, b: number): Rings => [
  [
    [l, t],
    [r, t],
    [r, b],
    [l, b],
    [l, t],
  ],
];
const area = (code: string, name: string, ...polygons: Rings[]): Shape => ({ code, name, polygons });
/** 7 px a sign, 16 px a line. */
const size = (lines: readonly string[]): [number, number] => [
  7 * Math.max(...lines.map((l) => l.length)),
  16 * lines.length,
];
const FREE = { left: 0, top: 40, right: 900, bottom: 840 };
const boxOf = ({ text, at: [x, y] }: Placed) => {
  const [w, h] = size(text.split("\n"));
  return { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 };
};
const meet = (a: ReturnType<typeof boxOf>, b: typeof a) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test("a name is cut at its spaces and after its hyphens, as evenly as it goes", () => {
  assert.deepEqual(wraps("Bron"), [["Bron"]]);
  assert.deepEqual(wraps("Lyon 3e"), [["Lyon 3e"], ["Lyon", "3e"]]);
  assert.deepEqual(wraps("Saint-Maur-des-Fossés").slice(1), [
    ["Saint-Maur-", "des-Fossés"],
    ["Saint-", "Maur-des-", "Fossés"],
  ]);
});

test("each neighbour is named in the part of it in view, clear of the boxes, its town out of view", () => {
  const open = area("O", "Bron", rect(300, 200, 600, 600));
  const shapes = [
    open,
    // Its town far off the screen, on the left; the legend over most of what is seen of it.
    area("A", "Villeurbanne", rect(-800, 0, 300, 900)),
    area("B", "Vénissieux", rect(300, 600, 900, 1400)),
    area("C", "Chassieu", rect(600, 0, 1200, 600)),
  ];
  const towns: Town[] = [
    { name: "Villeurbanne", at: [-400, 300], rank: 9 },
    { name: "Vénissieux", at: [600, 1200], rank: 8 },
    // A larger village of the same commune: not its town.
    { name: "Le Bourg", at: [800, 500], rank: 7 },
    { name: "Chassieu", at: [700, 300], rank: 5 },
  ];
  const boxes = [
    { left: 20, top: 640, right: 420, bottom: 830 },
    { left: 700, top: 700, right: 890, bottom: 830 },
  ];
  const placed = placeNames(shapes, towns, FREE, boxes, size, new Set(["O"]));
  assert.deepEqual(placed.map((p) => p.code).sort(), ["A", "B", "C"], "one name each, not the open one");
  for (const p of placed) {
    const b = boxOf(p);
    assert.ok(b.left >= 0 && b.right <= 900 && b.top >= 40 && b.bottom <= 840, `${p.code} in view`);
    for (const o of boxes) assert.ok(!meet(b, o), `${p.code} clear of the boxes`);
    const shape = shapes.find((s) => s.code === p.code) as Shape;
    for (const [x, y] of [
      [b.left, b.top],
      [b.right, b.bottom],
    ])
      assert.ok(within(shape.polygons, x, y), `${p.code} in its own part`);
  }
  // The town in view and clear: there, within a cell of it.
  const c = placed.find((p) => p.code === "C") as Placed;
  assert.ok(Math.hypot(c.at[0] - 700, c.at[1] - 300) < 9, String(c.at));
});

test("a strip too narrow for its name has it across its edge, a scrap has none", () => {
  const shapes = [
    area("O", "Bron", rect(100, 40, 900, 840)),
    area("S", "Saint-Symphorien", rect(0, 40, 60, 840)),
    area("T", "Tassin", rect(60, 40, 84, 70)),
  ];
  const placed = placeNames(shapes, [], FREE, [], size, new Set(["O"]));
  assert.deepEqual(placed.map((p) => p.code), ["S"]);
  assert.ok(boxOf(placed[0]).left >= 0);
});

test("a small one is named at its town where there is room, the largest town first", () => {
  const shapes = [
    area("V", "Villeneuve", rect(200, 200, 230, 230)),
    area("W", "Wissembourg", rect(230, 200, 260, 230)),
  ];
  const towns: Town[] = [
    { name: "Villeneuve", at: [215, 215], rank: 3 },
    { name: "Wissembourg", at: [245, 215], rank: 8 },
  ];
  assert.deepEqual(placeNames(shapes, towns, FREE, [], size).map((p) => p.code), ["W"]);
});

test("a name stays where it was as long as it fits there", () => {
  const shapes = [area("A", "Bron", rect(0, 40, 900, 840))];
  const at: Point = [203, 302];
  const [p] = placeNames(shapes, [], FREE, [], size, new Set(), new Map([["A", at]]));
  assert.ok(Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) < 6, String(p.at));
  const [q] = placeNames(shapes, [], FREE, [], size, new Set(), new Map([["A", [895, 300]]]));
  assert.ok(q.at[0] < 880);
});

test("a city's outer edge: not the arrondissements' common sides, nor the tiles' cuts", () => {
  // Two arrondissements, the second in two tiles whose pieces overlap; their common side has a
  // corner more on one of them.
  const first: Rings = [
    [
      [0, 0],
      [10, 0],
      [10, 4],
      [10, 10],
      [0, 10],
      [0, 0],
    ],
  ];
  const edge = outerEdge([first, rect(10, 0, 21, 10), rect(19, 0, 30, 10)], 0.5);
  for (const [a, b] of edge) {
    const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    assert.ok(x === 0 || x === 30 || y === 0 || y === 10, `inside: ${a} – ${b}`);
  }
  assert.ok(edge.length >= 6);
});
