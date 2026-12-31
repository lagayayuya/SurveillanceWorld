// The field worked out on the device against the build's own: every frozen case of
// tests/fixtures/field-cases.json (written by tests/test_fields.py from camerafield.field, the
// buildings raw as the basemap draws them), what the two have in common of all they cover.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fieldAt, obstacles, planeAt } from "../src/go/modifier/viewshed.ts";
import { contains, type Poly, type XY } from "../src/participate/magnet.ts";

type Band = { lv: number; b: number; r: number; polygons: Poly[] };
type Case = {
  scene: string;
  kind: string;
  directions: number[];
  mount: [number, number] | null;
  at: XY;
  placed: boolean;
  origin: XY;
  inside: boolean;
  bands: Band[];
};
const data = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/field-cases.json", import.meta.url), "utf8"),
) as { scenes: Record<string, Poly[]>; cases: Record<string, Case> };

/** What two shapes share of what they cover together, point by point. */
function common(a: Poly[], b: Poly[]): number {
  const all = [...a, ...b].flat(2);
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const step = Math.max(x1 - x0, y1 - y0) / 150;
  let [both, any] = [0, 0];
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      const [i, j] = [a, b].map((s) => s.some((p) => contains(p, [x, y])));
      if (i && j) both++;
      if (i || j) any++;
    }
  return any ? both / any : 1;
}

for (const [name, c] of Object.entries(data.cases))
  test(name.replaceAll("_", " "), () => {
    const mount = c.mount && { height: c.mount[0], tilt: c.mount[1] };
    const f = fieldAt({ ...c, mount }, c.at, obstacles(data.scenes[c.scene]));
    assert.equal(f.inside, c.inside);
    assert.ok(Math.hypot(f.origin[0] - c.origin[0], f.origin[1] - c.origin[1]) < 0.02, `${f.origin}`);
    assert.deepEqual(
      f.bands.map((b) => [b.lv, b.b]).sort(),
      c.bands.map((b) => [b.lv, b.b]).sort(),
    );
    for (const want of c.bands) {
      const got = f.bands.find((b) => b.lv === want.lv && b.b === want.b) as Band;
      const share = common(got.polygons, want.polygons);
      assert.ok(share > 0.97, `level ${want.lv}, estimate ${want.b}: ${share.toFixed(3)} in common`);
      assert.ok(Math.abs(got.r - want.r) <= 1, `reach ${got.r}, ${want.r}`);
    }
  });

test("the plane is the server's, its axes with it", () => {
  // pyproj, EPSG:4326 to 2154, of a point of Strasbourg and of another 0.001° north of it.
  const { to, back } = planeAt(7.75, 48.58);
  const [x, y] = to(7.75, 48.581);
  assert.ok(Math.abs(x + 6.683) < 0.01 && Math.abs(y - 110.968) < 0.01, `${x} ${y}`);
  const [lon, lat] = back([x, y]);
  assert.ok(Math.abs(lon - 7.75) < 1e-9 && Math.abs(lat - 48.581) < 1e-9);
});
