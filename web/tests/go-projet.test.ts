// « le projet »'s texts (src/go/projet/text.ts): the boards' underlined words, the contact link
// with or without the build's address, the paragraphs joined as the boards write them, and the
// figures taken from the game's rules, never written in the catalogue.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { RULES } from "../src/go/game/rules.ts";
import { joined, mailLink, marked, plus } from "../src/go/projet/text.ts";

test("bracketed words are underlined, the rest kept as it is", () => {
  assert.deepEqual(marked("comme le [Big Data] et l’[IA]."), [
    "comme le ",
    { span: "Big Data", cls: "u" },
    " et l’",
    { span: "IA", cls: "u" },
    ".",
  ]);
  assert.deepEqual(marked("sans rien"), ["sans rien"]);
});

test("the contact link: the build's address, or the word alone", () => {
  const word = "mail";
  assert.deepEqual(marked("par {mail}.", mailLink("x@example.org", word)), [
    "par ",
    { a: { href: "mailto:x@example.org", text: "mail", cls: "u" } },
    ".",
  ]);
  assert.deepEqual(marked("par {mail}.", mailLink("", word)), ["par ", "mail", "."]);
});

test("paragraphs are joined by an empty line", () => {
  assert.deepEqual(joined([["a"], ["b"]]), ["a", { br: true }, { br: true }, "b"]);
  assert.deepEqual(joined([["a"]]), ["a"]);
});

test("the points shown are the rules': an add, a detail", () => {
  assert.equal(plus(RULES.points.empty), "+20");
  assert.equal(plus(RULES.points.surveyed), "+5");
});

test("the catalogue writes no figure, no person and no address in « le projet »", () => {
  const fr = JSON.parse(readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"));
  const keys = Object.keys(fr).filter((k) => k.startsWith("go.projet."));
  assert.ok(keys.length > 50);
  for (const k of keys) {
    const v: string = fr[k];
    assert.doesNotMatch(v, /@|https?:/, k);
    assert.doesNotMatch(v, /\+\d|\d+ ?%|\d+ m\b/, k);
  }
});
