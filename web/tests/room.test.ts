// Where the camera held can be on the map (src/go/modifier/room.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearOf, drift, into, roomFor } from "../src/go/modifier/room.ts";

const reach = { over: 112, under: 14, side: 45 };
const room = roomFor({ left: 0, top: 48, right: 900, bottom: 850 }, reach);
// The map's zoom and « 3D », one block on its right.
const controls = { left: 850, top: 70, right: 894, bottom: 210 };

test("the camera is wholly in the free part of the map", () => {
  assert.deepEqual(room, { left: 45, right: 855, top: 160, bottom: 836 });
  assert.deepEqual(into({ x: 890, y: 20 }, room), { x: 855, y: 160 });
  assert.deepEqual(into({ x: 400, y: 400 }, room), { x: 400, y: 400 });
});

test("put clear of everything, it stays there; under a button, it takes the shortest way out", () => {
  assert.deepEqual(clearOf({ x: 400, y: 400 }, reach, room, [controls]), { x: 400, y: 400 });
  const out = clearOf({ x: 820, y: 260 }, reach, room, [controls]);
  assert.deepEqual(out, { x: 799, y: 260 });
  // Low on the block: under it is nearer than on its left.
  assert.deepEqual(clearOf({ x: 850, y: 320 }, reach, room, [controls]), { x: 850, y: 328 });
});

test("nowhere clear: the least covered place, in the room", () => {
  const all = { left: -100, top: -100, right: 2000, bottom: 2000 };
  assert.deepEqual(clearOf({ x: 400, y: 400 }, reach, room, [all]), { x: 400, y: 400 });
});

test("the map comes along under the hand near an edge, faster past it, never on its own", () => {
  const from = { x: 450, y: 450 };
  assert.deepEqual(drift({ x: 500, y: 300 }, from, room), [0, 0]);
  const near = drift({ x: 450, y: 170 }, from, room);
  const at = drift({ x: 450, y: 160 }, from, room);
  const past = drift({ x: 450, y: 60 }, from, room);
  assert.ok(near[1] < 0 && at[1] < near[1] && past[1] < at[1], `${near} ${at} ${past}`);
  assert.equal(past[1], -280);
  assert.ok(drift({ x: 890, y: 450 }, from, room)[0] > 0);
  // Taken up near the edge and not carried towards it.
  assert.deepEqual(drift({ x: 450, y: 165 }, { x: 450, y: 165 }, room), [0, 0]);
  assert.deepEqual(drift({ x: 450, y: 180 }, { x: 450, y: 165 }, room), [0, 0]);
});
