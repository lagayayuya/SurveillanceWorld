// The map taken along step after step is one movement (go/modifier/steps.ts).
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Steps } from "../src/go/modifier/steps.ts";

let now = 0;
mock.method(performance, "now", () => now);
/** MapLibre's camera, for what is asked of it: an ease shown at the next frame, linked by name. */
function fakeMap() {
  let at = { lng: 0, lat: 0 };
  let due: { x: number; y: number; end: number; easing: (t: number) => number } | null = null;
  const ends = { count: 0 };
  return {
    ends,
    at: () => [at.lng, at.lat],
    getCenter: () => ({ ...at }),
    panBy([x, y]: [number, number], o: { duration: number; easing: (t: number) => number; easeId: string }) {
      assert.equal(o.easeId, "go-steps");
      due = { x: at.lng + x, y: at.lat + y, end: now + o.duration, easing: o.easing };
      return this;
    },
    stop() {
      if (due) ends.count++;
      due = null;
      return this;
    },
    frame(ms = 16) {
      now += ms;
      if (!due) return;
      const k = due.easing(0.01);
      at = { lng: at.lng + (due.x - at.lng) * k, lat: at.lat + (due.y - at.lat) * k };
      if (now >= due.end) this.stop();
    },
  };
}
type Fake = ReturnType<typeof fakeMap>;
const steps = (m: Fake) => new Steps(m as unknown as ConstructorParameters<typeof Steps>[0]);

test("five seconds of steps end one movement, each drawn at the next frame", () => {
  const m = fakeMap();
  const s = steps(m);
  for (let i = 1; i <= 300; i++) {
    s.by(2, -1);
    m.frame();
    assert.deepEqual(m.at(), [2 * i, -i]);
  }
  assert.equal(m.ends.count, 0);
  for (let i = 0; i < 40; i++) m.frame();
  assert.equal(m.ends.count, 1);
  assert.deepEqual(m.at(), [600, -300]);
});

test("two steps in one frame are both taken; one asked from the map as drawn replaces them", () => {
  const m = fakeMap();
  const s = steps(m);
  s.by(8, 0);
  s.by(8, 0);
  m.frame();
  assert.deepEqual(m.at(), [16, 0]);
  s.to(8, 0);
  s.to(20, 0);
  m.frame();
  assert.deepEqual(m.at(), [36, 0]);
});

test("let go: the map stays as it is drawn, the movement over once", () => {
  const m = fakeMap();
  const s = steps(m);
  s.by(5, 0);
  m.frame();
  s.by(5, 0);
  s.end();
  m.frame();
  assert.deepEqual(m.at(), [5, 0]);
  assert.equal(m.ends.count, 1);
  s.end();
  assert.equal(m.ends.count, 1);
});
