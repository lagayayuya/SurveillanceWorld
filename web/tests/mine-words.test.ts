// « Vos contributions » has a word for everything the database can hold: every kind, every answer
// of a kind and every status, read from the migration that lists them (a name typed by hand here is
// how « part.mine.answer.name » was shown to its author), in the words of the camera's sheet.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { waitingLine } from "../src/go/fiche/model.ts";
import { render } from "../src/messages.ts";
import { answerWords, stateWords } from "../src/participate/words.ts";

const at = (path: string) => new URL(`../../${path}`, import.meta.url);
const FR = JSON.parse(readFileSync(at("web/src/locales/fr.json"), "utf8")) as Record<
  string,
  string
>;
/** The catalogue, refusing a key it has not. */
const t = (key: string, params: Record<string, string | number> = {}) => {
  assert.ok(key in FR, `fr.json has no ${key}`);
  return render(FR[key], params);
};
const quoted = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
/** The last migration that states a constraint of `contributions`, its text. */
const constraint = (name: string) => {
  const files = readdirSync(at("db/migrations/")).sort();
  const texts = files.map((f) => readFileSync(at(`db/migrations/${f}`), "utf8"));
  const last = texts.filter((s) => s.includes(`ADD CONSTRAINT ${name} CHECK`)).at(-1);
  assert.ok(last, `no migration states ${name}`);
  return last.slice(last.indexOf(`ADD CONSTRAINT ${name} CHECK`)).split("ADD CONSTRAINT ")[1];
};
const KINDS = quoted(constraint("contributions_kind"));
const STATUSES = quoted(constraint("contributions_status"));
const ANSWERS = new Map(
  [...constraint("contributions_answer").matchAll(/WHEN '([a-z]+)' THEN([\s\S]*?)(?=WHEN|ELSE)/g)].map(
    (m) => [m[1], quoted(m[2])],
  ),
);
/** The kind each shape answer means (rules/questions.yaml shape.kinds). */
const SHAPE_KINDS = Object.fromEntries(
  [
    ...(/^shape:[\s\S]*?\n {2}kinds:\n((?: {4}.*\n)+)/m.exec(
      readFileSync(at("rules/questions.yaml"), "utf8"),
    )?.[1] ?? "").matchAll(/(\w+): (\w+)/g),
  ].map((m) => [m[1], m[2]]),
);
const said = (kind: string, answer: string | null, more = {}) =>
  answerWords({ kind, answer, ...more }, t, SHAPE_KINDS);

test("every kind, answer and status the database holds has its words", () => {
  assert.ok(KINDS.includes("name") && KINDS.length >= 11, String(KINDS));
  assert.ok(STATUSES.includes("undone") && STATUSES.length >= 9, String(STATUSES));
  assert.deepEqual(ANSWERS.get("tilt"), ["horizon", "slight", "steep", "unknown"]);
  assert.equal(Object.keys(SHAPE_KINDS).length, 5);
  for (const kind of KINDS) {
    t(`part.mine.kind.${kind}`);
    const answers = kind === "name" ? ["Douanier Zélé"] : (ANSWERS.get(kind) ?? []);
    // No answer of its own (a move, an add, an opinion), or a bearing beside « je ne vois pas ».
    const all = answers.length && kind !== "direction" ? answers : [...answers, null];
    for (const answer of all)
      for (const status of STATUSES) {
        const words = said(kind, answer, { direction: 131, move_m: 7 });
        assert.ok(words, `${kind} ${answer}`);
        if (answer && kind !== "name") assert.notEqual(words, answer);
        if (kind === "shape" && answer !== "unknown") assert.notEqual(words, "inconnue");
        assert.ok(stateWords({ kind, answer, status }, t));
      }
  }
});

test("the words are the sheet's", () => {
  assert.equal(said("shape", "dome"), "demi-boule");
  assert.equal(said("shape", "bullet"), "tube");
  assert.equal(said("shape", "multidome", { dome_count: 3 }), "multi-boules · 3 boules");
  assert.equal(said("height", "first"), "vers 4 m");
  assert.equal(said("height", "pole"), "vers 4 m"); // an answer of the first interface
  assert.equal(said("direction", null, { direction: 131 }), "sud-est");
  assert.equal(said("operator", "public", { operator_name: "Ville de Lyon" }), "publique · Ville de Lyon");
  assert.equal(said("name", "Douanier Zélé"), "Douanier Zélé");
  // One word for one answer: what the sheet's line says of it while it waits on the phone.
  for (const kind of ["shape", "height", "tilt", "operator"] as const)
    for (const answer of (ANSWERS.get(kind) ?? []).filter((a) => a !== "unknown").concat(kind === "height" ? ["pole"] : [])) {
      const body = { kind, answer, build_id: "b", day: "2026-12-22", on_site: null };
      const line = waitingLine(body as never, t, SHAPE_KINDS, () => "");
      assert.equal(said(kind, answer), line?.value, `${kind} ${answer}`);
    }
});

test("a name is what was written, whatever it is", () => {
  assert.equal(said("name", "unknown"), "unknown");
  assert.equal(stateWords({ kind: "name", answer: "unknown", status: "published" }, t), "publiée");
});

test("what the team has to decide on waits, though its row is undone", () => {
  const held = { kind: "name", answer: "Douanier Zélé", status: "undone" };
  assert.equal(stateWords({ ...held, waits: true }, t), "en attente");
  assert.equal(stateWords({ ...held, waits: false }, t), "annulée");
  assert.equal(stateWords({ kind: "height", answer: "unknown", status: "published" }, t), "enregistrée (statistiques)");
});
