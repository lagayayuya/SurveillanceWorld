// What a press opens under itself is not pressed by the same gesture (src/go/fiche/press.ts); in a
// page, at three widths: bench/smoke-fiche.mjs.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import { keepPresses, REST } from "../src/go/fiche/press.ts";

function page(opened: (el: unknown) => number | null) {
  const on: Record<string, (e: object) => void> = {};
  const root = {
    addEventListener: (type: string, f: (e: object) => void) => {
      on[type] = f;
    },
  };
  keepPresses(root as never, opened as never);
  const el = { isConnected: true, closest: () => el, click: () => {} };
  const say = (type: string, timeStamp: number, more: object = {}) => {
    let stopped = false;
    const stop = () => {
      stopped = true;
    };
    const at = { target: el, clientX: 5, clientY: 5, isPrimary: true, timeStamp };
    on[type]({ ...at, preventDefault: stop, stopPropagation: () => {}, ...more });
    return stopped;
  };
  return { say };
}

test("a control just opened rests: the second tap, a click held over, the keyboard's", () => {
  const { say } = page(() => 1000);
  for (const at of [1080, 1250, 1000 + REST - 1]) {
    say("pointerdown", at);
    assert.equal(say("click", at, { detail: 1 }), true, `pressed at ${at}`);
  }
  // pressed too early, let go later
  say("pointerdown", 1400);
  assert.equal(say("click", 1000 + REST + 200, { detail: 1 }), true);
  // the second click of a slow double one
  say("pointerdown", 1700);
  assert.equal(say("click", 1700, { detail: 2 }), true);
  assert.equal(say("click", 1200, { detail: 0 }), true, "Enter");
  say("pointerdown", 1000 + REST + 1);
  assert.equal(say("click", 1000 + REST + 40, { detail: 1 }), false, "a press of its own");
  assert.equal(say("click", 1000 + REST + 40, { detail: 0 }), false);
});

test("a control always there answers at once; a key held down presses once", () => {
  const { say } = page(() => null);
  say("pointerdown", 10);
  assert.equal(say("click", 11, { detail: 2 }), false);
  assert.equal(say("keydown", 12, { key: "Enter", repeat: false }), false);
  assert.equal(say("keydown", 13, { key: "Enter", repeat: true }), true);
  assert.equal(say("keydown", 13, { key: "Tab", repeat: true }), false);
});
