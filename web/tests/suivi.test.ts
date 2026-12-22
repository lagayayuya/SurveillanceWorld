// The suivi's words (src/go/suivi/words.ts, boards V-Suivi-*): the tabs a role opens, the day
// never the hour, the board's figures and rows from the API's answers, the journal's gestures.
// The browser side (each tab, each gesture and its undoing) is bench/smoke-suivi.mjs.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";
import { render } from "../src/messages.ts";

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
    W.whatWords({ type: "group", key: "g", day, what: "seen", n: 4, cameras: 4, cameras_on_site: 4 })
      .text,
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
    "a limité ana à 10 par jour",
  );
  assert.equal(
    W.whatWords({ type: "team", key: "t", day, action: "limit", account: "ana", to: null }).text,
    "a levé la limite d’ana",
  );
  // an action the words do not know yet is still a line
  assert.equal(
    W.whatWords({ type: "team", key: "t", day, action: "zzz" }).text,
    "a fait un autre geste",
  );
  assert.equal(W.whoWord({ type: "team", key: "t", day, you: true }), "vous");
  assert.equal(W.whoWord({ type: "change", key: "c", day, account: { id: null, pseudonym: null } }), "anonyme");
});

test("a group counts cameras, not changes, and « sur place » only what was seen there", () => {
  const day = "2026-12-22";
  const g = (what: string, n: number, cameras: number, here = 0) =>
    W.whatWords({ type: "group", key: "g", day, what, n, cameras, cameras_on_site: here }).text;
  // eleven changes on five cameras are not « 11 caméras »
  assert.equal(g("change", 11, 5), "a modifié 5 caméras · 11 changements");
  assert.equal(g("change", 4, 1), "a modifié une caméra · 4 changements");
  assert.equal(g("change", 3, 3), "a modifié 3 caméras");
  assert.equal(g("removal", 4, 3), "a demandé 3 suppressions");
  // confirmed from afar is not « sur place »
  assert.equal(g("seen", 3, 3, 0), "a confirmé 3 caméras à distance");
  assert.equal(g("seen", 3, 3, 3), "a vu 3 caméras sur place");
  assert.equal(g("seen", 5, 5, 2), "a confirmé 5 caméras, dont 2 vues sur place");
  assert.equal(g("seen", 5, 5, 1), "a confirmé 5 caméras, dont une vue sur place");
  const one = (on_site: boolean) =>
    W.whatWords({ type: "change", key: "c", day, what: "seen", status: "published", on_site }).text;
  assert.equal(one(true), "a vu une caméra sur place");
  assert.equal(one(false), "a confirmé une caméra à distance");
});

test("an undone change says what it was, in words that agree with it", () => {
  const u = (what: string, line: string | null) =>
    W.whatWords({ type: "change", key: "c", day: "2026-12-22", what, line, status: "undone" }).text;
  // an add undone (a merge) is not « position annulée »
  assert.equal(u("add", "position"), "ajout annulé");
  assert.equal(u("seen", null), "vérification annulée");
  assert.equal(u("removal", null), "demande de suppression annulée");
  assert.equal(u("change", "name"), "nom annulé");
  assert.equal(u("change", "owner"), "propriétaire annulé");
  assert.equal(u("change", "height"), "hauteur annulée");
});

test("every gesture of the journal says what was done, to « vous » as to another", () => {
  // the database's list of actions (migration 030): each has its own words
  const sql = readFileSync(
    new URL("../../db/migrations/030_suivi.sql", import.meta.url),
    "utf8",
  );
  const list = sql.match(/admin_log_action CHECK \(action IN \(([^)]*)\)/)?.[1] ?? "";
  const actions = [...list.matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.ok(actions.length > 20, String(actions.length));
  const day = "2026-12-22";
  const other = W.whatWords({ type: "team", key: "t", day, action: "zzz" }).text;
  const detail = { key: "signups_open", value: false, to: "reviewer" };
  for (const action of actions.filter((a) => a !== "signin_refused")) {
    const { text } = W.whatWords({ type: "team", key: "t", day, action, account: "bob", detail });
    assert.notEqual(text, other, action);
    assert.ok(!text.includes("{") && !text.startsWith("go."), `${action}: ${text}`);
  }
  const team = (action: string, extra: object = {}, you = true) =>
    W.whatWords({ type: "team", key: "t", day, action, account: "bob", you, ...extra }).text;
  assert.equal(team("disable"), "avez bloqué bob");
  assert.equal(team("enable"), "avez débloqué bob");
  assert.equal(team("disable", {}, false), "a bloqué bob");
  assert.equal(team("delete"), "avez supprimé un compte");
  assert.equal(team("role", { to: "reviewer" }), "avez changé le rôle de bob : relecteur·rice");
  assert.equal(
    team("setting", { detail: { key: "contributions_open", value: false } }),
    "avez réglé contributions ouvertes : non",
  );
  assert.equal(
    team("threshold", { to: 25, detail: { key: "burst_per_day", from: 20, to: 25 } }),
    "avez changé le seuil rafale : 25",
  );
});

test("a journal line's state is said in words", () => {
  const day = "2026-12-22";
  const note = (e: object) => W.stateNote({ key: "k", day, ...e } as never);
  assert.equal(note({ type: "group", n: 4, statuses: { pending: 4 } }), "en attente");
  assert.equal(note({ type: "group", n: 5, statuses: { published: 3, undone: 2 } }), "2 annulés");
  assert.equal(note({ type: "group", n: 2, statuses: { undone: 2 } }), "annulé");
  assert.equal(note({ type: "group", n: 2, statuses: { published: 2 } }), "");
  assert.equal(note({ type: "change", status: "pending" }), "en attente");
  assert.equal(note({ type: "team", reversed: true }), "défait");
});

test("a burst's sentence says what was done, never adds that were not made", () => {
  const lead = (byWhat: Record<string, number>, onSite: number, communes: string[]) =>
    W.burstLead({
      created: "hier",
      day: "aujourd’hui",
      changes: Object.values(byWhat).reduce((a, b) => a + b, 0),
      byWhat,
      onSite,
      communes,
    });
  assert.equal(
    lead({ seen: 3, change: 1 }, 0, ["Besançon", "Rennes"]),
    "Un compte créé hier a fait 4 changements aujourd’hui (2 communes) : 1 modification, 3 vérifications. Aucun sur place.",
  );
  assert.equal(
    lead({ add: 41 }, 41, ["Vénissieux"]),
    "Un compte créé hier a fait 41 changements aujourd’hui (Vénissieux) : 41 ajouts. Tous sur place.",
  );
  assert.equal(
    lead({ add: 2 }, 1, ["Lyon"]),
    "Un compte créé hier a fait 2 changements aujourd’hui (Lyon) : 2 ajouts. 1 sur place, 1 à distance.",
  );
});

test("numbers as every screen writes them", () => {
  const f = W.figures({
    day: "2026-12-22",
    pseudonym: "rev",
    role: "admin",
    tabs: [],
    watch: { n: 1200, requests: 1200, alerts: 0, by_type: {} },
    changes: { since: "2026-12-21", n: 2210, undone: 0, undone_pct: 0 },
    on_site: { days: 30, n: 1, on_site: 1, pct: 100 },
    accounts: { days: 30, active: 1500, arrived_today: 0 },
  });
  assert.deepEqual(
    f.map((x) => x.num),
    ["1\u00a0200", "2\u00a0210", "100 %", "1\u00a0500"],
  );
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

test("every confirmation, and every word built from a value, is in the catalogue", () => {
  const keys = [
    ...["contributor", "reviewer", "admin"].map((r) => `go.suivi.confirm.role.${r}`),
    ...["contributions_open", "signups_open"].map((k) => `go.suivi.confirm.close.${k}`),
    ...["removal.grant", "removal.refuse", "name.refuse", "name.keep", "queue.publish", "queue.refuse"].map(
      (k) => `go.suivi.done.${k}`,
    ),
    ...["yes", "no"].map((k) => `go.suivi.said_distinct.${k}`),
    ...["accounts", "settings"].map((k) => `go.suivi.tab.${k}`),
  ];
  assert.deepEqual(
    keys.filter((k) => !(k in FR)),
    [],
  );
});

test("every sentence of the suivi renders whole: no brace, no plural left", () => {
  const broken: string[] = [];
  for (const [key, text] of Object.entries(FR)) {
    if (!key.startsWith("go.suivi.")) continue;
    const names = [...text.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]);
    for (const n of [1, 3]) {
      const out = render(text, Object.fromEntries(names.map((name) => [name, n])));
      if (/[{}]/.test(out)) broken.push(`${key}: ${out}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("the templates select by data-go hooks, and write no inline <style> nor <script>", () => {
  for (const f of ["frame.html", "regarder.html", "journal.html", "comptes.html", "reglages.html", "matin.html", "confirme.html"]) {
    const html = SRC(f);
    assert.ok(!/<style|<script/i.test(html), f);
    assert.ok(/data-go="suivi\./.test(html), f);
  }
});
