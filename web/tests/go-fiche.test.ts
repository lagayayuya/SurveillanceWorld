// The camera's sheet, its pure part (go/fiche/model.ts): the six lines from the tiles and from
// the API, the points, the rarity's look, the values in words, the fixed row, the history's
// lines, the renamed notice. Fictitious cameras, pseudonyms (the bench accounts) and streets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type CameraAnswer,
  dayText,
  deletionMail,
  factsFromApi,
  factsFromTile,
  freshEdit,
  type HistoryEntry,
  historyLine,
  justAnswered,
  lineText,
  modifiedOn,
  multiplier,
  nameParts,
  originOf,
  publicPoints,
  rarityLook,
  reachTexts,
  removalsOf,
  renamedBy,
  surveyedOf,
  tiltClass,
  valueText,
  verbOf,
  waitingLine,
} from "../src/go/fiche/model.ts";
import type { Info } from "../src/go/game/rules.ts";
import { render } from "../src/messages.ts";
import type { Contribution } from "../src/participate/queue.ts";

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const t = (key: string, params: Record<string, string | number> = {}) => {
  assert.ok(key in FR, `fr.json has no ${key}`);
  return render(FR[key], params);
};

test("« elle me concerne »: a message already addressed, its subject and the camera's link in it", () => {
  const link = "https://example.org/?cam=n12&a=b";
  const mail = new URL(deletionMail("contact@example.org", link, t));
  assert.equal(mail.pathname, "contact@example.org");
  assert.equal(mail.searchParams.get("subject"), "Demande de suppression d’une caméra");
  assert.ok(mail.searchParams.get("body")?.includes(`\r\n${link}\r\n`));
  assert.ok(!mail.href.includes("+"), "a space reads as a space in every mail app");
});

test("her removals that wait: said gone, or asked for as wrong, never one for the other", () => {
  const asked = [
    { what: "removal" as const, uuid: "a", day: "2026-12-28" },
    { what: "removal" as const, uuid: "b", day: "2026-12-28", request: true },
    { what: "name" as const, uuid: "c", day: "2026-12-28" },
  ];
  assert.deepEqual(removalsOf({ asked }, true).map((r) => r.uuid), ["b"]);
  assert.deepEqual(removalsOf({ asked }, false).map((r) => r.uuid), ["a"]);
  assert.deepEqual(removalsOf(null, true), []);
});

test("the tiles' lines: surveyed, assumed, empty, offered", () => {
  // A dome, its kind and owner known, height assumed by the build, no direction.
  const f = factsFromTile({ k: "dome", kc: 1, o: "pub", ok: 1, h: 5, hc: 0, d: -1, fl: 0 });
  assert.equal(f.position.status, "surveyed");
  assert.equal(f.shape.status, "surveyed");
  assert.equal(f.height.status, "assumed");
  assert.equal(f.direction.status, "empty");
  assert.equal(f.tilt.status, "empty");
  // A plate reader: its tilt is offered.
  assert.equal(factsFromTile({ k: "alpr", kc: 1 }).tilt.status, "offered");
  // An add of the living layer: only its kind.
  const a = factsFromTile({ k: "unknown", n: -1, o: "unk", fl: 0, kc: 1 });
  assert.equal(a.owner.status, "empty");
});

test("the API's lines win, and « n / 6 » counts the surveyed and the offered", () => {
  const answer = {
    lines: {
      position: { value: [2.1, 48.1], status: "surveyed" },
      shape: { value: "alpr", status: "surveyed" },
      owner: { value: "public", status: "surveyed" },
      height: { value: 4, status: "assumed" },
      direction: { value: [90], status: "surveyed" },
      tilt: { value: null, status: "offered" },
    },
  } as unknown as CameraAnswer;
  const f = factsFromApi(answer);
  assert.equal(surveyedOf(f), 5);
  assert.equal(lineText("height", f.height, t, null).small, "supposée");
  assert.equal(lineText("tilt", f.tilt, t, null).value, "offerte");
  assert.equal(lineText("direction", f.direction, t, null).value, "est");
  assert.equal(lineText("position", f.position, t, "rue des Essais").value, "rue des Essais");
  // The position is known: no street near it is said so, never as something not read; a street
  // still looked for is « … ».
  assert.equal(lineText("position", f.position, t, null).value, "sans rue proche");
  assert.equal(lineText("position", f.position, t, undefined).value, "…");
});

test("a height somebody answered is said as the class they chose, a measured one in metres", () => {
  const classes = { ground: 2, first: 4, upper: 7, pole: 4 };
  const said = (value: number, changed: boolean, status = "surveyed") => {
    const height = { value, status, changed };
    const f = factsFromApi({ lines: { height } } as unknown as CameraAnswer, classes);
    return lineText("height", f.height, t, null).value;
  };
  assert.equal(said(7, true), "6 m et +");
  assert.equal(said(4, true), "vers 4 m");
  assert.equal(said(7, false), "7 m");
  assert.equal(said(4, false, "assumed"), "4 m");
  assert.equal(said(5, true), "5 m");
});

test("the public points: 20 an empty line, 5 a surveyed one, none offered, ×1,75 very rare", () => {
  const f = factsFromTile({ k: "fixed", kc: 1, o: "pub", ok: 1, fl: 0 });
  const p = publicPoints(f, "common");
  assert.equal(p.shape, 5);
  assert.equal(p.direction, 20);
  assert.equal(p.still_there, 5);
  const rare = publicPoints(f, "very_rare");
  assert.equal(rare.direction, 35);
  assert.equal(rare.shape, 9);
});

test("the rarity's look", () => {
  const r = rarityLook("very_rare", t);
  assert.deepEqual(
    r.diamonds.map((d) => d.cls),
    ["on", "on", "on", "on", ""],
  );
  assert.equal(r.word, "très rare");
  assert.equal(r.wordCls, "");
  assert.equal(r.mult, "×1,75");
  assert.equal(r.label, "Rareté\u00a0: très rare, points ×1,75");
  assert.equal(rarityLook("common", t).wordCls, "k0");
  assert.equal(multiplier(100), "×1");
  assert.equal(multiplier(150), "×1,5");
  assert.equal(multiplier(125), "×1,25");
});

test("values in words, and the pencil's verb", () => {
  assert.equal(valueText("height", 7.0, t), "7 m");
  assert.equal(valueText("tilt", 40, t), "fortement vers le sol");
  assert.equal(tiltClass(10), "horizon");
  assert.equal(valueText("owner", { class: "private_outdoor" }, t), "privée");
  assert.equal(valueText("shape", "ptz", t), "grosse boule");
  assert.equal(verbOf("position", { status: "surveyed", value: null }), "move");
  assert.equal(verbOf("height", { status: "assumed", value: 4 }), "survey");
  assert.equal(verbOf("shape", { status: "surveyed", value: "dome" }), "modify");
});

test("the fixed row: modified on the newest day, origin OSM or the adder", () => {
  const history = [
    { what: "seen", day: "2026-03-04", by: "ivo" },
    { what: "osm", month: "2021-06" },
  ];
  assert.equal(modifiedOn(history), "2026-03-04");
  assert.equal(modifiedOn([{ what: "osm", month: "2021-06" }]), "2021-06");
  assert.equal(dayText("2026-03-04"), "4 mars 2026");
  assert.equal(dayText("2021-06"), "juin 2021");
  assert.deepEqual(originOf({ osm: true, history }), { osm: true, by: null, profile: false });
  assert.deepEqual(originOf({ osm: false, history: [{ what: "added", by: "rev" }] }), {
    osm: false,
    by: "rev",
    profile: false,
  });
});

test("a pseudonym is a link where the API says its profile is public, text elsewhere", () => {
  const e = (profile?: boolean): HistoryEntry => ({
    what: "seen",
    day: "2026-03-04",
    by: "ivo",
    ...(profile && { profile }),
  });
  assert.equal(historyLine(e(true), t, null).who.profile, true);
  assert.equal(historyLine(e(), t, null).who.profile, false);
  const add = (profile?: boolean) => [{ ...e(profile), what: "added" }];
  assert.equal(originOf({ osm: false, history: add(true) }).profile, true);
  assert.equal(originOf({ osm: false, history: add() }).profile, false);
  const named = (profile?: boolean) =>
    renamedBy([{ ...e(profile), what: "named", prior: "Avant", value: "Après" }], null);
  assert.equal(named(true)?.profile, true);
  assert.equal(named()?.profile, false);
});

test("the history's lines (G-Fiche-histo)", () => {
  const seen = historyLine({ what: "seen", day: "2026-03-04", by: "ivo", on_site: true }, t, null);
  assert.equal(seen.plain, "l’a vue sur place");
  assert.equal(seen.who.text, "ivo");
  const shape = historyLine(
    { what: "shape", line: "shape", prior: "ptz", value: "dome", day: "2026-03-04", by: null },
    t,
    null,
  );
  assert.equal(shape.who.text, "anonyme");
  assert.equal(shape.key, "forme");
  assert.equal(shape.prior, "grosse boule");
  assert.equal(shape.value, "demi-boule");
  const height = historyLine(
    { what: "height", line: "height", prior: null, value: 4, day: "2026-03-04" },
    t,
    null,
  );
  assert.equal(height.prior, "non relevée");
  // The same value, assumed then surveyed: what changed is said.
  const sure = historyLine(
    { what: "height", line: "height", prior: 4, prior_status: "assumed", value: 4, day: null },
    t,
    null,
  );
  assert.equal(sure.prior, "4 m, supposée");
  assert.equal(sure.value, "4 m");
  // The owner's name added: the class alone would read « publique → publique ».
  const named = historyLine(
    {
      what: "owner",
      line: "owner",
      prior: { class: "public" },
      value: { class: "public", name: "Ville des Essais" },
      day: null,
    },
    t,
    null,
  );
  assert.equal(named.prior, "publique");
  assert.equal(named.value, "publique · Ville des Essais");
  const osm = historyLine({ what: "osm", month: "2019-06" }, t, "rue des Essais");
  assert.equal(osm.who.text, "OpenStreetMap");
  assert.equal(osm.plain, "ajoutée, rue des Essais");
  // Edited since: the month is the last edit's, never said to be the addition's.
  const edited = historyLine({ what: "osm", month: "2024-11", edited: true }, t, "rue des Essais");
  assert.equal(edited.plain, "dernière modification");
  const undone = historyLine(
    { what: "direction", line: "direction", value: [0], day: "2026-03-04", status: "undone" },
    t,
    null,
  );
  assert.equal(undone.undone, true);
  // An undo says of what: its line, or the words of what is on none.
  const back = (of: string, line: string | null, what = "undone") => {
    const h = historyLine({ what, of, line, day: "2026-03-04", by: "ivo" }, t, null);
    return `${h.key}|${h.plain}`;
  };
  assert.equal(back("height", "height"), "hauteur|annulée");
  // « nom », « propriétaire »: masculine words
  assert.equal(back("named", "name"), "nom|annulé");
  assert.equal(back("named", "name", "restored"), "nom|rétabli");
  assert.equal(back("operator", "owner", "restored"), "propriétaire|rétabli");
  assert.equal(back("seen", null), "|«\u00a0toujours là\u00a0» annulé");
  assert.equal(back("removed", null, "restored"), "|«\u00a0disparue\u00a0» rétabli");
  assert.equal(back("added", "position"), "|ajout annulé");
  // « fausse ou en double », asked of the team, is never told as a camera said gone.
  const request = (what: string, of?: string) =>
    historyLine({ what, of, line: null, day: "2026-03-04", by: "ivo", request: true }, t, null).plain;
  assert.equal(request("removed"), "a demandé sa suppression");
  assert.equal(request("kept"), "suppression refusée");
  assert.equal(request("undone", "removed"), "demande de suppression annulée");
  assert.equal(request("restored", "removed"), "demande de suppression rétablie");
  // A written name undone: the entry stays, without the text nor a « non relevé » in its place.
  const gone = (e: Partial<HistoryEntry>) => {
    const h = historyLine({ what: "named", day: "2026-03-04", by: "ivo", ...e }, t, null);
    return `${h.key}|${h.prior}|${h.value}|${h.plain}`;
  };
  const line = "name";
  assert.equal(gone({ line, value: null, withdrawn: true, status: "undone" }), "|||nom retiré");
  assert.equal(gone({ what: "undone", of: "named", line, withdrawn: true }), "|||nom retiré");
  assert.equal(gone({ what: "added", withdrawn: true, status: "undone" }), "|||ajoutée · nom retiré");
  assert.equal(
    gone({ line, prior: null, prior_withdrawn: true, value: "Nouveau" }),
    "nom|nom retiré|Nouveau|",
  );
});

test("what nobody read agrees with its line, and the gauge with its count", () => {
  const nothing = { status: "empty", value: null } as never;
  assert.equal(lineText("owner", nothing, t, null).value, "non relevé");
  for (const line of ["shape", "height", "direction", "tilt"] as const)
    assert.equal(lineText(line, nothing, t, null).value, "non relevée", line);
  const owner = historyLine(
    { what: "operator", line: "owner", prior: null, value: "public", day: "2026-03-04" },
    t,
    null,
  );
  assert.equal(owner.prior, "non relevé");
  assert.equal(t("go.fiche.gauge", { n: 1 }), "1 information relevée sur 6");
  assert.equal(t("go.fiche.gauge", { n: 4 }), "4 informations relevées sur 6");
  assert.equal(t("go.fiche.gauge_pending", { n: 1, m: 2 }), "1 information relevée sur 6, 2 en cours");
  assert.equal(t("go.fiche.move_missing", { n: 1 }), "déplacer\u00a0: encore 1 point");
});

test("renamed by someone else (G-Noms c)", () => {
  const history = [
    { what: "named", line: "name", prior: "Ancien Nom", value: "Nouveau", by: "ana", on_site: true },
  ];
  assert.deepEqual(renamedBy(history, "ivo"), { prior: "Ancien Nom", by: "ana", profile: false, onSite: true });
  assert.equal(renamedBy(history, "ana"), null);
  assert.equal(renamedBy([], null), null);
  // The same name written again, the second refused by the team: hers is the one in force.
  const twice = [
    { what: "named", line: "name", value: null, withdrawn: true, prior: "Nouveau", by: "bob" },
    ...history,
  ];
  assert.deepEqual(renamedBy(twice, "ivo"), { prior: "Ancien Nom", by: "ana", profile: false, onSite: true });
  assert.equal(renamedBy(twice.slice(0, 1), "ivo"), null);
  // The name it has already, written again by someone else: nothing renamed.
  const same = { what: "named", line: "name", prior: "Nouveau", value: "Nouveau", by: "bob" };
  assert.deepEqual(renamedBy([same, ...history], "ivo"), {
    prior: "Ancien Nom",
    by: "ana",
    profile: false,
    onSite: true,
  });
  assert.equal(renamedBy([same], "ivo"), null);
  // In other capitals: the sheet writes them all, it reads the same.
  const capitals = { ...same, value: "NOUVEAU" };
  assert.equal(renamedBy([capitals], "ivo"), null);
  assert.equal(renamedBy([capitals, ...history], "ivo")?.by, "ana");
});

test("the reaches: a level the camera has no field at, and one not loaded", () => {
  assert.equal(reachTexts([Number.NaN, Number.NaN, Number.NaN], t), null);
  assert.deepEqual(reachTexts([55.2, 12, Number.NaN], t), ["56 m", "12 m", "personne"]);
});

test("an answer still on the device, in the words of its line", () => {
  const body = (b: Partial<Contribution>) =>
    waitingLine(
      { camera: "n1", build_id: "b", day: "2026-03-04", ...b } as Contribution,
      t,
      { ball: "ptz" },
      ([lon, lat]) => `à ${lon}, ${lat}`,
    );
  assert.deepEqual(body({ kind: "height", answer: "first" }), {
    info: "height",
    value: "vers 4 m",
    small: "",
  });
  assert.equal(body({ kind: "shape", answer: "ball" })?.value, "grosse boule");
  assert.equal(body({ kind: "direction", direction: 91 })?.value, "est");
  assert.equal(body({ kind: "move", lon: 2, lat: 48 })?.value, "à 2, 48");
  assert.deepEqual(
    body({ kind: "operator", answer: "public", operator_name: "Ville des Essais" }),
    { info: "owner", value: "publique", small: "Ville des Essais" },
  );
  // « je ne sais pas » and « toujours là ? » say nothing of a line.
  assert.equal(body({ kind: "height", answer: "unknown" }), null);
  assert.equal(body({ kind: "verify", answer: "present" }), null);
});

test("« toujours là ? » is not asked to the one who has just added or answered", () => {
  const box = (lines: Info[], counts_on: string | null) => ({
    points: 20, counts_on, lines, waits: [], uuids: ["u"], undo: true,
  });
  const a = (added: boolean, pending_points: unknown) =>
    ({ added, pending_points }) as unknown as CameraAnswer;
  assert.equal(justAnswered(a(false, null), "2026-12-23"), false, "nothing of hers");
  assert.equal(justAnswered(a(false, box([], "2026-12-30")), "2026-12-23"), false, "« oui » alone");
  // Her points count seven days after her answer (rules/game.yaml pending.days).
  assert.equal(justAnswered(a(false, box(["height"], "2026-12-30")), "2026-12-23"), true, "today");
  assert.equal(justAnswered(a(false, box(["height"], "2026-12-29")), "2026-12-23"), false, "the day after, asked again");
  assert.equal(justAnswered(a(false, box(["height"], null)), "2026-12-23"), true, "contested, not dated");
  assert.equal(justAnswered(a(true, box(["position", "shape"], "2026-12-27")), "2026-12-23"), true, "hers, until it is confirmed");
  assert.equal(justAnswered(a(true, box(["shape"], "2026-12-27")), "2026-12-23"), false, "another's add");
});

test("« position » is a pin on its ground (board G-Icones, option A), not a sight on streets", async () => {
  const { ICONS } = await import("../src/go/fiche/model.ts");
  const paths = ICONS.position.map((p) => p.path ?? `circle ${p.cx} ${p.cy} ${p.r}`);
  assert.equal(paths.length, 3);
  assert.match(paths[0], /^M20 5c-6 0-10\.5 4\.4/);
  assert.equal(paths[1], "circle 20 15.5 3.8");
  assert.equal(ICONS.position[2].cls, "th");
});

test("OpenStreetMap changed it in the last 180 days: « toujours là ? » is not put", () => {
  const on = (ed: unknown) => freshEdit({ ed }, "2026-12-27");
  assert.equal(on("2026-12-27"), true);
  assert.equal(on("2026-07-01"), true);
  assert.equal(on("2026-06-30"), false); // 180 days before
  assert.equal(on("2014-01-01"), false);
  assert.equal(on(undefined), false); // an added one has no day of OpenStreetMap's
});

test("a name's last word holds its pencil, its longest word gives its size", () => {
  const at = (name: string) => {
    const { first, last, nameStyle } = nameParts(name);
    return [first, last, nameStyle];
  };
  assert.deepEqual(at("Méduse Patiente"), ["Méduse ", "Patiente", "--long:8"]);
  assert.deepEqual(at("Hydre"), ["", "Hydre", "--long:5"]);
  assert.deepEqual(at("Concierge Imperturbable"), ["Concierge ", "Imperturbable", "--long:13"]);
  assert.deepEqual(at("Abcdefghijklmnopqrstuvwx"), ["", "Abcdefghijklmnopqrstuvwx", "--long:24"]);
  assert.deepEqual(at("Porte-Voix"), ["Porte-", "Voix", "--long:6"]);
});
