// The words of Surveillance Go (web/src/locales/fr.json), two of them banned: « retenu », which in
// French says « chosen » as well as « held » (a name is « à vérifier »). The index's screens
// (registre.*, review.*) are not the public site and keep their own words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const INDEX = /^(registre|review)\./;

const said = (words: RegExp, but: readonly string[] = []) =>
  Object.entries(FR)
    .filter(([key, text]) => !INDEX.test(key) && !but.includes(key) && words.test(text))
    .map(([key, text]) => `${key}: ${text}`);

test("nothing is « retenu » (nor « retenir »): said as « nom à vérifier »", () => {
  assert.deepEqual(said(/(?<!\p{L})(reten|retien)\p{L}*/iu), []);
});
