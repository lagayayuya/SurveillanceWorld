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
      ["changements", "214", "depuis hier · 4\u00a0% annulés"],
      ["sur place", "62\u00a0%", "des changements, sur 30 jours"],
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
  // Nothing left to put back, a decision awaited, an administrator's to put back: no button.
  const base = { key: "c", day: "2026-12-18" } as const;
  const none = X({});
  assert.equal(W.entryAction({ ...base, type: "change", status: "undone", restore: none }), null);
  assert.equal(W.entryAction({ ...base, type: "change", status: "undone", locked: true }), null);
  assert.equal(c("waiting"), null);
  assert.equal(
    W.entryAction({ ...base, type: "group", statuses: { undone: 3 }, restore: X({ on: { add: 3 } }), locked: true }),
    null,
  );
});

/** What a gesture would do, as the API counts it (suivi.py effect). */
const X = (e: Partial<W.Effect>, n = 0): W.Effect => ({
  off: {},
  on: {},
  wait: {},
  lost: {},
  n,
  ...e,
});

test("every gesture of the journal says what it will do before it does it", () => {
  const e = { type: "change", key: "c", day: "2026-12-23" } as const;
  // « rétablir » a deletion request takes the camera off the map
  assert.equal(
    W.askWords("restore", { ...e, restore: X({ on: { removal: 1 } }, 1) }),
    "Une caméra sera retirée de la carte. Cela peut se défaire ici.",
  );
  // a written name is not published by « rétablir »
  assert.equal(
    W.askWords("restore", { ...e, restore: X({ wait: { name: 1 } }, 1) }),
    "Un nom écrit attendra une décision dans «\u00a0à regarder\u00a0», sans être publié. Cela peut se défaire ici.",
  );
  assert.equal(
    W.askWords("undo", { ...e, undo: X({ off: { change: 1 } }, 1) }),
    "Une modification sera annulée. Cela peut se rétablir ici.",
  );
  // several sorts: how many, and what
  assert.equal(
    W.askWords("reverse", {
      n: 6,
      seqs: [1],
      effect: X({ off: { add: 1, change: 4, removal: 1 }, wait: { removal: 1 } }, 6),
    }),
    "6 changements, dont 1 suppression. Une caméra ajoutée quittera la carte. Une caméra supprimée" +
      " reviendra sur la carte. 4 modifications seront annulées. Une demande attendra" +
      " de nouveau une décision dans «\u00a0à regarder\u00a0».",
  );
  // other requests keep the camera removed: never said to come back
  assert.equal(
    W.askWords("undo", { ...e, undo: X({ kept: { cameras: 1, requests: 2 } }, 1) }),
    "Une caméra restera supprimée\u00a0: 2 autres demandes de suppression tiennent toujours. Cela peut se rétablir ici.",
  );
  // a name written several times is refused once, and the question says so
  assert.equal(
    W.askWords("undo", { ...e, undo: X({ off: { name: 1 }, times: 2 }, 1) }),
    "Un nom sera retiré (écrit 2 fois). Cela peut se rétablir ici.",
  );
  // what the map does not show is said to change nothing there
  assert.equal(
    W.askWords("restore", { ...e, restore: X({ on: { removal: 1 }, same: { removal: 1 } }, 2) }),
    "2 changements, dont 2 suppressions. Une caméra sera retirée de la carte." +
      " Un changement ne se verra pas sur la carte. Cela peut se défaire ici.",
  );
  // nothing of the map: a limit, an alert
  assert.match(W.askWords("reverse", { n: 1, seqs: [1], effect: X({}) }, "limit"), /limite/);
  assert.match(W.askWords("reverse", { n: 1, seqs: [1], effect: X({}) }, "dismiss"), /à regarder/);
  // every part of an effect has its words
  for (const [k, whats] of Object.entries({
    off: ["add", "removal", "change", "seen", "name"],
    on: ["add", "removal", "change", "seen"],
    wait: ["add", "removal", "change", "seen", "name"],
    lost: ["name"],
    drop: ["add", "removal", "change", "seen", "name"],
  }))
    for (const what of whats)
      for (const n of [1, 3]) {
        const said = W.effectWords(X({ [k]: { [what]: n } }, n));
        assert.ok(said.endsWith(".") && !/go\.|[{}]/.test(said), `${k}.${what}: ${said}`);
      }
});

test("refusing a name says how many lines say it, and where it reads", () => {
  const ask = (k: string, times: number) =>
    render(FR[`go.suivi.confirm.${k}`], { name: "X", times });
  assert.equal(ask("name", 1), "«\u00a0X\u00a0» sera retiré\u00a0: la caméra reprend son nom d’avant.");
  assert.equal(
    ask("name", 2),
    "«\u00a0X\u00a0» sera retiré (écrit 2 fois)\u00a0: la caméra reprend son nom d’avant.",
  );
  assert.equal(
    ask("name_history", 2),
    "«\u00a0X\u00a0» sera retiré (écrit 2 fois)\u00a0: il ne se lira plus dans l’historique de la caméra.",
  );
  assert.equal(ask("name_held", 1), "«\u00a0X\u00a0» sera refusé\u00a0: il ne sera pas publié.");
});

test("what a gesture did is said, with what waits and what stays removed", () => {
  assert.equal(W.doneWords({ undone: ["u"] }), "1 changement défait");
  assert.equal(W.doneWords({ restored: [], waiting: 1 }), "1 à décider dans «\u00a0à regarder\u00a0»");
  assert.equal(
    W.doneWords({ undone: 1, still_removed: { cameras: 1, requests: 2 } }),
    "1 changement défait ; une caméra reste supprimée (2 autres demandes)",
  );
  assert.equal(W.doneWords({}), "geste défait");
  // what came between the question and « confirmer » was left alone, and it says so
  assert.equal(
    W.doneWords({ undone: 4, arrived: 1 }),
    "4 changements défaits ; 1 nouveau changement est arrivé, il n’a pas été touché",
  );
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
  assert.deepEqual(shape, { text: "forme\u00a0: ", prior: "demi-boule", after: " → tube" });
  assert.equal(
    W.whatWords({ type: "change", key: "c", day, what: "change", status: "published", line: "height", value: 4.2 })
      .text,
    "hauteur\u00a0: 4 m",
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
  // the same answer again is no change: « 4 m → 4 m » reads as one
  const again = (prior_status: string) =>
    W.whatWords({ type: "change", key: "c", day, status: "published", line: "height", prior: 4,
      prior_status, value: 4.1 });
  assert.deepEqual(again("surveyed"), { text: "hauteur\u00a0: 4 m, comme avant", prior: null, after: null });
  assert.equal(again("assumed").text, "hauteur\u00a0: 4 m, supposition confirmée");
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
  // the team still reads the name it withdrew, here only
  const day = "2026-12-22";
  const gone = { type: "change", key: "c", day, status: "undone" } as const;
  assert.equal(
    W.whatWords({ ...gone, what: "change", line: "name", value: "Nom Retiré" }).text,
    "nom annulé\u00a0: Nom Retiré",
  );
  assert.equal(W.whatWords({ ...gone, what: "add", name: "Nom Un" }).text, "ajout annulé\u00a0: Nom Un");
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
  assert.equal(team("role", { to: "reviewer" }), "avez changé le rôle de bob\u00a0: relecteur·rice");
  assert.equal(
    team("setting", { detail: { key: "contributions_open", value: false } }),
    "avez réglé contributions ouvertes\u00a0: non",
  );
  assert.equal(
    team("threshold", { to: 25, detail: { key: "burst_per_day", from: 20, to: 25 } }),
    "avez changé le seuil rafale\u00a0: 25",
  );
  // « noms » is a yes or no; a name refused or left says which
  assert.equal(
    team("threshold", { to: 1, detail: { key: "names_hold", from: 0, to: 1 } }),
    "avez réglé noms\u00a0: oui",
  );
  assert.equal(
    team("name", { name: "Nom Un", detail: { decision: "refuse" } }),
    "avez refusé le nom «\u00a0Nom Un\u00a0»",
  );
  assert.equal(team("name", { detail: { decision: "keep" } }), "avez laissé un nom");
  // mixed contributions: what they were, each once
  assert.equal(
    team("publish", { n: 4, kinds: ["add", "shape", "verify:not_found", "verify:present"] }),
    "avez accepté 4 changements\u00a0: ajout, forme, suppression, vérification",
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
  // put back to decide: waits as a request never decided on
  assert.equal(note({ type: "change", status: "waiting" }), "en attente");
  assert.equal(note({ type: "group", n: 3, statuses: { waiting: 1, pending: 1, undone: 1 } }),
    "2 en attente · 1 annulé");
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
    "Un compte créé hier a fait 4 changements aujourd’hui (2 communes)\u00a0: 1 modification, 3 vérifications. Aucun sur place.",
  );
  assert.equal(
    lead({ add: 41 }, 41, ["Vénissieux"]),
    "Un compte créé hier a fait 41 changements aujourd’hui (Vénissieux)\u00a0: 41 ajouts. Tous sur place.",
  );
  assert.equal(
    lead({ add: 2 }, 1, ["Lyon"]),
    "Un compte créé hier a fait 2 changements aujourd’hui (Lyon)\u00a0: 2 ajouts. 1 sur place, 1 à distance.",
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
    ["1\u00a0200", "2\u00a0210", "100\u00a0%", "1\u00a0500"],
  );
});

test("a shape nobody read is « non lu », never the data's own word", () => {
  assert.equal(W.valueWord("shape", "unknown"), "non lu");
  assert.equal(W.valueWord("shape", null), "non lu");
  assert.equal(W.valueWord("shape", "dome"), "demi-boule");
  // OpenStreetMap's own shapes, which no answer gives: never their code.
  assert.equal(W.valueWord("shape", "alpr"), "LAPI");
  assert.equal(W.valueWord("shape", "doorbell"), "sonnette");
});

test("an old queue's pieces in the camera sheet's words", () => {
  assert.equal(W.pieceWord({ kind: "shape", answer: "bullet" }), "forme\u00a0: tube");
  assert.equal(W.pieceWord({ kind: "move", move_m: 7 }), "déplacée de 7 m");
  assert.equal(W.pieceWord({ kind: "height", answer: "unknown" }), "hauteur\u00a0: je ne sais pas");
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
    ...["contributions_open", "signups_open", "names_hold"].map((k) => `go.suivi.confirm.close.${k}`),
    ...["maybe", "again"].map((k) => `go.suivi.watch.name.${k}`),
    ...["parts", "parts_close", "parts_left"].map((k) => `go.suivi.journal.${k}`),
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

test("a disagreement's title agrees with its line: « nom changé », « forme changée »", () => {
  const said = (line: string) =>
    render(FR[`go.suivi.watch.disagreement.${line}`] ?? "", { n: 3, days: 1 });
  for (const [line, words] of [
    ["position", "position changée"],
    ["shape", "forme changée"],
    ["owner", "propriétaire changé"],
    ["height", "hauteur changée"],
    ["direction", "direction changée"],
    ["tilt", "inclinaison changée"],
    ["name", "nom changé"],
    ["other", "information changée"],
  ])
    assert.equal(said(line), `${words} 3 fois en 1 jour`, line);
});

test("one is one: no « 1 comptes actifs », no « les 1 autres »", () => {
  const one = (key: string, params: Record<string, number> = { n: 1 }) =>
    render(FR[key] ?? "", params);
  assert.equal(one("go.suivi.watch.burst.adds"), "1 ajout ");
  assert.equal(one("go.suivi.watch.burst.changes"), "1 changement ");
  assert.equal(one("go.suivi.accounts.title"), "comptes · 1 actif");
  assert.equal(one("go.suivi.accounts.more"), "l’autre →");
  assert.equal(one("go.suivi.journal.more"), "l’autre →");
  assert.equal(one("go.suivi.journal.parts"), "le geste →");
  assert.equal(one("go.suivi.act.sweep_keep"), "tout annuler, sauf la confirmée");
  assert.equal(
    render(FR["go.suivi.done.sweep"], { n: 1, of: "de Ana" }),
    "1 changement de Ana annulé",
  );
  assert.equal(
    render(FR["go.suivi.done.sweep_kept"], { n: 2, of: "de Ana", kept: 1 }),
    "2 changements de Ana annulés\u00a0; 1 confirmé reste",
  );
  assert.equal(
    render(FR["go.suivi.effect.count"], { n: 1, removals: 0 }),
    "1 changement.",
  );
});

test("the templates select by data-go hooks, and write no inline <style> nor <script>", () => {
  for (const f of ["frame.html", "regarder.html", "journal.html", "comptes.html", "reglages.html", "matin.html", "confirme.html"]) {
    const html = SRC(f);
    assert.ok(!/<style|<script/i.test(html), f);
    assert.ok(/data-go="suivi\./.test(html), f);
  }
});

test("an arrondissement by its short name, wherever a row says a place", () => {
  const label = { street: "Rue des Essais", commune: "Paris 9e Arrondissement", kind: null };
  assert.equal(W.placeWord(label, true), "Rue des Essais, Paris 9e");
  assert.equal(W.placeWord({ ...label, street: null }), "Paris 9e");
  const e = { key: "k", day: "2026-12-23", commune: "Lyon 2e Arrondissement" } as const;
  assert.equal(W.whereEntry({ ...e, type: "group" }), "Lyon 2e");
  assert.equal(W.whereEntry({ ...e, type: "change" }), "Lyon 2e");
  const burst = { created: "hier", day: "hier", changes: 1, byWhat: { add: 1 }, onSite: 0 };
  assert.match(W.burstLead({ ...burst, communes: ["Marseille 1er Arrondissement"] }), /\(Marseille 1er\)/);
});

test("an account blocked or limited says so in the list", () => {
  assert.equal(W.accessWords({ disabled: false, daily_limit: null }), "");
  assert.equal(W.accessWords({ disabled: true, daily_limit: null }), "bloqué");
  assert.equal(W.accessWords({ disabled: true, daily_limit: 20 }), "bloqué · 20 par jour au plus");
});
