// A sign that takes a space before it (« ? », « : », « » ») never starts a line alone: the
// space does not break. The index's strings and the author's own texts are not held to it yet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const FR: Record<string, string> = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
);
const APART = /^(registre|review\.registre|go\.projet|go\.accueil)\./;

test("a double sign is held to its word by a space that does not break", () => {
  const loose = Object.entries(FR)
    .filter(([k, s]) => !APART.test(k) && / [?!;:»%]|« /.test(s))
    .map(([k]) => k);
  assert.deepEqual(loose, []);
});
