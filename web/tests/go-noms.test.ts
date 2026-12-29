// The camera name's window (go/ajouter/noms.ts, renommer.ts): what « renommer » answers a name the
// API takes, holds for the team or refuses, and the window's two faces, drawn without a DOM.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register("./index-flag-hooks.mjs", import.meta.url);
const { rendre } = await import("../src/go/dc.ts");
const { NamesView } = await import("../src/go/ajouter/noms.ts");
const { taken, waitingWithAdd } = await import("../src/go/ajouter/refus.ts");

const template = readFileSync(new URL("../src/go/ajouter/noms.html", import.meta.url), "utf8");
const name = "La Martine";

test("a name the team has to look at: « nom envoyé », and the camera keeps its name", () => {
  const said = taken({ status: "held" }, name, "Périscope Bavard");
  assert.deepEqual(said, {
    title: "nom envoyé",
    name,
    text: "L’équipe le regarde avant qu’il s’affiche. D’ici là, la caméra garde son nom : Périscope Bavard.",
  });
});

test("a name refused is said under the field, which stays; a name taken says nothing", () => {
  assert.equal(taken({ status: "refused" }, name, "x"), "Ce nom est refusé.");
  assert.equal(taken({ status: "published" }, name, "x"), null);
  assert.equal(taken(null, name, "x"), null);
});

/** Every element's `data-go`, and the words, of the window drawn in `state`. */
function drawn(state: object) {
  class At extends NamesView {
    constructor(props: ConstructorParameters<typeof NamesView>[0]) {
      super(props);
      Object.assign(this.state, state);
    }
  }
  const o = { name, submit: async () => null, closed() {} };
  const { nodes } = rendre(At, { o, dlg: {} as never }, template);
  const hooks: string[] = [];
  const words: string[] = [];
  const walk = (n: (typeof nodes)[number]) => {
    if (typeof n === "string") return void words.push(n);
    if (n.attrs["data-go"]) hooks.push(n.attrs["data-go"]);
    n.kids.forEach(walk);
  };
  nodes.forEach(walk);
  return { hooks, words: words.join(" ") };
}

test("while it is typed: the field, one button « renommer », no « un autre »", () => {
  const w = drawn({});
  assert.ok(w.hooks.includes("noms.input") && w.hooks.includes("noms.keep"));
  assert.ok(!w.hooks.includes("noms.another"));
  assert.ok(!w.hooks.includes("noms.sent"));
  assert.match(w.words, /renommer/);
  assert.doesNotMatch(w.words, /un autre|\bgarder\b/);
});

test("a new camera's name that may be a person's: not said sent, the camera has not left", () => {
  assert.equal(waitingWithAdd("Périscope Bavard"), null);
  const said = waitingWithAdd(name);
  assert.equal(said?.title, "nom à vérifier");
  assert.equal(said?.name, name);
  assert.match(said?.text ?? "", /^Il sera envoyé avec la caméra\./);
  assert.doesNotMatch(said?.text ?? "", /nom envoyé/);
});

test("waiting for the team: the field gives way to the sentence and « compris »", () => {
  const waits = taken({ status: "held" }, name, "Périscope Bavard");
  const w = drawn({ waits });
  assert.ok(w.hooks.includes("noms.sent") && w.hooks.includes("noms.ok"));
  assert.ok(w.hooks.includes("noms.close"));
  assert.ok(!w.hooks.includes("noms.input") && !w.hooks.includes("noms.keep"));
  assert.match(w.words, /nom envoyé/);
  assert.match(w.words, /La Martine/);
  assert.match(w.words, /compris/);
});

test("the field is none of a contact's to Safari: no « nom », « name » nor « prénom » about it", () => {
  const field = template.match(/<input [^>]*>/)?.[0] ?? "";
  const attribute = (name: string) => field.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "";
  const label = JSON.parse(readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"))[
    "go.ajouter.name.field"
  ] as string;
  for (const said of [attribute("id"), attribute("name"), label])
    assert.doesNotMatch(said, /nom|name|contact/i, said);
  // Said a search's, which Safari fills in from no card (reported, proven on no iPhone); no
  // hyphen, reported to read as a phone number's.
  assert.match(attribute("name"), /^[a-z]*search$/);
  assert.equal(attribute("autocomplete"), "off");
  assert.match(template, new RegExp(`for="${attribute("id")}"`));
});
