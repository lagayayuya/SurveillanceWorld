// What a bench lets through of its servers' stderr (bench/stderr.mjs): a request the API failed on
// its own is always said, or a red page gives no clue of it.
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
// @ts-expect-error a bench's script, no types
import { showStderr } from "../bench/stderr.mjs";

const FAILED = "unhandled DeadlockDetected on /api/me/delete\n";
// As a pipe may cut it: in the middle of the line, in the middle of a letter.
const written = Buffer.from(`api prête\n${FAILED}WARNING: unhandled is a word\n`);

for (const [all, shown] of [
  [false, FAILED],
  [true, String(written)],
] as const) {
  test(`the API's own failures are shown${all ? ", and all the rest when asked" : " alone"}`, async (t) => {
    const said = t.mock.method(process.stderr, "write", () => true);
    const stderr = new PassThrough();
    showStderr({ stderr }, all);
    for (const [from, to] of [[0, 7], [7, 25], [25]]) stderr.write(written.subarray(from, to));
    await new Promise((read) => stderr.on("end", read).end());
    const chunks = said.mock.calls.map((c) => Buffer.from(c.arguments[0] as Buffer | string));
    said.mock.restore();
    assert.equal(String(Buffer.concat(chunks)), shown);
  });
}
