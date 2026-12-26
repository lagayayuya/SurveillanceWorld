// The legal pages' rich texts (src/go/pages/text.ts): placeholders as links or words, the
// contact without an address, outward links marked « ↗ », the coats of arms' credits in order
// and only with https links.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  creditRich,
  creditRows,
  type LegalEnv,
  legalRich,
  searchCredits,
} from "../src/go/pages/text.ts";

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
  const rich = creditRich(rows[0], { commons: "page Commons", modified: "image modifiée" });
  assert.equal(rich[0], "d — ");
  assert.equal(rich.at(-1), " — image modifiée");
});

test("« introuvable »: one sentence per kind, and the first load's failure, in the catalogue", () => {
  const fr = JSON.parse(readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"));
  for (const k of ["title", "page", "camera", "commune", "profil", "map"])
    assert.ok(fr[`go.pages.missing.${k}`], k);
  assert.ok(fr["loading.fail"] && fr["loading.retry"]);
});

test("a credit's row names its author where the licence asks, its title without « File: »", () => {
  const credit = {
    file: "File:Blason ville fr Zorbe.svg",
    page: "https://commons.example/f",
    licence: "CC BY-SA 3.0",
    licence_url: "https://licence.example/by-sa",
    author: "Zorbeliax",
  };
  const words = { commons: "page Commons", modified: "image modifiée" };
  const row = { key: "c27428", credit };
  assert.equal(creditRich(row, words)[0], "Blason ville fr Zorbe.svg — Zorbeliax — ");
  assert.equal(
    creditRich({ ...row, credit: { ...credit, author: undefined } }, words)[0],
    "Blason ville fr Zorbe.svg — ",
  );
});

test("a credit's row says which place it is: a commune with its département, a département", () => {
  const credit = {
    file: "File:Blason Zorbe.svg",
    place: "Zorbeville",
    page: "https://commons.example/f",
    licence: "CC0",
    licence_url: "https://licence.example/zero",
  };
  const words = {
    commons: "page Commons",
    modified: "image modifiée",
    departement: (name: string) => `${name} (département)`,
  };
  const first = (key: string) => creditRich({ key, credit }, words)[0];
  assert.equal(first("c27428"), "Zorbeville (27) — Blason Zorbe.svg — ");
  assert.equal(first("c2A004"), "Zorbeville (2A) — Blason Zorbe.svg — ");
  assert.equal(first("d27"), "Zorbeville (département) — Blason Zorbe.svg — ");
});

test("credits are found by the place's name, whatever the accents, dashes and ligatures", () => {
  const c = (place: string) => ({
    file: "File:x.svg",
    place,
    page: "https://commons.example/f",
    licence: "CC0",
    licence_url: "https://licence.example/zero",
  });
  const rows = creditRows({
    v: 1,
    c: {
      "01033": c("Valserhône"),
      "27022": c("Le Val d’Hazey"),
      "60178": c("Crèvecœur-le-Grand"),
      "92014": c("Bourg-la-Reine"),
    },
    d: {},
  });
  const keys = (q: string) => searchCredits(rows, q).map((r) => r.key);
  assert.deepEqual(keys("Valserhone"), ["c01033"]);
  assert.deepEqual(keys("le val d'hazey"), ["c27022"]);
  assert.deepEqual(keys("crevecoeur"), ["c60178"]);
  assert.deepEqual(keys("Crèvecœur"), ["c60178"]);
  assert.deepEqual(keys("bourg la reine"), ["c92014"]);
});

test("credits are searched by place, file, author or code, whatever the accents and dashes", () => {
  const c = (file: string, author?: string) => ({
    file,
    author,
    page: "https://commons.example/f",
    licence: "CC BY-SA 3.0",
    licence_url: "https://licence.example/by-sa",
  });
  const rows = creditRows({
    v: 1,
    c: {
      "27229": c("File:Blason ville fr Évreux (Eure).svg", "Zorbeliax"),
      "94046": c("File:Blason Maisons-Alfort 94.svg", "Plumetis"),
    },
    d: { "27": c("File:Blason département fr Eure.svg") },
  });
  const keys = (q: string) => searchCredits(rows, q).map((r) => r.key);
  assert.deepEqual(keys(""), ["d27", "c27229", "c94046"]);
  assert.deepEqual(keys("evreux"), ["c27229"]);
  assert.deepEqual(keys("maisons alfort"), ["c94046"]);
  assert.deepEqual(keys("Plumétis"), ["c94046"]);
  assert.deepEqual(keys("eure zorb"), ["c27229"]);
  assert.deepEqual(keys("27229"), ["c27229"]);
  assert.deepEqual(keys("nulle part"), []);
});

test("a drawing of Armorial de France is credited to the site, with its page and its words", () => {
  const rows = creditRows({
    v: 1,
    c: {
      "27229": {
        source: "armorial",
        file: "ZORBEVILLE",
        place: "Zorbeville",
        page: "https://armorial.example/p",
        modification: "dessin réduit et pixellisé, usage non commercial",
      },
    },
    d: {},
  });
  assert.equal(rows.length, 1);
  const words = {
    commons: "page Commons",
    modified: "image modifiée",
    armorial: "Armorial de France",
    armorialModified: "dessin réduit et pixellisé, usage non commercial",
  };
  assert.deepEqual(creditRich(rows[0], words), [
    "Zorbeville (27) — ",
    {
      a: {
        href: "https://armorial.example/p",
        text: "Armorial de France ↗",
        label: "Armorial de France",
      },
    },
    " — dessin réduit et pixellisé, usage non commercial",
  ]);
  assert.equal(searchCredits(rows, "armorial zorbeville").length, 1);
});
