// The access keys' bytes (review/passkey.ts): what the API writes in base64url is what the browser
// is given, and back; every length of padding.
import assert from "node:assert/strict";
import { test } from "node:test";
import { base64url, bytes, Held } from "../src/review/passkey.ts";

test("base64url both ways, without padding, the two characters of its own", () => {
  assert.deepEqual([...bytes("-_8")], [251, 255]);
  assert.equal(base64url(new Uint8Array([251, 255]).buffer), "-_8");
  for (let n = 0; n < 40; n++) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) % 256);
    const s = base64url(b.buffer);
    assert.match(s, /^[\w-]*$/);
    assert.equal(s, Buffer.from(b).toString("base64url"));
    assert.deepEqual(bytes(s), b);
  }
});

test("a question is held for the button to ask again, until a minute before the API forgets it", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const question = { challenge: "AAAA", timeout: 300_000 };
  const held = new Held(question);
  assert.equal(held.get(), question);
  t.mock.timers.setTime(239_000);
  assert.equal(held.get(), question);
  t.mock.timers.setTime(240_000);
  assert.equal(held.get(), null);
  held.set({ ...question });
  assert.ok(held.get());
  held.set(null);
  assert.equal(held.get(), null);
  assert.equal(new Held().get(), null);
});
