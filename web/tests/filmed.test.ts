// The streets a field films, cut on the page (src/go/filmed.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { filmedParts, type Pieces, type Ring } from "../src/go/filmed.ts";

const square = (x: number, y: number, r: number): Ring => [
  [x - r, y - r],
  [x + r, y - r],
  [x + r, y + r],
  [x - r, y + r],
  [x - r, y - r],
];
const round = (parts: number[][][]) =>
  parts.map((p) => p.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]));

test("a street is cut where it comes into the field and where it goes out", () => {
  assert.deepEqual(
    round(
      filmedParts(
        [
          [-10, 0],
          [10, 0],
        ],
        [[square(0, 0, 3)]],
      ),
    ),
    [
      [
        [-3, 0],
        [3, 0],
      ],
    ],
  );
});

test("a street wholly inside keeps its bends, one outside gives nothing", () => {
  const bend: [number, number][] = [
    [-1, -1],
    [0, 1],
    [2, 1],
  ];
  assert.deepEqual(filmedParts(bend, [[square(0, 0, 3)]]), [bend]);
  assert.deepEqual(filmedParts(bend, [[square(50, 0, 3)]]), []);
});

test("behind a wall (a hole, a notch) the street is not filmed", () => {
  const field: Pieces = [[square(0, 0, 5), square(0, 0, 1)]];
  assert.deepEqual(
    round(
      filmedParts(
        [
          [-9, 0],
          [9, 0],
        ],
        field,
      ),
    ),
    [
      [
        [-5, 0],
        [-1, 0],
      ],
      [
        [1, 0],
        [5, 0],
      ],
    ],
  );
});

test("a field cut in two by its tiles films the street once, through the seam", () => {
  const halves: Pieces = [
    [
      [
        [-5, -5],
        [0.2, -5],
        [0.2, 5],
        [-5, 5],
        [-5, -5],
      ],
    ],
    [
      [
        [-0.2, -5],
        [5, -5],
        [5, 5],
        [-0.2, 5],
        [-0.2, -5],
      ],
    ],
  ];
  const parts = filmedParts(
    [
      [-9, 1],
      [9, 1],
    ],
    halves,
  );
  assert.equal(parts.length, 1);
  assert.deepEqual(round([[parts[0][0], parts[0].at(-1) as [number, number]]]), [
    [
      [-5, 1],
      [5, 1],
    ],
  ]);
});
