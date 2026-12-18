// The suivi's words (src/go/suivi/words.ts, boards V-Suivi-*): the tabs a role opens, the day
// never the hour, the board's figures and rows from the API's answers, the journal's gestures.
// The browser side (each tab, each gesture and its undoing) is bench/smoke-suivi.mjs.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

// words.ts imports the catalogue as Vite does (no extension, JSON without an attribute).
register("./index-flag-hooks.mjs", import.meta.url);
const W = await import("../src/go/suivi/words.ts");

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const SRC = (f: string) => readFileSync(new URL(`../src/go/suivi/${f}`, import.meta.url), "utf8");

test("a reviewer opens « à regarder » and the journal, an administrator the four", () => {
  assert.deepEqual(W.tabsFor("reviewer", false), ["watch", "journal"]);
  assert.deepEqual(W.tabsFor("admin", false), ["watch", "journal", "accounts", "settings"]);
  // the register's reports, a fifth tab in a build with the index only
  assert.deepEqual(W.tabsFor("reviewer", true), ["watch", "journal", "registre"]);
});

test("the day, never the hour", () => {
  assert.equal(W.daysBetween("2026-12-01", "2026-12-18"), 17);
  assert.equal(W.daysBetween("2026-02-28", "2026-03-01"), 1);
  assert.equal(W.dayWord("2026-12-18", "2026-12-18"), "aujourd’hui");
  assert.equal(W.dayWord("2026-12-17", "2026-12-18"), "hier");
  assert.equal(W.dayWord("2026-12-12", "2026-12-18"), "il y a 6 jours");
  // a day ahead of the server's (a clock off): today, never « dans »
  assert.equal(W.dayWord("2026-12-19", "2026-12-18"), "aujourd’hui");
});

test("roles in inclusive words; the board's header line", () => {
  assert.equal(W.roleWord("admin"), "administrateur·rice");
  assert.equal(W.roleWord("reviewer"), "relecteur·rice");
  assert.equal(W.roleWord("contributor"), "contributeur·rice");
  assert.equal(FR["go.suivi.who"], "équipe · vous êtes {role} · au jour près, jamais l’heure");
});

test("the four figures as the board writes them", () => {
  const f = W.figures({
    day: "2026-12-18",
    pseudonym: "rev",
    role: "admin",
    tabs: [],
    watch: { n: 5, requests: 2, alerts: 3, by_type: {} },
    changes: { since: "2026-12-17", n: 214, undone: 8, undone_pct: 4 },
    on_site: { days: 30, n: 120, on_site: 74, pct: 62 },
    accounts: { days: 30, active: 38, arrived_today: 1 },
  });
  assert.deepEqual(
    f.map((x) => [x.lab, x.num, x.sub]),
    [
      ["à regarder", "5", "2 demandes, 3 alertes"],
      ["changements", "214", "depuis hier · 4 % annulés"],
      ["sur place", "62 %", "des changements, sur 30 jours"],
      ["comptes actifs", "38", "dont 1 arrivé aujourd’hui"],
    ],
  );
  // the changes' figure in the camera's colour (the board's green), the others in ink
  assert.deepEqual(
    f.map((x) => x.cls.trim()),
    ["num t1", "num", "num t1", "num t1"],
  );
  // no change in 30 days: no share, « non lu »
  const none = W.figures({
    day: "2026-12-18",
    pseudonym: "rev",
    role: "admin",
    tabs: [],
    watch: { n: 0, requests: 0, alerts: 0, by_type: {} },
    changes: { since: "2026-12-17", n: 0, undone: 0, undone_pct: 0 },
    on_site: { days: 30, n: 0, on_site: 0, pct: 0 },
    accounts: { days: 30, active: 0, arrived_today: 0 },
  });
  assert.equal(none[2].num, "non lu");
  assert.equal(none[0].sub, "aucune demande, aucune alerte");
});

test("a burst's streets: three, then « autres rues »", () => {
  const rows = W.streetRows([
    { street: "rue A", n: 5 },
    { street: "rue B", n: 4 },
    { street: null, n: 3 },
    { street: "rue D", n: 2 },
    { street: "rue E", n: 1 },
  ]);
  assert.deepEqual(rows, [
    { name: "rue A", n: 5 },
    { name: "rue B", n: 4 },
    { name: "non lu", n: 3 },
    { name: "autres rues", n: 3 },
  ]);
  assert.deepEqual(W.streetRows([{ street: "rue A", n: 1 }]), [{ name: "rue A", n: 1 }]);
});

test("the journal's gestures: undo what is published, restore what is undone", () => {
  const g = (statuses: Record<string, number>) =>
    W.entryAction({ type: "group", key: "g", day: "2026-12-18", statuses });
  assert.equal(g({ published: 3 }), "group_undo");
  assert.equal(g({ published: 1, undone: 2 }), "group_undo");
  assert.equal(g({ undone: 2 }), "group_restore");
  assert.equal(g({ pending: 2 }), null);
  const c = (status: string) => W.entryAction({ type: "change", key: "c", day: "2026-12-18", status });
  assert.equal(c("published"), "undo");
  assert.equal(c("undone"), "restore");
  assert.equal(c("refused"), null);
  assert.equal(W.entryAction({ type: "team", key: "t", day: "2026-12-18", undoable: true }), "reverse");
  assert.equal(W.entryAction({ type: "team", key: "t", day: "2026-12-18", undoable: false }), null);
  for (const a of ["group_undo", "group_restore", "undo", "restore", "reverse"])
    assert.ok(`go.suivi.journal.act.${a}` in FR, a);
});

test("what a journal line says, the prior value apart (struck through on the board)", () => {
  const day = "2026-12-18";
  assert.equal(
    W.whatWords({ type: "group", key: "g", day, what: "add", n: 6 }).text,
    "a ajouté 6 caméras",
  );
  assert.equal(
    W.whatWords({ type: "group", key: "g", day, what: "seen", n: 4 }).text,
    "a vu 4 caméras sur place",
  );
  const shape = W.whatWords({
    type: "change",
    key: "c",
    day,
    what: "change",
    status: "published",
    line: "shape",
    prior: "dome",
    value: "fixed",
  });
  assert.deepEqual(shape, { text: "forme : ", prior: "demi-boule", after: " → tube" });
  assert.equal(
    W.whatWords({ type: "change", key: "c", day, what: "change", status: "published", line: "height", value: 4.2 })
      .text,
    "hauteur : 4 m",
  );
  assert.equal(
    W.whatWords({ type: "change", key: "c", day, status: "undone", line: "shape" }).text,
    "forme annulée",
  );
  assert.equal(
    W.whatWords({ type: "team", key: "t", day, action: "limit", account: "ana", to: 10 }).text,
    "a limité ana : 10 par jour",
  );
  assert.equal(
    W.whatWords({ type: "team", key: "t", day, action: "limit", account: "ana", to: null }).text,
    "a limité ana : aucune limite",
  );
  // an action the words do not know yet is still a line
  assert.equal(W.whatWords({ type: "team", key: "t", day, action: "zzz" }).text, "a agi");
  assert.equal(W.whoWord({ type: "team", key: "t", day, you: true }), "vous");
  assert.equal(W.whoWord({ type: "change", key: "c", day, account: { id: null, pseudonym: null } }), "anonyme");
});

test("a shape nobody read is « non lu », never the data's own word", () => {
  assert.equal(W.valueWord("shape", "unknown"), "non lu");
  assert.equal(W.valueWord("shape", null), "non lu");
  assert.equal(W.valueWord("shape", "dome"), "demi-boule");
});

test("an old queue's pieces in the camera sheet's words", () => {
  assert.equal(W.pieceWord({ kind: "shape", answer: "bullet" }), "forme : tube");
  assert.equal(W.pieceWord({ kind: "move", move_m: 7 }), "déplacée de 7 m");
  assert.equal(W.pieceWord({ kind: "height", answer: "unknown" }), "hauteur : je ne sais pas");
  assert.equal(W.pieceWord({ kind: "add" }), "ajout");
  assert.equal(W.pieceWord({ kind: "zzz" }), "changement");
});

test("every key the suivi names is in the catalogue", () => {
  const files = ["suivi.ts", "words.ts", "../../review/main.ts", "../../review/map.ts", "../../review/auth.ts"];
  const missing: string[] = [];
  for (const f of files)
    for (const m of SRC(f).matchAll(/["`](go\.suivi\.[\w.]+)["`]/g))
      if (!(m[1] in FR) && !m[1].endsWith(".")) missing.push(`${f}: ${m[1]}`);
  assert.deepEqual(missing, []);
});

test("the templates select by data-go hooks, and write no inline <style> nor <script>", () => {
  for (const f of ["frame.html", "regarder.html", "journal.html", "comptes.html", "reglages.html", "matin.html"]) {
    const html = SRC(f);
    assert.ok(!/<style|<script/i.test(html), f);
    assert.ok(/data-go="suivi\./.test(html), f);
  }
});
