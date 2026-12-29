// The suivi's words and sheets (src/go/suivi/words.ts, sheets.ts; boards V-Suivi-*): what each
// row, question and answer says, built from the API's answers. The browser side (each tab, each
// gesture and its undoing) is bench/smoke-suivi.mjs, the map's marks suivi-place.test.ts.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";
import type {
  Account,
  CameraView,
  Change,
  ChangeSheet,
  Effect,
  Gesture,
  Info,
  LineValue,
  OpenItem,
} from "../src/go/suivi/api.ts";
import { render } from "../src/messages.ts";

// The sheets import the catalogue as Vite does (no extension, JSON without an attribute).
register("./index-flag-hooks.mjs", import.meta.url);
const W = await import("../src/go/suivi/words.ts");
const { levelOf, shown } = await import("../src/go/suivi/field.ts");
const { errorWord, gestureLine, made, resting, unanswered } = await import("../src/go/suivi/gestes.ts");
const refused = (status: number, code: string) => Object.assign(new Error(code), { status, code });
const { itemSheet, changeSheet, accountSheet, gestureSheet, limitAsks } = await import(
  "../src/go/suivi/sheets.ts"
);

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const DIR = new URL("../src/go/suivi/", import.meta.url);
const SRC = (f: string) => readFileSync(new URL(f, DIR), "utf8");
const NB = "\u00a0";
const TODAY = "2026-12-26";
const C = { today: TODAY, admin: true };
const X = (e: Partial<Effect>, n = 1): Effect => ({ off: {}, on: {}, wait: {}, lost: {}, n, ...e });

/** The text of a rich value, its links included. */
const flat = (r: unknown): string =>
  typeof r === "string"
    ? r
    : Array.isArray(r)
      ? r.map(flat).join("")
      : r && typeof r === "object"
        ? flat(Object.values(r)[0] && "text" in Object(Object.values(r)[0]) ? Object(Object.values(r)[0]).text : Object.values(r)[0])
        : "";
const ana = { id: "a", pseudonym: "ana", public: true };
const bob = { id: "b", pseudonym: "bob", public: false };
const said = (account: typeof ana, on_site = true, day = "2026-12-25") => ({ account, on_site, day });
const v = (value: unknown, status: LineValue["status"] = value == null ? "empty" : "surveyed") => ({
  value,
  status,
});
const field = (d: number) => ({
  type: "FeatureCollection" as const,
  features: [
    {
      type: "Feature" as const,
      properties: { lv: 2, b: 1 },
      geometry: {
        type: "Polygon" as const,
        coordinates: [[[2, 48], [2 + d, 48], [2 + d, 48 + d], [2, 48]]],
      },
    },
  ],
});
const camera = (id: string, name: string, more: Partial<CameraView> = {}): CameraView => ({
  camera: id,
  name,
  kind: "dome",
  at: [2.35, 48.85],
  lines: {
    position: v([2.35, 48.85]),
    shape: v("dome"),
    owner: v(null),
    height: v(null),
    direction: v([120]),
    tilt: v(null),
  },
  surveyed: { n: 3, of: 6 },
  osm: false,
  osm_month: null,
  added: true,
  removed: false,
  hidden: false,
  bands: field(0.0002),
  ...more,
});
const LABEL = { street: "rue de Brest", commune: "Lyon 2e Arrondissement" };
const item = (type: OpenItem["type"], sheet: unknown, more: Partial<OpenItem> = {}): OpenItem =>
  ({
    type,
    key: `${type}:k`,
    day: TODAY,
    camera: "c1",
    label: LABEL,
    account: ana,
    facts: {},
    detail: null,
    dismiss: { alert: type, subject: "s", day: TODAY },
    seen: "mark",
    sheet,
    ...more,
  }) as OpenItem;
const info = (more: Partial<Info>): Info => ({
  uuid: "u1",
  what: "change",
  line: "direction",
  value: [120],
  before: [20],
  before_status: "surveyed",
  status: "published",
  on_site: true,
  ...more,
});
const change = (infos: Info[], more: Partial<ChangeSheet> = {}): ChangeSheet => ({
  type: "change",
  key: "change:k",
  day: TODAY,
  camera: "c1",
  what: "edit",
  new: true,
  number: 1,
  name: "Méduse Patiente",
  kind: "dome",
  label: LABEL,
  account: ana,
  on_site: true,
  standing: infos.length,
  infos,
  before: camera("c1", "Méduse Patiente", { bands: field(0.0003) }),
  after: camera("c1", "Méduse Patiente"),
  now: null,
  since: false,
  gone: false,
  deleted: null,
  unchanged: [],
  undo: { uuids: infos.map((i) => i.uuid), effect: X({ off: { change: infos.length } }) },
  restore: { uuids: [], effect: X({}, 0), own: 0, locked: false, merged: 0 },
  ...more,
});

// --- the page --------------------------------------------------------------------------------

test("a reviewer opens « à trancher » and « changements », an administrator those and three more", () => {
  assert.deepEqual(W.tabsFor("reviewer", false), ["watch", "changes"]);
  assert.deepEqual(W.tabsFor("admin", false), ["watch", "changes", "accounts", "stats", "settings"]);
  // the register's reports, one more tab in a build with the index only
  assert.deepEqual(W.tabsFor("reviewer", true), ["watch", "changes", "registre"]);
});

test("the day, never the hour", () => {
  assert.equal(W.daysBetween("2026-12-01", "2026-12-18"), 17);
  assert.equal(W.daysBetween("2026-02-28", "2026-03-01"), 1);
  const said = (day: string, short = false) => W.dayWord(day, "2026-12-18", short);
  assert.equal(said("2026-12-18"), "aujourd’hui");
  assert.equal(said("2026-12-18", true), "auj.");
  assert.equal(said("2026-12-17"), "hier");
  assert.equal(said("2026-12-16"), "avant-hier");
  assert.equal(said("2026-12-12"), `il y a 6${NB}j.`);
  assert.equal(said("2026-10-02"), "oct. 2026");
  // a day ahead of the server's (a clock off): today, never « dans »
  assert.equal(said("2026-12-19"), "aujourd’hui");
  assert.equal(W.monthWord(null), "date inconnue");
});

test("an arrondissement by its short name, its number never alone on a line", () => {
  assert.equal(flat(W.placeRich(LABEL)), `rue de Brest, Lyon${NB}2e`);
  assert.equal(flat(W.placeRich({ street: null, commune: "Paris 9e Arrondissement" })), `Paris${NB}9e`);
  assert.equal(flat(W.placeRich(null)), "lieu inconnu");
});

// --- values ----------------------------------------------------------------------------------

test("a value nobody surveyed is « non relevée », never the data's own word", () => {
  for (const [line, value] of [
    ["shape", "unknown"],
    ["shape", "toString"],
    ["owner", { class: "unknown" }],
    ["height", null],
    ["direction", []],
    ["tilt", null],
  ] as const) {
    const said = W.sayValue(line, value);
    assert.ok(said.none, line);
    assert.equal(said.text, "non relevée", line);
  }
  // a guess of the map is told as one; a camera that sees all round says so
  assert.deepEqual(
    [W.sayValue("height", 4, "assumed").text, W.sayValue("height", 4, "assumed").small],
    [`~4${NB}m`, "supposée"],
  );
  assert.equal(W.sayValue("height", 7).text, `6${NB}m et +`);
  assert.equal(W.sayValue("direction", null, "offered").rose, "all");
  assert.equal(W.sayValue("direction", [120]).text, "sud-est");
});

test("a sign and a word for everything an information did", () => {
  const of = (what: Info["what"]) => [W.signOf(what).sign, W.signOf(what).word];
  assert.deepEqual(of("add"), ["+", "ajout"]);
  assert.deepEqual(of("change"), ["≠", "changement"]);
  assert.deepEqual(of("confirm"), ["✓", "confirmation"]);
  assert.deepEqual(of("seen"), ["✓", "confirmation"]);
  assert.deepEqual(of("removed"), ["≠", "suppression"]);
  assert.equal(W.infoWord(info({ line: "position", m: 8 })), `position, 8${NB}m`);
});

// --- « à trancher » --------------------------------------------------------------------------

const pair = (keep: unknown[], more: Partial<CameraView> = {}) =>
  item(
    "duplicate",
    {
      sides: [
        { ...camera("c1", "Méduse Patiente"), side: "a", arrived: said(ana) },
        {
          ...camera("c2", "Méduse Discrète", {
            lines: { ...camera("c2", "").lines, height: v(4), direction: v([195]) },
            ...more,
          }),
          side: "b",
          arrived: said(bob),
        },
      ],
      differ: ["direction", "height"],
      alike: ["shape", "owner", "tilt"],
      keep,
    },
    { facts: { m: 3 } },
  );
const keeps = (keep: string, drop: string, take: string[], allowed = true) => ({
  keep,
  drop,
  allowed,
  why_not: null,
  take,
  renamed: null as string | null,
  seen: "m",
});

test("a duplicate: what differs in rows, what is alike in one line, each button says what it takes", () => {
  const s = itemSheet(pair([keeps("c1", "c2", ["height"]), keeps("c2", "c1", [])]), C);
  assert.equal(flat(s.sub), `rue de Brest, Lyon${NB}2e · 3${NB}m d’écart`);
  assert.deepEqual(
    s.table?.rows.map((r) => [r.sign, r.signWord, r.name]),
    [
      ["≠", "différent", "direction"],
      ["≠", "différent", "hauteur"],
      ["≠", "différent", "arrivée"],
    ],
  );
  assert.match(flat(s.notes[0].text), /^forme demi-boule · propriétaire non relevé · /);
  assert.deepEqual(
    s.acts.map((a) => [a.word, a.small ?? ""]),
    [
      ["ce sont deux caméras", ""],
      ["garder A", "+ hauteur de B"],
      ["garder B", ""],
      ["supprimer les deux", ""],
    ],
  );
  // dots and hatching: the fields are told apart without their colour
  assert.deepEqual(s.scene?.fields.map((f) => f.look), [1, 2]);
  assert.deepEqual(s.scene?.pins.map((p) => p.letter), ["A", "B"]);
  // what leaves the map is said before it does, and where it is undone
  assert.match(s.acts[1].ask ?? "", /B, «\u00a0Méduse Discrète\u00a0», quittera la carte.*hauteur.*changements/);
});

test("against a camera of OpenStreetMap: kept as it is, or with the other's answers", () => {
  const s = itemSheet(
    pair([keeps("c1", "c2", ["height", "direction"]), keeps("c2", "c1", [], false)]),
    C,
  );
  assert.deepEqual(
    s.acts.slice(1, -1).map((a) => [a.word, a.small ?? "", (a.body as { answers: boolean }).answers]),
    [
      ["garder A", "", false],
      ["garder A", "+ hauteur et direction de B", true],
    ],
  );
  assert.match(s.acts[1].ask ?? "", /ne seront pas reprises/);
});

test("« supprimer la caméra » on every sheet, on the right, without a question", () => {
  const sheets = [
    itemSheet(pair([keeps("c1", "c2", []), keeps("c2", "c1", [])]), C),
    itemSheet(item("disagreement", { line: "height", opinions: [] }), C),
    itemSheet(
      item("name", {
        view: camera("c1", "X"), why: ["person"], today: { name: "X", drawn: true, said: null },
        proposed: { name: "Y", said: said(ana) },
      }),
      C,
    ),
    changeSheet(change([info({})]), C),
  ];
  const last = sheets.map((s) => s.acts.at(-1));
  assert.deepEqual(last.map((a) => [a?.path, a?.cls, a?.ask]), sheets.map(() => ["suivi/delete", "q end", undefined]));
  assert.deepEqual(last.map((a) => (a?.body as { cameras: string[] }).cameras), [["c1", "c2"], ["c1"], ["c1"], ["c1"]]);
  // gone already: nothing to delete
  const gone = changeSheet(change([info({})], { gone: true }), C);
  assert.ok(!gone.acts.some((a) => a.path === "suivi/delete"));
});

const DELETED = {
  type: "team", key: "t30", day: TODAY, new: true, camera: "c1", cameras: 1, label: LABEL, actor: "rev",
  you: true, action: "hide", name: "Méduse", n: 1, account: null, to: null, detail: { suivi: true },
  seqs: [30], undoable: true, reversed: false, effect: X({}, 0), view: camera("c1", "Méduse"),
  arrived: { osm: true, by: null }, named_by: said(ana), points: [], left: 0,
};

test("a deleted camera: what it bore, where it came from, and one gesture, « remettre la caméra »", () => {
  const s = gestureSheet(DELETED as never, C);
  assert.equal(s.title, "Méduse");
  assert.equal(flat(s.sub), `supprimée par vous, aujourd’hui · rue de Brest, Lyon${NB}2e`);
  assert.deepEqual(s.notes.map((n) => [n.b, flat(n.text)]), [
    ["ce qu’elle portait", "demi-boule · 3 / 6 relevés · nommée par ana"],
    ["arrivée par", "OpenStreetMap, où elle reste"],
  ]);
  assert.deepEqual(s.acts.map((a) => [a.word, a.cls, a.path, a.ask]), [
    ["remettre la caméra", "pri", "suivi/reverse", undefined],
  ]);
  assert.deepEqual(s.scene?.pins.map((p) => [p.look, p.label]), [["gone", "Méduse, supprimée"]]);
  assert.deepEqual(s.scene?.fields.map((f) => f.look), [0]);
  const did = (r: object) => (s.acts[0].done as (r: object) => string)(r);
  assert.equal(did({ cameras: 1 }), "caméra revenue sur la carte");
  assert.equal(did({ next_data: 1 }), "la caméra reviendra avec les prochaines données");
  assert.equal(did({ add_undone: 1 }), `la caméra n’est pas revenue${NB}: son ajout avait été annulé`);
  assert.equal(
    did({ cameras: 1, add_undone: 1 }),
    `caméra revenue sur la carte ; la caméra n’est pas revenue${NB}: son ajout avait été annulé`,
  );
  // a request granted, the same words
  const asked = gestureSheet({ ...DELETED, action: "removal", detail: { decision: "remove" }, effect: X({ off: { removal: 1 } }) } as never, C);
  assert.equal((asked.acts[0].done as (r: object) => string)({ undone: 1 }), "caméra revenue sur la carte");
  // put back since: the plain sheet of a gesture, and the camera may be deleted again
  const back = gestureSheet({ ...DELETED, undoable: false, reversed: true } as never, C);
  assert.deepEqual(back.acts.map((a) => a.id), ["delete-camera"]);
  // its earlier changes offer nothing else than « remettre »
  const before = changeSheet(change([info({})], { deleted: { gesture: "t30", seq: 30 } }), C);
  assert.deepEqual(before.acts.map((a) => a.id), ["put-back", "account"]);
  assert.deepEqual(before.acts[0].body, { seqs: [30] });
  const two = changeSheet(
    change([info({ uuid: "u1" }), info({ uuid: "u2" })], { deleted: { gesture: "t30", seq: 30 } }),
    C,
  );
  assert.deepEqual(two.table?.rows.map((r) => r.act), [null, null], "nor line by line");
});

test("why a camera is off the map: said, changed both ways, and asked before one someone asked for comes back", () => {
  const wrong = gestureSheet({ ...DELETED, why: "wrong", may_say: true } as never, C);
  const asked = gestureSheet({ ...DELETED, why: "asked", may_say: true } as never, C);
  const why = (s: typeof wrong) => flat(s.notes.find((n) => n.b === "raison")?.text ?? "");
  assert.deepEqual([why(wrong), why(asked)], ["fausse ou en double", "à la demande de quelqu’un"]);
  assert.deepEqual(wrong.acts.map((a) => [a.word, a.cls, a.path, a.body, a.ask]), [
    ["remettre la caméra", "pri", "suivi/reverse", { seqs: [30] }, undefined],
    ["plutôt à la demande de quelqu’un", "q end", "suivi/why", { cameras: ["c1"], why: "asked" }, undefined],
  ]);
  assert.deepEqual(asked.acts.map((a) => [a.word, a.body]), [
    ["remettre la caméra", { seqs: [30], asked: true }],
    ["plutôt fausse ou en double", { cameras: ["c1"], why: "wrong" }],
  ]);
  assert.match(asked.acts[0].ask ?? "", /^Quelqu’un a demandé/);
  // from a change of hers too, which says it
  const before = changeSheet(change([info({})], { deleted: { gesture: "t30", seq: 30, why: "asked" } }), C);
  assert.deepEqual(before.acts[0].body, { seqs: [30], asked: true });
  assert.ok(before.acts[0].ask);
  assert.equal(flat(before.notes.find((n) => n.b === "depuis")?.text ?? ""), "la caméra a été supprimée · à la demande de quelqu’un");
  // what is said once it is done offers the other, whichever stands, for both of a duplicate
  const [gone] = gestureSheet({ ...DELETED, undoable: false, reversed: true, why: "wrong" } as never, C).acts;
  assert.deepEqual([gone.offers?.word, gone.offers?.body], ["à la demande de quelqu’un", { cameras: ["c1"], why: "asked" }]);
  assert.equal(gone.offers?.offers?.word, "fausse ou en double");
  assert.equal(gone.offers?.done, `raison${NB}: à la demande de quelqu’un`);
  // whichever way it left the map: a request granted, said gone or wrong; the API says when
  const granted = gestureSheet(
    { ...DELETED, action: "removal", detail: { decision: "remove" }, may_say: true } as never, C);
  assert.deepEqual(granted.acts.map((a) => a.word), ["remettre la caméra", "plutôt à la demande de quelqu’un"]);
  assert.deepEqual(gestureSheet({ ...DELETED, why: "wrong" } as never, C).acts.map((a) => a.id), ["put-back"]);
  // off by the older way: an administrator's to put back, anyone's to say why
  const older = { why: "asked", may_say: true, admin: true };
  assert.deepEqual(gestureSheet({ ...DELETED, ...older, undoable: false } as never, { ...C, admin: false }).acts.map((a) => a.body), [
    { cameras: ["c1"], why: "wrong" },
  ]);
  const since = (admin: boolean) =>
    changeSheet(change([info({})], { deleted: { gesture: "t30", seq: 30, why: "asked", admin: true } }), { ...C, admin })
      .acts.some((a) => a.id === "put-back");
  assert.deepEqual([since(true), since(false)], [true, false]);
  // a request about to be granted: once done, its reason may be the other
  const [remove] = itemSheet(
    item("removal", { view: camera("c1", "X"), gone: [], saw: [], osm: null, named_by: null }), C).acts;
  assert.deepEqual(remove.offers?.body, { cameras: ["c1"], why: "asked" });
  // two cameras told apart again, when someone asked for one: the question first
  const merge = { ...DELETED, action: "merge", detail: { kept: "c1", dropped: "c2" }, effect: X({ on: { add: 1, change: 2 } }) };
  const apart = (why?: string) =>
    gestureSheet({ ...merge, why } as never, C).acts.find((a) => a.path === "suivi/reverse");
  assert.deepEqual(apart("asked")?.body, { seqs: [30], asked: true });
  const [back, rest] = ["Une caméra retirée à la demande de quelqu’un reviendra sur la carte.", "2 modifications seront publiées de nouveau."];
  assert.equal(apart("asked")?.ask, `${back} ${rest}`); // said once
  assert.equal(gestureSheet({ ...merge, why: "asked", effect: X({ on: { add: 1 } }) } as never, C).acts[0].ask, back);
  assert.deepEqual(apart()?.body, { seqs: [30] });
  // the team's words of it, and of what a contributor asked for as wrong: not « disparue »
  const say = (over: object) => W.teamWords({ ...DELETED, ...over } as never);
  assert.equal(say({ why: "asked" }), "vous avez supprimé une caméra, à la demande de quelqu’un");
  assert.equal(say({ action: "removal", detail: { decision: "remove" }, why: "wrong" }), "vous avez supprimé une caméra, fausse ou en double");
  assert.equal(say({ action: "removal", detail: { decision: "remove" } }), "vous avez supprimé une caméra signalée disparue");
  assert.equal(say({ action: "removal", detail: { decision: "keep" }, why: "wrong" }), "vous avez gardé une caméra dite fausse ou en double");
  // the contributor's own line: what he asked, never « introuvable », nor where he stood
  const his = { line: null, what: "removed", value: "not_found", on_site: false } as const;
  const line = (over: object) =>
    changeSheet(change([info({ ...his, ...over })], { what: "removal", on_site: false }), C);
  assert.match(flat(line({ request: true }).sub), /^dite fausse ou en double par ana, aujourd’hui ·/);
  assert.match(flat(line({}).sub), /^dite introuvable par ana, aujourd’hui, à distance ·/);
  assert.equal(W.infoWord({ ...info(his), request: true }), "fausse ou en double");
  // another page had changed it meanwhile
  assert.match(errorWord(refused(409, "asked")), /appuyez encore/);
});

test("limiting to nothing, and lifting it, ask the password; any other cap a word, or nothing", () => {
  const asks = (was: number | null, n: number | null) =>
    limitAsks({ pseudonym: "nox", daily_limit: was } as never, n);
  assert.deepEqual(asks(null, null), {});
  assert.deepEqual(asks(5, null), {});
  assert.deepEqual(Object.keys(asks(null, 3)), ["ask"]);
  for (const [was, n] of [[null, 0], [5, 0], [0, 3], [0, null]] as const)
    assert.deepEqual(Object.keys(asks(was, n)), ["grave"], `${was} -> ${n}`);
  assert.deepEqual(asks(0, null).grave, {
    title: "débloquer nox", what: "nox pourra de nouveau contribuer.", verb: "débloquer",
  });
});

test("a deleted camera a build left out since: what its line kept, and when it would come back", () => {
  const left = {
    ...DELETED, view: null, arrived: undefined, named_by: undefined, next_data: true,
    bore: { name: "Méduse", kind: "dome", owner: "public" },
  };
  const s = gestureSheet(left as never, C);
  assert.equal(s.title, "Méduse");
  assert.equal(flat(s.sub), `supprimée par vous, aujourd’hui · rue de Brest, Lyon${NB}2e`);
  assert.deepEqual(s.notes.map((n) => [n.b, flat(n.text)]), [
    ["ce qu’elle portait", "demi-boule · publique"],
    ["remettre la caméra", "la caméra reviendra avec les prochaines données"],
  ]);
  assert.deepEqual(s.acts.map((a) => a.id), ["put-back"]);
  assert.equal(s.scene, null);
  // a name refused since, an owner nobody knows
  const bare = { ...left, bore: { name: null, kind: "dome", owner: null } };
  const b = gestureSheet(bare as never, C);
  assert.deepEqual([b.title, flat(b.notes[0].text)], ["caméra", "demi-boule"]);
  const blank = { ...left, bore: { name: "Méduse", kind: "unknown", owner: "unknown" } };
  assert.deepEqual(gestureSheet(blank as never, C).notes.map((n) => n.b), ["remettre la caméra"]);
  // put back: it waits for them
  const back = gestureSheet({ ...left, undoable: false, reversed: true } as never, C);
  assert.deepEqual(back.notes.at(-1), { b: "depuis", text: "la caméra reviendra avec les prochaines données" });
  assert.deepEqual(back.acts, []);
});

test("after a gesture, its row's buttons and the next one's rest: a double press acts once", () => {
  const rest = { key: "b", until: 1700 };
  assert.equal(resting(rest, "b", 1000), true);
  assert.equal(resting(rest, "b", 1699), true);
  assert.equal(resting(rest, "b", 1700), false);
  assert.equal(resting(rest, "c", 1000), false, "another row, chosen since");
  assert.equal(resting(null, "b", 1000), false);
  // the second click of a double one, however late
  assert.equal(resting(null, "b", 9000, 2), true);
  assert.equal(resting(null, "b", 9000, 1), false);
  assert.equal(resting(null, "b", 9000, 0), false, "the keyboard's");
});

test("a removal: who says it left, who saw it, then what it bears; one filled button", () => {
  const s = itemSheet(
    item("removal", {
      view: camera("c1", "Méduse Patiente"),
      gone: [{ ...said(ana), explicit: false }, { ...said(bob, false), explicit: true }],
      saw: [{ ...said(bob), what: "seen" }],
      osm: { month: "2022-03", edited: false },
      named_by: null,
    }),
    C,
  );
  assert.deepEqual(
    s.votes.map((x) => `${x.who} ${x.what}`),
    [
      "ana ne l’a plus vue, sur place",
      "bob la dit fausse ou en double",
      "bob l’a vue, sur place",
      "OpenStreetMap relevée",
    ],
  );
  assert.deepEqual(s.acts.map((a) => [a.word, a.cls ?? "", !!a.ask]), [
    // Put back in one click: done at once, without a question.
    ["supprimer la caméra", "pri", false],
    ["garder", "", false],
  ]);
});

test("« à trancher »: who no longer saw it, from where; who says it wrong, without a place", () => {
  const row = (f: object) => flat(W.removalWord(f as never));
  assert.equal(row({ people: 1, on_site: 0, remote: 0, requests: 1 }), "1 personne, fausse ou en double");
  assert.equal(row({ people: 1, on_site: 0, remote: 1, requests: 0 }), "1 personne, à distance");
  assert.equal(
    row({ people: 3, on_site: 1, remote: 1, requests: 1 }),
    "2 personnes, 1 sur place, 1 à distance · fausse ou en double",
  );
});

test("a disagreement: a value said twice keeps one number, one button and one field", () => {
  const opinion = (value: number, who: (typeof ana)[], source = "people", bands = field(value / 1e6)) => ({
    keep: `k${value}${source}`,
    value: [value],
    source,
    month: source === "osm" ? "2025-06" : null,
    said: who.map((w) => said(w)),
    current: false,
    view: camera("c1", "X", { bands }),
  });
  const s = itemSheet(
    item(
      "disagreement",
      { line: "direction", opinions: [opinion(20, [], "osm"), opinion(110, [bob]), opinion(20, [ana])] },
      { facts: { changes: 3, first_day: "2026-12-25" } },
    ),
    C,
  );
  assert.equal(s.title, "désaccord sur la direction");
  assert.match(flat(s.sub), /3 changements en 2 jours$/);
  assert.deepEqual(s.votes.map((x) => [x.n, x.who]), [
    ["1", "est · 110°"],
    ["2", "nord · 20°"],
    ["2", "nord · 20°"],
  ]);
  assert.deepEqual(s.acts.map((a) => a.word), [
    "garder 1 · est", "garder 2 · nord", "c’est normal", "supprimer la caméra",
  ]);
  assert.deepEqual(s.scene?.fields.map((f) => [f.look, f.tag]), [[1, "1"], [2, "2"]]);
});

test("a field a wall hides is said, since the map cannot show it", () => {
  const removal = (bands: CameraView["bands"]) =>
    itemSheet(
      item("removal", { view: camera("c1", "X", { bands }), gone: [], saw: [], osm: null, named_by: null }),
      C,
    ).notes.map((n) => flat(n.text));
  assert.ok(removal(field(0.00001)).some((x) => /un mur est juste devant/.test(x)));
  assert.ok(!removal(field(0.0002)).some((x) => /mur/.test(x)));
});

test("a burst: how many, where, the streets' bars, and how many the button takes", () => {
  const s = itemSheet(
    item(
      "burst",
      {
        points: [{ camera: "c", at: [4, 45], undone: false, confirmed: true }],
        left: 0,
        cameras: 41,
        undone: 0,
        confirmed: 2,
        streets: { first: [{ street: "rue Paul-Bert", n: 14 }, { street: "avenue X", n: 7 }], others: 7, none: 0 },
        communes: [{ commune: "Vénissieux", n: 41 }],
        daily_limit: null,
      },
      { facts: { changes: 41, on_site: 0 }, detail: { by_what: { add: 41 } }, account: { ...bob, created_on: "2026-12-25" } as never },
    ),
    C,
  );
  assert.equal(flat(s.sub), "41 ajouts aujourd’hui, à Vénissieux · compte créé hier");
  assert.deepEqual(s.bars.map((b) => [b.name, b.pct]), [
    ["rue Paul-Bert", "100%"],
    ["avenue X", "50%"],
    ["autres rues", "50%"],
  ]);
  assert.equal(s.acts[0].word, "tout annuler, sauf les 2 confirmées");
  // over ten, the password: its window says it, no question in place before
  assert.equal(s.acts[0].ask, undefined);
  assert.match(s.acts[0].grave?.what ?? "", /^39 changements de bob/);
  assert.equal(s.acts[0].grave?.verb, "annuler les 39");
  // an account already limited is not offered it twice
  assert.deepEqual(s.acts.map((a) => a.id), ["sweep", "limit", "dismiss"]);
});

test("a burst of deletion requests: set aside in one gesture, only them for an account no longer new", () => {
  const whole = (n: number, asked: number, only: "removal" | null) =>
    itemSheet(
      item(
        "burst",
        { points: [], left: 0, cameras: n, undone: 0, confirmed: 0, streets: { first: [], others: 0, none: 0 }, communes: [], daily_limit: null },
        { only, facts: { changes: n, on_site: 0 }, detail: { by_what: { removal: asked }, asked }, account: bob as never },
      ),
      C,
    );
  const sheet = (...a: Parameters<typeof whole>) => whole(...a).acts[0];
  const facts = (...a: Parameters<typeof whole>) => whole(...a).facts.map((f) => f.dt);
  const only = sheet(12, 12, "removal");
  assert.match(only.grave?.what ?? "", /^12 demandes de suppression de bob seront écartées\./);
  assert.equal((only.body as { only?: string }).only, "removal");
  assert.ok(!facts(12, 12, "removal").includes("sur place"), "nobody was asked where");
  assert.ok(facts(15, 3, null).includes("sur place"));
  const both = sheet(15, 3, null);
  assert.match(both.grave?.what ?? "", /^12 changements de bob .* 3 demandes de suppression de bob/);
  assert.ok(!("only" in (both.body as object)));
  const swept = (detail: object, n: number) =>
    W.teamWords({ ...DELETED, action: "sweep", account: "bob", n, detail } as never);
  assert.equal(swept({ undone: 0, refused: 2 }, 2), "vous avez écarté 2 demandes de suppression de bob");
  assert.equal(swept({ undone: 1 }, 1), "vous avez annulé un changement de bob");
  assert.equal(W.burstWord({ changes: 12, adds: 0, on_site: 0 }, "removal"), "12 suppressions demandées");
  assert.match(W.burstWord({ changes: 41, adds: 41, on_site: 0 }), /^41 ajouts, /);
  assert.equal(W.doneWords({ refused: 12 }), "12 demandes de suppression écartées");
  assert.equal(W.doneWords({ undone: 2, refused: 1 }), "2 changements annulés ; 1 demande de suppression écartée");
});

test("whoever added or changed a camera, on its removal's sheet: every word the API may say of them", () => {
  // the API's own list (lacarte/api/moves.py WHAT), less the request the sheet is about
  const api = readFileSync(new URL("../../pipeline/lacarte/api/moves.py", import.meta.url), "utf8");
  const words = [...(api.match(/^WHAT = \([\s\S]*?^\)/m)?.[0] ?? "").matchAll(/(?:THEN|ELSE) '(\w+)'/g)];
  const saw = words.map((m) => m[1]).filter((w) => w !== "removal");
  assert.deepEqual(saw, ["add", "seen", "change"]);
  const s = itemSheet(
    item("removal", {
      view: camera("c1", "X"),
      gone: [{ ...said(ana), explicit: false }],
      saw: saw.map((what) => ({ ...said(bob), what })),
      osm: { month: "2022-03", edited: true },
      named_by: null,
    }),
    C,
  );
  for (const v of s.votes) assert.doesNotMatch(v.what, /go\./);
});

// --- « changements » -------------------------------------------------------------------------

test("a change: before struck, after, each information undone alone or all at once", () => {
  const s = changeSheet(
    change([
      info({ uuid: "u1" }),
      info({ uuid: "u2", what: "add", line: "height", value: 4, before: null, before_status: "empty" }),
      info({ uuid: "u3", what: "confirm", line: "shape", value: "dome", before: "dome" }),
    ]),
    C,
  );
  assert.deepEqual(
    s.table?.rows.map((r) => [r.sign, r.name, r.note, r.cells[0].text, r.cells[0].cls, r.cells[1].text]),
    [
      ["≠", "direction", "changement", "nord", "old", "sud-est"],
      ["+", "hauteur", "ajout", "non relevée", "no", `~4${NB}m`],
      // confirmed as it stood: nothing was replaced, nothing is struck
      ["✓", "forme", "confirmation", "demi-boule", "", "demi-boule"],
    ],
  );
  assert.deepEqual(s.table?.rows.map((r) => r.act?.word), ["annuler", "annuler", "annuler"]);
  assert.deepEqual(s.acts.map((a) => a.word), [
    "annuler les 3", "voir le compte d’ana", "supprimer la caméra",
  ]);
  assert.ok(s.acts[0].ask && s.table?.rows[0].act?.ask);
  // the old field in dashes, the new one in dots, both named
  assert.deepEqual(s.scene?.fields.map((f) => [f.look, f.tag]), [[0, "avant"], [1, "après"]]);
  // the accounts are an administrator's: a reviewer is not led there
  assert.deepEqual(
    changeSheet(change([info({})]), { ...C, admin: false }).acts.map((a) => a.word),
    ["annuler ce changement", "supprimer la caméra"],
  );
});

test("a camera moved: both places on the map, and how far", () => {
  const s = changeSheet(
    change([info({ line: "position", m: 48, value: null, before: null })], {
      before: camera("c1", "X", { at: [2.36, 48.85], bands: field(0.0003) }),
    }),
    C,
  );
  assert.equal(s.scene?.gap?.text, `48${NB}m`);
  assert.deepEqual(s.scene?.pins.map((p) => p.look), ["sel", "far"]);
  assert.equal(s.table?.rows[0].cells[1].text, `48${NB}m plus loin`);
});

test("an add: what was surveyed, the nearest camera, one gesture", () => {
  const added = info({ what: "added", line: null, value: null, before: null });
  const s = changeSheet(
    change([added], { what: "add", before: null, nearest: { ...camera("c9", "Cyclope"), m: 12 } }),
    C,
  );
  assert.deepEqual(s.table?.rows.map((r) => [r.sign, r.name]), [["+", "forme"], ["+", "direction"]]);
  assert.equal(flat(s.notes[0].text), `Cyclope, à 12${NB}m · demi-boule`);
  assert.deepEqual(s.acts.map((a) => a.word), ["supprimer la caméra", "voir le compte d’ana"]);
  // nothing surveyed: said, not an empty table
  const bare = camera("c1", "X", {
    lines: { position: v([2, 48]), shape: v(null), owner: v(null), height: v(null), direction: v(null), tilt: v(null) },
  });
  const none = changeSheet(change([added], { what: "add", before: null, after: bare, nearest: null }), C);
  assert.equal(none.table, null);
  assert.deepEqual(none.notes.map((n) => flat(n.text)), ["rien", `aucune à moins de 200${NB}m`]);
});

test("a change undone is put back from its line; one its author withdrew is not", () => {
  const undone = info({ status: "undone", undone_by: "team" });
  const s = changeSheet(
    change([undone], {
      undo: { uuids: [], effect: X({}, 0) },
      restore: { uuids: ["u1"], effect: X({ on: { change: 1 } }), own: 0, locked: false, merged: 0 },
    }),
    C,
  );
  assert.equal(s.acts[0].word, "rétablir ce changement");
  // said once, at the head; the value before is in force again, only the other is struck
  assert.match(flat(s.sub), /^annulé par l’équipe · modifiée par ana/);
  assert.deepEqual(s.table?.rows[0].cells.map((c) => [c.cls, c.small]), [["", "20°"], ["old", ""]]);
  const own = changeSheet(
    change([{ ...undone, undone_by: "author" }], {
      undo: { uuids: [], effect: X({}, 0) },
      restore: { uuids: [], effect: X({}, 0), own: 1, locked: false, merged: 0 },
    }),
    C,
  );
  assert.ok(!own.acts.some((a) => a.id === "restore"));
  assert.match(flat(own.notes.at(-1)?.text), /retirée par son auteur·rice/);
});

test("undone, the map shows what is in force; « depuis » is someone's change, not the undoing", () => {
  const off = { status: "undone" as const, undone_by: "team" };
  const [then, today] = [field(0.0002), field(0.0003)];
  const none = { uuids: [], effect: X({}, 0) };
  const edit = change([info(off)], {
    undo: none, after: camera("c1", "X", { bands: then }), now: camera("c1", "X", { bands: today }),
  });
  const s = changeSheet(edit, C);
  assert.deepEqual(s.scene?.fields, [
    { bands: then, look: 0, tag: "annulé" },
    { bands: today, look: 1 },
  ]);
  assert.ok(!s.notes.some((n) => n.b === "depuis"));
  assert.ok(changeSheet({ ...edit, since: true }, C).notes.some((n) => /a encore changé/.test(flat(n.text))));
  // An add undone left the map: its outline alone, and nothing says it twice.
  const add = changeSheet(
    change([info({ ...off, what: "added", line: null })], {
      what: "add", undo: none, before: null, now: null, gone: true, nearest: null,
    }),
    C,
  );
  assert.deepEqual(add.scene?.fields.map((f) => [f.look, f.tag]), [[0, "annulé"]]);
  assert.deepEqual(add.scene?.pins.map((p) => p.look), ["far"]);
  assert.ok(!add.notes.some((n) => n.b === "depuis"));
  // Undone in part: each line says its own.
  const part = changeSheet(change([info(off), info({ uuid: "u2" })]), C);
  assert.equal(part.table?.rows[0].cells[1].small, "annulé par l’équipe");
  assert.ok(!flat(part.sub).includes("annulé"));
});

test("a camera that recognises nobody has its field drawn where it detects, a before and an after at one level", () => {
  const band = (...levels: number[]) => ({
    type: "FeatureCollection" as const,
    features: levels.map((lv) => ({
      type: "Feature" as const,
      geometry: { type: "Polygon" as const, coordinates: [[[lv, 0], [lv, 1], [lv + 1, 1], [lv, 0]]] },
      properties: { lv, b: 1, r: 10 },
    })),
  });
  const levels = (b: ReturnType<typeof band>, level?: number) =>
    shown(b, level).map((f) => f.properties?.lv);
  assert.deepEqual(levels(band(1, 2, 3)), [2]);
  assert.deepEqual(levels(band(1)), [1]);
  assert.deepEqual(shown(null), []);
  // Compared: at the level both have; one without any field changes nothing.
  assert.equal(levelOf([band(1, 2), band(1)]), 1);
  assert.deepEqual(levels(band(1, 2), levelOf([band(1, 2), band(1)])), [1]);
  assert.equal(levelOf([band(1, 2), null, band()]), 2);
});

// --- a gesture sent ----------------------------------------------------------------------------

test("a request given up is no answer in Safari too, which calls it « AbortError »", () => {
  for (const name of ["TimeoutError", "AbortError"]) {
    const late = new DOMException("", name);
    assert.ok(unanswered(late), name);
    assert.equal(errorWord(late), FR["go.suivi.error.slow"], name);
  }
});

test("a refusal is told in words, never by the server's code", () => {
  const late = new DOMException("", "TimeoutError");
  const said = (status: number, code: string, deciding = false) => errorWord(refused(status, code), deciding);
  for (const code of ["no_request", "unknown_camera", "not_an_add", "not_a_name", "unknown_item"])
    for (const status of [404, 409])
      // Decided, by nobody the page knows: it may be her own gesture, finished after the answer
      // was given up (2026-12-26).
      assert.equal(said(status, code, true), "déjà tranchée");
  assert.match(said(409, "changed", true), /rien n’a été fait/);
  for (const e of [refused(418, "teapot"), refused(502, "bad"), new TypeError("x"), late, new Error("y")])
    assert.ok(!/\d|teapot|bad|[xy]$|go\./.test(errorWord(e)), errorWord(e));
  assert.deepEqual(
    [late, new TypeError("x"), refused(504, ""), refused(409, "changed"), null].map(unanswered),
    [true, true, true, false, false],
  );
});

test("a gesture whose answer is lost: its line says whether it was made", () => {
  const s = changeSheet(change([info({}), info({ uuid: "u2" })]), C);
  const undo = s.acts[0];
  const one = s.table?.rows[0].act;
  assert.ok(one && !made(undo, s) && !made(one, s));
  assert.ok(made(one, changeSheet(change([info({ status: "undone" }), info({ uuid: "u2" })]), C)));
  assert.ok(made(undo, null)); // the line is no more
  const role = { id: "role:admin", word: "", sets: { role: "admin" } };
  assert.ok(made(role, s, { role: "admin" } as Account) && !made(role, s, { role: "reviewer" } as Account));
  assert.ok(!made(role, null)); // the account gone: its role was not set
});

test("a disagreement's question counts what is undone, OpenStreetMap's value apart", () => {
  const opinion = (deg: number, source: string) => ({
    keep: `k${deg}`, value: [deg], source, month: null, said: source === "osm" ? [] : [said(ana)],
    current: false, view: null,
  });
  const s = itemSheet(
    item("disagreement", { line: "direction", opinions: [opinion(0, "osm"), opinion(90, "people"), opinion(180, "people"), opinion(270, "people")] }),
    C,
  );
  const people = s.acts.filter((a) => (a.body as { keep?: string }).keep?.match(/k(90|180|270)/));
  assert.equal(people.length, 3);
  for (const a of people)
    assert.match(a.ask ?? "", /les 2 autres valeurs.*Celle d’OpenStreetMap n’est pas touchée/);
  const osm = s.acts.find((a) => (a.body as { keep?: string }).keep === "k0");
  assert.match(osm?.ask ?? "", /les 3 autres valeurs/);
  assert.ok(!/OpenStreetMap/.test(osm?.ask ?? ""));
});

test("a merge says the drawn name it changes, and gives it back undone", () => {
  const keep = { ...keeps("c1", "c2", ["shape"]), renamed: "Cyclope Vigilant" };
  const s = itemSheet(pair([keep, keeps("c2", "c1", [])]), C);
  assert.match(s.acts[1].ask ?? "", /A s’appellera «\u00a0Cyclope Vigilant\u00a0»/);
  // Said once done by the name it bears then, not the one it loses.
  assert.equal(s.acts[1].done, "Cyclope Vigilant gardée, l’autre supprimée");
});

/** A field wide enough to read, recognising (levels 1 and 2) or only detecting. */
const sees = (d: number, ...levels: number[]) => ({
  type: "FeatureCollection" as const,
  features: levels.map((lv) => ({ ...field(d).features[0], properties: { lv, b: 1 } })),
});
const BLIND = "dessiné là où elle voit quelqu’un, sans pouvoir le reconnaître";
const TOO = "dessiné partout où l’on voit quelqu’un, même sans pouvoir le reconnaître";

test("the field's note follows the level drawn and the camera in force", () => {
  const said = (s: { notes: { text: unknown }[] }) =>
    s.notes.map((n) => flat(n.text)).filter((x) => x === BLIND || x === TOO);
  const cam = (bands: CameraView["bands"]) => camera("c1", "X", { bands });
  const removal = (bands: CameraView["bands"]) =>
    itemSheet(
      item("removal", { view: cam(bands), gone: [], saw: [], osm: null, named_by: null }),
      C,
    );
  assert.deepEqual(said(removal(sees(0.0002, 1))), [BLIND]);
  assert.deepEqual(said(removal(sees(0.0002, 1, 2))), []);
  // A height moved to « 6 m et + » then undone: the camera in force recognises.
  const undone = change([info({ line: "height", status: "undone" })], {
    before: cam(sees(0.0002, 1, 2)),
    after: cam(sees(0.0004, 1)),
    now: cam(sees(0.0002, 1, 2)),
  });
  assert.deepEqual(said(changeSheet(undone, C)), [TOO]);
  // A height brought down: blind before, recognising now, both drawn where they detect.
  const lowered = change([info({ line: "height" })], {
    before: cam(sees(0.0004, 1)),
    after: cam(sees(0.0002, 1, 2)),
  });
  assert.deepEqual(said(changeSheet(lowered, C)), [TOO]);
  // A duplicate with one high camera.
  const high = [cam(sees(0.0002, 1, 2)), cam(sees(0.0004, 1))];
  const twin = pair([keeps("c1", "c2", []), keeps("c2", "c1", [])]);
  const sides = (twin.sheet as { sides: CameraView[] }).sides.map((s, i) => ({
    ...s,
    bands: high[i].bands,
  }));
  const both = { ...twin, sheet: { ...(twin.sheet as object), sides } } as OpenItem;
  assert.deepEqual(said(itemSheet(both, C)), [TOO]);
  // A gesture's line draws its camera's field the same way.
  const gesture = {
    type: "team", key: "t25", day: TODAY, new: true, camera: "c1", cameras: 1, label: LABEL,
    actor: "rev", you: true, action: "settle", n: 1, account: null, to: null, detail: {},
    seqs: [25], undoable: true, reversed: false, effect: X({ on: { change: 1 } }),
    view: cam(sees(0.0004, 1)), points: [], left: 0,
  };
  assert.deepEqual(said(gestureSheet(gesture as never, C)), [BLIND]);
  // No field in force (the camera gone from a building, its field not read): nothing is claimed
  // of what it recognises.
  const none = change([info({ line: "height", status: "undone" })], {
    before: cam(sees(0.0002, 1, 2)),
    after: cam(sees(0.0004, 1)),
    now: cam(null as never),
  });
  assert.deepEqual(said(changeSheet(none, C)), [TOO]);
});

test("an add's name is refused from its change, the camera staying", () => {
  const added = info({ what: "added", line: null, value: null, name: "Lou Ravi", erasable: true });
  const s = changeSheet(change([added], { what: "add", before: null }), C);
  const act = s.acts.find((a) => a.path === "suivi/name");
  assert.equal(act?.word, "refuser le nom");
  assert.deepEqual(act?.body, { uuid: "u1", decision: "refuse" });
  assert.match(act?.ask ?? "", /«\u00a0Méduse Patiente|Lou Ravi/);
  assert.ok(act && !made(act, s));
  const after = changeSheet(
    change([{ ...added, erasable: undefined }], { what: "add", before: null }),
    C,
  );
  assert.ok(!after.acts.some((a) => a.path === "suivi/name") && made(act, after));
});

test("a lost answer's gesture is found back on the team's lines", () => {
  const line = (key: string, action: string, more: Record<string, unknown> = {}) =>
    ({ type: "team", key, action, you: true, reversed: false, camera: "c1", account: null,
       detail: {}, ...more }) as never;
  const act = (path: string, body: unknown) => ({ id: "x", word: "", path, body });
  const lines = [
    line("t9", "merge", { you: false }),
    line("t8", "merge", { reversed: true }),
    line("t7", "merge", { camera: "c2" }),
    line("t6", "merge"),
    line("t5", "merge"),
    line("t4", "name", { detail: { decision: "keep" } }),
    line("t3", "name", { detail: { decision: "refuse" } }),
    line("t2", "sweep", { camera: null, account: "a" }),
    line("t1", "dismiss", { camera: null, detail: { alert: "burst", subject: "s" } }),
  ];
  const found = (path: string, body: unknown) => gestureLine(act(path, body), lines);
  assert.equal(found("suivi/merge", { keep: "c1", drop: "c3" }), "t6");
  assert.equal(found("suivi/name", { uuid: "u", decision: "refuse" }), "t3");
  assert.equal(found("suivi/sweep", { account: "a" }), "t2");
  assert.equal(found("suivi/dismiss", { alert: "burst", subject: "s" }), "t1");
  assert.equal(found("suivi/dismiss", { alert: "burst", subject: "other" }), null);
  assert.equal(found("suivi/settle", { camera: "c1" }), null);
  // Undone and put back from their own line, not the team's.
  assert.equal(found("suivi/undo", { uuids: [] }), null);
});

// --- questions and answers -------------------------------------------------------------------

test("a gesture says what it will do before it does it, counted", () => {
  assert.equal(W.effectWords(X({ on: { removal: 1 } })), "Une caméra sera supprimée.");
  assert.equal(
    W.effectWords(X({ off: { add: 1, change: 4, removal: 1 }, wait: { removal: 1 } }, 6)),
    "Une caméra ajoutée quittera la carte. Une caméra supprimée reviendra sur la carte." +
      " 4 modifications seront annulées. Une demande attendra de nouveau une décision dans" +
      ` «${NB}à trancher${NB}».`,
  );
  // other requests keep the camera removed: never said to come back
  assert.equal(
    W.effectWords(X({ kept: { cameras: 1, requests: 2 } })),
    `Une caméra restera supprimée${NB}: 2 autres demandes de suppression tiennent toujours.`,
  );
  // a name written several times is taken off once, and the question says so
  assert.equal(
    W.effectWords(X({ off: { name: 1 }, times: 2 })),
    "Un nom sera retiré (écrit 2 fois).",
  );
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

test("what a gesture did is said, with what waits, what stays removed and what came since", () => {
  assert.equal(W.doneWords({ undone: ["u"] }), "1 changement annulé");
  assert.equal(W.doneWords({ restored: [], waiting: 1 }), "1 à trancher");
  assert.equal(
    W.doneWords({ undone: 1, still_removed: { cameras: 1, requests: 2 } }),
    "1 changement annulé ; une caméra reste supprimée (2 autres demandes)",
  );
  assert.equal(W.doneWords({}), "geste défait");
  assert.equal(
    W.doneWords({ undone: 4, arrived: 1 }),
    "4 changements annulés ; 1 nouveau changement est arrivé, il n’a pas été touché",
  );
});

test("every gesture of the team has its title and its sentence, to « vous » as to another", () => {
  for (const action of [...W.TEAM_ACTIONS, "something new"])
    for (const you of [true, false]) {
      const e = { type: "team", action, you, actor: "rvw", n: 2, account: "ana", detail: {}, to: 10 } as unknown as Gesture;
      const said = W.teamWords(e);
      assert.ok(said.startsWith(you ? "vous avez " : "rvw a "), said);
      for (const x of [said, W.teamTitle(e)]) assert.ok(!/go\.|[{}]/.test(x), `${action}: ${x}`);
    }
});

test("a setting's gesture whose value was not kept names the setting alone, never « NaN »", () => {
  assert.equal(W.settingWord("contributions_open", undefined), "contributions ouvertes");
  assert.equal(W.settingWord("contributions_open", false), `contributions ouvertes${NB}: non`);
  assert.equal(W.settingWord("burst_per_day", 25), `rafale${NB}: 25`);
  assert.equal(W.settingWord("something else", 1), null);
});

test("a removal undone says the camera is back, not how many rows changed", () => {
  assert.equal(
    W.doneWords({ undone: 2, waiting: 1 }, X({ off: { removal: 1 }, wait: { removal: 1 } })),
    "caméra revenue sur la carte ; 1 à trancher",
  );
});

test("a merge undone says the camera is back, then what came with it", () => {
  assert.equal(
    W.doneWords({ restored: 2 }, X({ on: { add: 1, height: 1 } })),
    "caméra revenue sur la carte ; 1 changement rétabli",
  );
});

test("a merge is undone from its line, and says what comes back", () => {
  const MERGE = {
      type: "team", key: "t25", day: TODAY, new: true, camera: "c1", cameras: 1, label: LABEL, actor: "rev",
      you: true, action: "merge", n: 1, account: null, to: null, detail: {}, seqs: [25], undoable: true,
      reversed: false, effect: X({ on: { add: 1 } }), view: camera("c1", "Méduse"), dropped: camera("c2", "Cyclope"),
      points: [], left: 0,
    };
  const s = gestureSheet(MERGE as never, C);
  assert.equal(s.acts[0].word, "défaire ce geste");
  assert.equal(s.acts[0].ask, "Une caméra ajoutée reviendra sur la carte.");
  assert.deepEqual(s.scene?.pins.map((p) => p.label), ["Méduse", "Cyclope, supprimée"]);
  const back = gestureSheet(
    { ...(MERGE as object), leaves: { lines: ["shape", "height"], renamed: "Fantôme Vigilant" } } as never,
    C,
  );
  assert.match(back.acts[0].ask ?? "", /Méduse\u00a0» rendra à l’autre\u00a0: forme et hauteur\. Elle s’appellera de nouveau «\u00a0Fantôme Vigilant/);
});

test("a decision of the old queue is read: no button, and it is said", () => {
  for (const action of ["publish", "refuse"]) {
    const s = gestureSheet(
      {
        type: "team", key: "t9", day: TODAY, new: false, camera: "c1", cameras: 1, label: LABEL, actor: "rev",
        you: false, action, n: 1, account: ana, to: null, detail: {}, seqs: [9], undoable: false,
        reversed: false, effect: X({}, 0), view: camera("c1", "Méduse"), points: [], left: 0,
      } as never,
      C,
    );
    assert.deepEqual(s.acts.map((a) => a.id), ["delete-camera"]);
    assert.ok(s.notes.some((n) => /ne se défait pas/.test(flat(n.text))), action);
  }
});

// --- « comptes » -----------------------------------------------------------------------------

test("an account: her profile only when it is public, nothing to do on one's own", () => {
  const a: Account = {
    id: "a", pseudonym: "ana", role: "contributor", since: "2026-10", disabled: false, public: true,
    daily_limit: null, changes: 12, published: 9, undone: 3, on_site_pct: 40, adds: 4, modifications: 8,
    verifications: 0, removals: 0, points: 88, watched: false, arrived_today: false, seen: "m",
  };
  const s = accountSheet(a, null, false);
  assert.match(flat(s.sub), /^contributeur·rice depuis oct\. 2026 · 88 points · son profil →$/);
  assert.doesNotMatch(flat(accountSheet({ ...a, public: false }, null, false).sub), /profil/);
  assert.deepEqual(s.acts.map((x) => [x.id, !!x.grave || !!x.panel]), [
    ["access", true], ["role", true], ["sweep_all", true], ["delete", true],
  ]);
  assert.match(s.acts[2].grave?.what ?? "", /^Les 9 changements d’ana/);
  assert.deepEqual(accountSheet(a, null, true).acts.map((x) => x.id), ["sweep_all"]);
  assert.equal(W.accessWords({ disabled: true, daily_limit: 20 }), "bloqué · 20 par jour au plus");
});

test("one filled button per sheet, at most", () => {
  const sheets = [
    itemSheet(pair([keeps("c1", "c2", []), keeps("c2", "c1", [])]), C),
    changeSheet(change([info({}), info({ uuid: "u2" })]), C),
  ];
  for (const s of sheets) assert.ok(s.acts.filter((a) => a.cls === "pri").length <= 1, s.title);
});

// --- the catalogue and the templates ---------------------------------------------------------

test("every key the suivi names is in the catalogue", () => {
  const files = [
    ...readdirSync(DIR).filter((f) => f.endsWith(".ts")),
    "../../review/main.ts",
    "../../review/auth.ts",
    "../../review/passkey.ts",
  ];
  const missing: string[] = [];
  for (const f of files)
    for (const m of SRC(f).matchAll(/["`](go\.suivi\.[\w.]+)["`]/g))
      if (!(m[1] in FR) && !m[1].endsWith(".")) missing.push(`${f}: ${m[1]}`);
  for (const [prefix, ends] of Object.entries({
    tab: ["watch", "changes", "accounts", "settings", "registre"],
    empty: ["watch", "changes", "filtered", "accounts"],
    by: ["add", "edit", "seen", "removal"],
    vote: ["gone", "asked", "seen", "add", "change", "osm", "osm_edited"],
    why: ["person", "refused", "again", "in_force"],
    burst: ["add", "change", "seen", "removal", "changes"],
    "title.disagreement": ["position", "shape", "owner", "height", "direction", "tilt", "name"],
    "confirm.role": ["contributor", "reviewer", "admin"],
    "confirm.close": ["contributions_open", "signups_open", "names_hold"],
    "confirm.reverse": ["limit", "alert"],
    unsure: ["made", "not", "unknown"],
    "map": ["not_in_force", "gone"],
    "key.not_made": ["silent", "known", "other"],
    "entry": ["wrong_password", "wrong_key", "wrong_no_key"],
  }))
    for (const end of ends)
      if (!(`go.suivi.${prefix}.${end}` in FR)) missing.push(`${prefix}.${end}`);
  assert.deepEqual(missing, []);
});

test("every sentence of the suivi renders whole: no brace, no plural left", () => {
  const broken: string[] = [];
  for (const [key, text] of Object.entries(FR)) {
    if (!key.startsWith("go.suivi.")) continue;
    const names = [...text.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]);
    for (const n of [0, 1, 3]) {
      const out = render(text, Object.fromEntries(names.map((name) => [name, n])));
      if (/[{}]/.test(out)) broken.push(`${key}: ${out}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("one is one: no « 1 comptes actifs », no « les 1 autres »", () => {
  const one = (key: string) => render(FR[key] ?? "", { n: 1 });
  assert.equal(render(FR["go.suivi.fig.accounts"], { n: 1, active: 1, shown: "1" }), "compte, 1 actif");
  assert.equal(one("go.suivi.accounts.more.active"), "l’autre actif →");
  assert.equal(one("go.suivi.more"), "l’autre →");
  assert.equal(one("go.suivi.act.sweep_but"), "tout annuler, sauf la confirmée");
  assert.equal(one("go.suivi.communes_n"), "1 commune");
});

test("a contribution is never « acceptée » nor « refusée »: it is published, then undone", () => {
  // (a name held is refused, a correction of the register is accepted: neither is a contribution)
  const kept = /^go\.suivi\.(act\.refuse|done\.refuse|why\.refused|team\.(name_refuse|registre_)|signin\.refused|entry\.refused|error\.other)/;
  const said = Object.entries(FR)
    .filter(([k, x]) => k.startsWith("go.suivi.") && !kept.test(k) && /accept|refus/i.test(x))
    .map(([k]) => k);
  assert.deepEqual(said, []);
});

test("the lists hold rows, never a gesture: no button inside a row", () => {
  const html = SRC("parts.html");
  for (const m of html.matchAll(/<button type="button" class="rw[^>]*>(.*?)<\/button>/gs))
    assert.ok(!/<button|<a /.test(m[1]));
  for (const f of ["frame.html", "parts.html"]) {
    assert.ok(!/<style|<script/i.test(SRC(f)), f);
    assert.ok(/data-go="suivi\./.test(SRC(f)), f);
  }
});

test("a camera gone since: the map's link opens its place, not a sheet that no longer is", () => {
  const link = (gone: boolean) => changeSheet(change([info({})], { gone }), C).href;
  assert.match(link(false), /^\/\?cam=/);
  assert.match(link(true), /^\/#17\.0\//);
});

test("a place confirmed is the same place: nothing struck, nothing « plus loin »", () => {
  const row = (what: string, m: number) =>
    changeSheet(change([info({ line: "position", what, m } as never)]), C).table?.rows[0]?.cells;
  assert.deepEqual(row("confirm", 0)?.map((c) => [c.text, c.cls]), [
    ["sa place", ""],
    ["même place", ""],
  ]);
  assert.equal(row("change", 16)?.[0]?.cls, "old");
  assert.equal(W.infoWord(info({ line: "position", what: "confirm", m: 0 })), "position");
});

test("« vos clés d’accès » and « dernières entrées »: days, never an hour; a refusal says what", () => {
  const key = { id: "k", name: "MacBook", added: "2026-12-26", used: null as string | null };
  assert.equal(W.keyWord(key, "2026-12-26"), "ajoutée le 26 déc. 2026");
  assert.equal(
    W.keyWord({ ...key, used: "2026-12-26" }, "2026-12-26"),
    "ajoutée le 26 déc. 2026 · utilisée aujourd’hui",
  );
  const entry = (x: object) =>
    W.entryWords({ day: "2026-12-22", how: "key", ok: true, key: "MacBook", n: 2, ...x }, "2026-12-26");
  assert.deepEqual(entry({}), { name: "MacBook", when: "il y a 4 j." });
  assert.equal(entry({ key: null }).name, "clé retirée depuis");
  assert.equal(entry({ how: "password", key: null }).name, "mot de passe");
  assert.deepEqual(entry({ how: "no_key", ok: false, key: null }), {
    name: "arrêtée",
    when: "bon mot de passe, clé absente 2 fois, il y a 4 j.",
  });
  assert.deepEqual(entry({ how: "password", ok: false, key: null, n: 1 }), {
    name: "refusée",
    when: "mot de passe faux, il y a 4 j.",
  });
  assert.equal(entry({ ok: false, key: null }).when, "clé non reconnue 2 fois, il y a 4 j.");
});
