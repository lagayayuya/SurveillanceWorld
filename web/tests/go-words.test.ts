// The words of Surveillance Go (web/src/locales/fr.json), two of them banned: « retenu », which in
// French says « chosen » as well as « held » (a name is « à vérifier »), and « partir » said of a
// send. The index's screens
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
  // A browser that remembers a setting: no name is held there.
  const except = ["legal.privacy.device.1"];
  assert.deepEqual(said(/(?<!\p{L})(reten|retien)\p{L}*/iu, except), []);
});

/** A send said to « leave » (« partir », « partira », « parti », « repart »…), which reads « will
 * vanish » on a camera: what is transmitted « s'envoie ». « à partir de » and « une partie » are
 * other words. */
const LEAVING =
  /(?<!\p{L})(?:(?:re)?(?:partir|partira|partirai|partiras|partirons|partirez|partiront|partirait|partiraient|partent|partant|partons|partez|partait|partaient)|parti|partis|(?:pas|encore|est|été|sont) partie|repars|repart|reparti[es]?|(?:ne|qui|y|rien|il|elle|on|envoi) part)(?!\p{L})/iu;
const EXCEPT = [
  // The end of a sign-up: she goes, nothing is sent.
  "go.connexion.go",
  // The legal pages, their author's own sentences.
  "legal.privacy.who.5",
  "legal.terms.publish.2",
];

test("a send « s'envoie », it never « leaves »", () => {
  const found = said(/.*/s, EXCEPT).filter((line) =>
    LEAVING.test(line.replace(/à partir (de|du|d’|d')/giu, "")),
  );
  assert.deepEqual(found, []);
});
