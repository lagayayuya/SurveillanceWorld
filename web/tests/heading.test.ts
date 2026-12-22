import assert from "node:assert/strict";
import { test } from "node:test";
import { AHEAD_MS, type Frame, heading, recent } from "../src/heading.ts";

const PARIS = { lng: 2.35, lat: 48.86 };

test("a zoom in goes on at its speed, around the point that stays still", () => {
  // Two levels in 500 ms around the map's middle.
  const frames: Frame[] = [0, 50, 100].map((t) => ({ t, zoom: 10.5 + t * 0.004, ...PARIS }));
  const h = heading(frames, [1440, 900]);
  assert.ok(h);
  assert.ok(Math.abs(h.zoom - (10.9 + AHEAD_MS * 0.004)) < 1e-6, String(h.zoom));
  const [w, s, e, n] = h.view;
  assert.ok(Math.abs((w + e) / 2 - PARIS.lng) < 1e-6);
  assert.ok(s < PARIS.lat && n > PARIS.lat);
  // As wide as a map of that zoom.
  assert.ok(Math.abs(e - w - (1440 / (512 * 2 ** h.zoom)) * 360) < 1e-6);
});

test("around a cursor aside: the view goes to it", () => {
  // The point 0.1° east of the middle stays where it is on the screen.
  const at = PARIS.lng + 0.1;
  const frames: Frame[] = [0, 60, 120].map((t) => {
    const zoom = 10.5 + t * 0.004;
    return { t, zoom, lat: PARIS.lat, lng: at - 0.1 * 2 ** (10.5 - zoom) };
  });
  const h = heading(frames, [1440, 900]);
  assert.ok(h);
  const mid = (h.view[0] + h.view[2]) / 2;
  assert.ok(Math.abs(mid - (at - 0.1 * 2 ** (10.5 - h.zoom))) < 1e-6, String(mid));
});

test("a pan, a zoom out, a map at rest go nowhere", () => {
  const still = (dz: number): Frame[] =>
    [0, 60, 120].map((t) => ({ t, zoom: 12 + t * dz, lat: 48.86, lng: 2.35 + t * 1e-4 }));
  assert.equal(heading(still(0), [1440, 900]), null);
  assert.equal(heading(still(-0.004), [1440, 900]), null);
  assert.equal(heading([], [1440, 900]), null);
});

test("only the last frames count", () => {
  let frames: Frame[] = [];
  for (let t = 0; t <= 1000; t += 50) frames = recent(frames, { t, zoom: 10, ...PARIS });
  assert.ok(frames[0].t >= 850 && frames.at(-1)?.t === 1000);
});
