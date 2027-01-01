// The site's addresses (src/go/paths.ts): a place, a camera, a page of text by a path of its own, read
// inside the page as the parameters they always were; the code decides, the name is put right.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inside, learn, outside, reference, screenOf, slug, turn } from "../src/go/paths.ts";
import { ROUTES } from "../src/go/views.ts";

const { cases } = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/place-names.json", import.meta.url), "utf8"),
) as { cases: [string, string, string][] };
const out = (url: string) => turn(url, outside);
const read = (url: string) => turn(url, inside);

test("a name in an address: the generator's rule, on the same cases", () => {
  for (const [code, name, path] of cases) {
    const short = name.replace(/\s+Arrondissement$/, "");
    const kind = code.length === 5 ? "commune" : "departement";
    assert.equal(`/${kind}/${slug(short) ? `${slug(short)}-` : ""}${code}`, path);
  }
});

test("a place's address: by its code while its name is not known, then with it", () => {
  assert.equal(out("/?insee=01001"), "/commune/01001");
  learn([
    ["01001", "L'Abergement-Clémenciat"],
    ["75109", "Paris 9e Arrondissement"],
    ["69", "Rhône"],
  ]);
  assert.equal(out("/?insee=01001"), "/commune/l-abergement-clemenciat-01001");
  assert.equal(out("/?insee=75109"), "/commune/paris-9e-75109");
  assert.equal(out("/?dep=69&onglet=stats#9/45/4"), "/departement/rhone-69?onglet=stats#9/45/4");
});

test("an address is read by its code, whatever name it bears", () => {
  assert.equal(read("/commune/lyon-69266"), "/?insee=69266");
  assert.equal(read("/commune/69266/?est=2&f=qui#12/45/4"), "/?insee=69266&est=2&f=qui#12/45/4");
  assert.equal(read("/departement/corse-2B"), "/?dep=2B");
  assert.equal(read("/camera/n12"), "/?cam=n12");
  assert.equal(read("/vos-donnees"), "/?page=confidentialite");
  assert.equal(read("/projet/"), "/?projet");
  // The path decides over a parameter of the same kind left behind it.
  assert.equal(read("/commune/69266?insee=75056"), "/?insee=69266");
});

test("a wrong name in the bar is put right, and what is right stays", () => {
  learn([["69266", "Villeurbanne"]]);
  assert.equal(out("/commune/lyon-69266?est=2"), "/commune/villeurbanne-69266?est=2");
  assert.equal(out(out("/?insee=69266")), "/commune/villeurbanne-69266");
});

test("what has no path of its own stays a query on « / »", () => {
  for (const url of [
    "/",
    "/#6/46/2",
    "/?est=2",
    "/?compte",
    "/?compte=connexion&cam=n1",
    "/?ajouter&insee=69266",
    "/?insee=69266&filtres",
    "/?profil=ivo",
    "/?page=nulle",
    "/?q=cour",
    "/?insee=999",
    "/revue",
    "/registre/commune/69283",
    "/commune/abc",
    "/commune/69266/rien",
  ])
    assert.equal(out(url), url);
  assert.equal(screenOf("/camera/%E0%A4%A"), null);
});

test("a camera's id goes and comes back whole", () => {
  for (const id of ["n998633844", "c-12", "a/b?c#d", "é"]) {
    const url = out(`/?cam=${encodeURIComponent(id)}`);
    assert.ok(url.startsWith("/camera/"), url);
    assert.equal(read(url), `/?cam=${encodeURIComponent(id)}`);
  }
});

test("the address to give: no filter, no tab, no place of the map", () => {
  const of = (url: string) => {
    const [pathname, search] = url.split("?");
    return reference({ pathname, search: search ? `?${search}` : "" });
  };
  assert.equal(of("/?insee=69266&est=2&onglet=stats&f=qui"), "/commune/villeurbanne-69266");
  assert.equal(of("/?cam=n1&est=2"), "/camera/n1");
  assert.equal(of("/?compte=reglages"), "/");
  assert.equal(of("/?est=2"), "/");
});

test("every parameter that opens a screen is known of the addresses", () => {
  const all = new Set(ROUTES.flatMap((r) => r.params));
  all.delete("onglet");
  for (const p of all) {
    if (["insee", "dep"].includes(p)) continue;
    assert.equal(out(`/?insee=69266&${p}=1`).startsWith("/?"), true, `${p} is not in SCREENS`);
  }
});
