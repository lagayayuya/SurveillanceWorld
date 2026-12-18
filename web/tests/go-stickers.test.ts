// Surveillance Go's stickers (src/go/stickers.ts): every camera kind of the map has one, drawn
// as SVG from the map's own drawing; their only colours are the map's names (theme/go/map.css,
// tokens.css), so that a sticker in a view follows the mode; the SVG records the canvas calls
// faithfully (a circle stays a circle, a rotation turns the points).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GO_FIELD_TILE, stickerShapes, SvgRecorder } from "../src/go/stickers.ts";

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
// icons.ts KINDS (icons.ts reads the page at load: its list is read from its text).
const KINDS = [
  ...(src("icons.ts").match(/export const KINDS = \[([\s\S]*?)\] as const/)?.[1] ?? "").matchAll(
    /"(\w+)"/g,
  ),
].map((m) => m[1]) as Parameters<typeof stickerShapes>[0][];
const DEFINED = new Set(
  [...(src("theme/go/map.css") + src("theme/go/tokens.css")).matchAll(/(--[\w-]+)\s*:/g)].map(
    (m) => m[1],
  ),
);

test("icons.ts names the eight kinds the map draws", () => {
  assert.deepEqual(KINDS, [
    "dome",
    "multidome",
    "fixed",
    "ptz",
    "panorama",
    "alpr",
    "doorbell",
    "unknown",
  ]);
});

/** A paint's colour is a name of the map (var(--…), defined for go), a mix of them toward the
 * ground, or the LAPI road's shadow pattern. */
function allowed(colour: string): boolean {
  if (colour === "url(#go-lapi-shadow)") return true;
  const names = [...colour.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
  const rest = colour
    .replace(/var\(--[\w-]+\)/g, "")
    .replace(/^color-mix\(in srgb,\s*\d+%,\s*\)$/, "");
  return names.length > 0 && rest === "" && names.every((n) => DEFINED.has(n));
}

for (const kind of KINDS)
  for (const variant of ["full", "gone"] as const)
    test(`the ${kind} sticker (${variant}): drawn, its colours the map's names only`, () => {
      const { box, shapes } = stickerShapes(kind, variant);
      assert.ok(shapes.length >= 3, "a shadow, an outline, a body at least");
      assert.equal(box, kind === "alpr" ? 100 : 92);
      const bad = shapes
        .flatMap((s) => [s.fill, s.stroke])
        .filter((c): c is string => c !== undefined && !allowed(c));
      assert.deepEqual(bad, []);
      for (const s of shapes) assert.match(s.d, /^M[-\d. MLAZ]+$/, "a plain SVG path");
    });

test("the recorder: a full circle as two arcs, a rotation and a scale applied", () => {
  const r = new SvgRecorder();
  r.translate(10, 10);
  r.scale(2, 2);
  r.beginPath();
  r.arc(0, 0, 5, 0, 2 * Math.PI);
  r.fillStyle = "var(--map-picto)";
  r.fill();
  assert.equal(r.shapes[0].d, "M20 10A10 10 0 0 1 0 10A10 10 0 0 1 20 10");
  r.rotate(Math.PI / 2);
  r.beginPath();
  r.moveTo(1, 0);
  r.lineTo(2, 0);
  r.strokeStyle = "var(--map-halo)";
  r.lineWidth = 1.5;
  r.stroke();
  assert.equal(r.shapes[1].d, "M10 12L10 14");
  assert.equal(r.shapes[1].width, 3);
});

test("the go fields' tile is a power of two (the style specification's patterns)", () => {
  assert.equal(Math.log2(GO_FIELD_TILE) % 1, 0);
});
