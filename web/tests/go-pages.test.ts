// The legal pages' rich texts (src/go/pages/text.ts): placeholders as links or words, the
// contact without an address, outward links marked « ↗ », the coats of arms' credits in order
// and only with https links.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { creditRich, creditRows, type LegalEnv, legalRich } from "../src/go/pages/text.ts";

const env = (contact: string): LegalEnv => ({
  contact,
  fallback: "l'adresse de contact du site",
  publisher: null,
  out: { osm: { href: "https://example.org/c", text: "c" } },
  page: (s) => (s === "sources" ? { href: "/?page=sources", text: "Sources" } : null),
});

test("placeholders become links or words", () => {
  assert.deepEqual(legalRich("Voir {sources} et {osm}.", env("")), [
    "Voir ",
    { a: { href: "/?page=sources", text: "Sources" } },
    " et ",
    { a: { href: "https://example.org/c", text: "c ↗", label: "c" } },
    ".",
  ]);
  assert.deepEqual(legalRich("Écrire : {contact}.", env("x@example.org")), [
    "Écrire : ",
    { a: { href: "mailto:x@example.org", text: "x@example.org" } },
    ".",
  ]);
  assert.deepEqual(legalRich("Écrire : {contact}.", env("")), [
    "Écrire : ",
    "l'adresse de contact du site",
    ".",
  ]);
  assert.deepEqual(legalRich("{inconnu}", env("")), ["{inconnu}"]);
});

test("credits: départements first, then communes, by code; a row without https links is left out", () => {
  const c = (file: string, page = "https://commons.example/f") => ({
    file,
    page,
    licence: "CC BY-SA 4.0",
    licence_url: "https://licence.example/by-sa",
  });
  const rows = creditRows({
    v: 1,
    c: { "69123": c("b"), "01004": c("a"), "75056": c("x", "javascript:alert(1)") },
    d: { "92": c("d") },
  });
  assert.deepEqual(
    rows.map((r) => r.key),
    ["d92", "c01004", "c69123"],
  );
  assert.equal(creditRows(null).length, 0);
  const rich = creditRich(rows[0].credit, { commons: "page Commons", modified: "image modifiée" });
  assert.equal(rich[0], "d — ");
  assert.equal(rich.at(-1), " — image modifiée");
});

test("« introuvable »: one sentence per kind, and the first load's failure, in the catalogue", () => {
  const fr = JSON.parse(readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"));
  for (const k of ["title", "page", "camera", "commune", "profil", "map"])
    assert.ok(fr[`go.pages.missing.${k}`], k);
  assert.ok(fr["loading.fail"] && fr["loading.retry"]);
});
