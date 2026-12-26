// The access keys' bytes (review/passkey.ts): what the API writes in base64url is what the browser
// is given, and back; every length of padding.
import assert from "node:assert/strict";
import { test } from "node:test";
import { base64url, bytes } from "../src/review/passkey.ts";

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
