// What the device reads of the basemap's buildings, and of a draft, to work out a field by itself
// (go/modifier/buildings.ts, viewshed.ts fieldCamera).
import assert from "node:assert/strict";
import { test } from "node:test";
import { PbfWriter } from "pbf";
import { gathered, read, tilesAround } from "../src/go/modifier/buildings.ts";
import { Draft } from "../src/go/modifier/draft.ts";
import { fieldCamera, planeAt } from "../src/go/modifier/viewshed.ts";
import type { Questions } from "../src/participate/questions.ts";

// rules/questions.yaml as a build's meta gives it (questions@6).
const QUESTIONS: Questions = {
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
const draft = (props: Record<string, unknown>, adding: string | null = null) =>
  new Draft({ id: "n1", lngLat: [2.35, 48.85], props }, QUESTIONS, adding);

type Shape = { kind: string; layer?: number; rings: [number, number][][] };

/** A vector tile of one layer, written as the Mapbox specification has it. */
function tile(name: string, shapes: Shape[]): ArrayBuffer {
  const out = new PbfWriter();
  const zig = (v: number) => (v < 0 ? -v * 2 - 1 : v * 2);
  out.writeMessage(
    3,
    (_: null, layer: PbfWriter) => {
      layer.writeVarintField(15, 2);
      layer.writeStringField(1, name);
      shapes.forEach((s, i) => {
        layer.writeMessage(
          2,
          (_: null, f: PbfWriter) => {
            f.writePackedVarint(2, [0, i * 2, 1, i * 2 + 1]);
            f.writeVarintField(3, 3);
            let [x, y] = [0, 0];
            const shape: number[] = [];
            for (const ring of s.rings) {
              ring.forEach(([a, b], n) => {
                if (n === 0) shape.push(9);
                if (n === 1) shape.push((ring.length - 1) * 8 + 2);
                shape.push(zig(a - x), zig(b - y));
                [x, y] = [a, b];
              });
              shape.push(15);
            }
            f.writePackedVarint(4, shape);
          },
          null,
        );
      });
      layer.writeStringField(3, "kind");
      layer.writeStringField(3, "layer");
      for (const s of shapes) {
        layer.writeMessage(4, (_: null, v: PbfWriter) => v.writeStringField(1, s.kind), null);
        layer.writeMessage(4, (_: null, v: PbfWriter) => v.writeSVarintField(6, s.layer ?? 0), null);
      }
      layer.writeVarintField(5, 4096);
    },
    null,
  );
  return out.finish().slice().buffer as ArrayBuffer;
}

const square = (x: number, y: number, a: number): [number, number][] => [
  [x, y],
  [x + a, y],
  [x + a, y + a],
  [x, y + a],
];

test("the buildings of a tile, their courts with them; nothing under the ground, nor a wall's line", () => {
  const court = square(110, 110, 20).reverse();
  const t = read(
    tile("buildings", [
      { kind: "building", rings: [square(100, 100, 50), court] },
      { kind: "building", rings: [square(300, 100, 50), square(400, 100, 50)] },
      { kind: "building", layer: -1, rings: [square(500, 100, 50)] },
      { kind: "address", rings: [square(600, 100, 50)] },
    ]),
  );
  assert.equal(t.extent, 4096);
  assert.deepEqual(
    t.buildings.map((b) => [b.box, b.rings.length]),
    [
      [[100, 100, 150, 150], 2],
      [[300, 100, 350, 150], 1],
      [[400, 100, 450, 150], 1],
    ],
  );
  assert.deepEqual(t.buildings[0].rings[0][4], [100, 100]);
  assert.deepEqual(read(tile("roads", [{ kind: "building", rings: [square(1, 1, 9)] }])).buildings, []);
});

test("the tiles within reach, the point's own first; its buildings in metres around it", () => {
  const [lon, lat, z] = [2.3522, 48.8566, 15];
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n);
  const around = tilesAround(lon, lat, z);
  assert.deepEqual(around[0], [x, y]);
  assert.equal(new Set(around.map(String)).size, around.length);
  assert.deepEqual(tilesAround(lon, lat, z, 1), [[x, y]]);
  // A square of 40 units whose corner is the point's: 40 units are 7.47 × cos(lat) m each side.
  const u = Math.round((((lon + 180) / 360) * n - x) * 4096);
  const v = Math.round((((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n - y) * 4096);
  const data = read(
    tile("buildings", [
      { kind: "building", rings: [square(u, v, 40)] },
      { kind: "building", rings: [square(u > 2048 ? u - 2000 : u + 2000, v, 40)] },
    ]),
  );
  const near = gathered([{ x, y, z, tile: data }], lon, lat, planeAt(lon, lat));
  assert.equal(near.length, 1);
  const [a, b] = near[0][0];
  const side = (40 * 40075016.686 * Math.cos(rad)) / n / 4096;
  assert.ok(Math.hypot(a[0], a[1]) < 0.3);
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - side) < 0.05);
});

test("a draft's camera, as the server would read it", () => {
  const dome = { k: "dome", o: "pub", d: -1 };
  assert.deepEqual(fieldCamera(draft(dome)), {
    kind: "dome",
    directions: [],
    mount: null,
    placed: false,
  });
  // The shape given takes the direction and the height with it.
  const d = draft({ k: "fixed", d: 90 });
  d.set("height", "first");
  d.set("tilt", "slight");
  d.changes.direction = 12;
  const cam = fieldCamera(d, { moved: true });
  assert.deepEqual(cam?.directions, [12]);
  assert.equal(cam?.mount?.height, QUESTIONS.height_m.first);
  assert.equal(cam?.placed, true);
  // The direction being aimed goes before the draft's.
  assert.deepEqual(fieldCamera(d, { direction: 200 })?.directions, [200]);
  // An all-around kind takes none.
  const all = draft({ k: "ptz", d: -1 });
  assert.deepEqual(fieldCamera(all, { direction: 200 })?.directions, []);
  // Several lenses: each its own.
  assert.deepEqual(fieldCamera(draft({ k: "fixed", ds: "10;190" }))?.directions, [10, 190]);
  // Indoors, the build draws none; a new camera is a kind not known, put where it is.
  assert.equal(fieldCamera(draft({ k: "dome", o: "pri" })), null);
  assert.deepEqual(fieldCamera(draft({ k: "unknown", o: "unk", d: -1 }, "u")), { kind: "unknown", directions: [], mount: null, placed: true });
});
