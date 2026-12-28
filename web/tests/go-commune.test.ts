// The commune's and the département's panels, their pure part (go/commune/model.ts): the gauge,
// the arrondissements folded into their city, the share of streets filmed and the map's class,
// the shapes' tiles, the history's lines. Fictitious places and names only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  areaClass,
  areaFields,
  areaGauge,
  areaIcons,
  areaNote,
  areaRows,
  boundsOf,
  classLabels as classLabelsT,
  foldTiles,
  type HistoryEntry,
  historyBits as historyBitsT,
  int,
  kindTiles,
  lit,
  liveRows,
  marks,
  shownShare,
  owners,
  readOps,
  shortDay,
  shortMonth,
  standing,
  streetShare,
  unitsOf,
} from "../src/go/commune/model.ts";
import { ARC6_AREA, arcs } from "../src/go/gauge.ts";
import { render } from "../src/messages.ts";

const FR = JSON.parse(
  readFileSync(new URL("../src/locales/fr.json", import.meta.url), "utf8"),
) as Record<string, string>;
const t = (key: string, params: Record<string, string | number> = {}) => {
  assert.ok(key in FR, `fr.json has no ${key}`);
  return render(FR[key], params);
};
const classLabels = (b: number[]) => classLabelsT(b, t);
const historyBits = (e: HistoryEntry) => historyBitsT(e, t);

const BREAKS = [5, 15, 30, 50];

const LINES = { position: 4, shape: 3, owner: 2, height: 1, direction: 0, tilt: 0 };

test("the gauge's six parts are each information's share of the cameras, their sum the total", () => {
  const four = areaGauge({ total: 4, surveyed: { n: 10, of: 24, lines: LINES } });
  assert.deepEqual(four.parts, [1, 0.75, 0.5, 0.25, 0, 0]);
  assert.equal(four.state, "counted");
  assert.equal(four.share, 10 / 24);
  // The share is the six parts' sum, nothing counted elsewhere.
  assert.equal(four.share, four.parts.reduce((a, p) => a + p, 0) / 6);
});

test("a place with no camera, an answer on its way, lost, and one without the parts", () => {
  const none = areaGauge({ total: 0, surveyed: { n: 0, of: 0, lines: LINES } });
  assert.deepEqual([none.state, none.share], ["none", null]);
  assert.deepEqual(none.parts, [0, 0, 0, 0, 0, 0]);
  assert.equal(areaGauge(undefined).state, "waiting");
  assert.equal(areaGauge(null).state, "unknown");
  // An API from before answers no line by line: said unknown, never drawn as empty lines.
  assert.equal(areaGauge({ total: 4, surveyed: { n: 10, of: 24 } }).state, "unknown");
  assert.equal(areaGauge({ total: 4 }).state, "unknown");
  for (const g of [areaGauge(undefined), areaGauge(null)])
    assert.deepEqual([g.parts, g.share], [[0, 0, 0, 0, 0, 0], null]);
});

test("a share is written in whole percents: 1 % is seen, 100 % only when all of it is there", () => {
  assert.equal(shownShare(0), 0);
  assert.equal(shownShare(1 / 5000), 1);
  assert.equal(shownShare(0.5), 50);
  assert.equal(shownShare(4999 / 5000), 99);
  assert.equal(shownShare(1), 100);
});

/** The point a « …x y » path ends at, and where it starts. */
const ends = (d: string): [number, number, number, number] => {
  const n = d.match(/-?[\d.]+/g)?.map(Number) as number[];
  return [n[0], n[1], n[n.length - 2], n[n.length - 1]];
};
const chord = (d: string) => {
  const [x0, y0, x1, y1] = ends(d);
  return Math.hypot(x1 - x0, y1 - y0);
};

test("a segment is its arc, filled to its part: empty, full, or a piece of the same circle", () => {
  const [track] = ARC6_AREA;
  const one = (part: number) =>
    arcs(
      [track],
      [{ part, cls: "on", line: "position" }],
    );
  assert.deepEqual(one(0), [{ d: track, cls: "", line: "position" }]);
  assert.deepEqual(one(1), [{ d: track, cls: "on", line: "position" }]);
  const half = one(0.5);
  assert.deepEqual(
    half.map((a) => a.cls),
    ["", "on"],
  );
  assert.equal(half[0].d, track);
  // The same start and circle, ending half way round: on the circle of the track's ends.
  const [x0, y0, x1, y1] = ends(half[1].d);
  assert.deepEqual([x0, y0], ends(track).slice(0, 2));
  // The board's circle: centre (150, 140), radius 112.
  assert.ok(Math.abs(Math.hypot(x1 - 150, y1 - 140) - 112) < 0.3);
  assert.ok(Math.abs(chord(half[1].d) - chord(track) / 2) < 0.5);
  // 1 % is seen (3 px at least), 99 % is not full (3 px at least short of it).
  assert.ok(chord(one(0.01)[1].d) > 2.9);
  assert.ok(chord(one(0.999)[1].d) < chord(track) - 2.9);
});

test("the small shares are told apart, 96 from 98, and the middle stays to scale", () => {
  const [track] = ARC6_AREA;
  const length = (part: number) => {
    const piece = arcs([track], [{ part, cls: "on" }]);
    return part >= 1 ? chord(piece[0].d) : chord(piece[1].d);
  };
  const full = length(1);
  const at = (percent: number) => length(percent / 100);
  // Never shorter for more.
  for (let p = 2; p < 100; p++) assert.ok(at(p) > at(p - 1), `${p} % ${at(p)}`);
  // 1 % to 5 %: a px a percent over what is seen.
  assert.ok(at(1) > 2.9, `${at(1)}`);
  for (const p of [2, 3, 4, 5]) assert.ok(at(p) - at(p - 1) > 0.9, `${p} %`);
  assert.ok(at(98) - at(96) > 0.5 && full - at(99) > 2.9, `${at(96)} ${at(98)} ${at(99)}`);
  // From 20 % to 85 %, the share itself.
  for (let p = 20; p <= 85; p++) assert.ok(Math.abs(at(p) - (p / 100) * full) < 0.6, `${p} %`);
  // One camera in fourteen is seen, not drawn as far more.
  assert.ok(length(1 / 14) / full < 0.16);
  // Under 1 %, the least seen.
  assert.ok(Math.abs(length(0.004) - at(1)) < 0.02);
});

test("the six icons of the gauge are the sheet's lines', without what says « not read »", () => {
  const icons = areaIcons();
  assert.deepEqual(
    icons.map((i) => i.line),
    ["position", "shape", "owner", "height", "direction", "tilt"],
  );
  for (const i of icons) assert.ok(i.parts.length > 0 && i.parts.every((p) => !p.text));
});

test("the rows carry the API's counts, a city its arrondissements' sum, and the figure that follows", () => {
  const c = (cameras: number, population: number | null, per_1000: number | null) => ({
    cameras,
    population,
    per_1000,
  });
  const list: [string, ReturnType<typeof c>][] = [
    ["69123", c(3, 1000, 3)],
    ["69256", c(5, null, null)],
    ["69000", c(7, 1000, 7)],
  ];
  assert.deepEqual(
    liveRows(list, { "69381": 2, "69382": 3, "69256": 6 }).map(([k, x]) => [k, x.cameras, x.per_1000]),
    [
      ["69123", 5, 5],
      ["69256", 6, null],
      ["69000", 7, 7],
    ],
  );
  assert.equal(liveRows(list, undefined), list);
});

test("a département's rows: its communes; Paris, one city, its arrondissements", () => {
  const c = (parent?: string) => ({ parent });
  const rhone = areaRows({
    communes: { "99100": c(), "99101": c("99100"), "99102": c("99100"), "99200": c() },
  });
  assert.deepEqual(rhone.list.map(([k]) => k), ["99100", "99200"]);
  assert.equal(rhone.arrondissements, false);
  const paris = areaRows({
    communes: { "98000": c(), "98101": c("98000"), "98102": c("98000") },
  });
  assert.deepEqual(paris.list.map(([k]) => k), ["98101", "98102"]);
  assert.equal(paris.arrondissements, true);
  // A département of one commune that is no city with arrondissements: that commune.
  assert.equal(areaRows({ communes: { "98000": c() } }).list.length, 1);
});

test("numbers as the boards write them", () => {
  assert.equal(int(5038), "5 038");
  assert.equal(int(230), "230");
  assert.equal(shortDay("2026-11-14", new Date("2026-12-18T12:00:00Z")), "14 nov.");
  assert.match(shortDay("2025-11-14", new Date("2026-12-18T12:00:00Z")), /2025/);
  assert.equal(shortMonth("2026-10"), "oct. 2026");
});

test("a city's arrondissements fold into one area: counts summed, shares weighted by road", () => {
  const a = {
    c: "99101",
    nm: "Ville 1er",
    d: "99",
    n: 10,
    n_pub: 4,
    n_pro: 6,
    road_km: 10,
    lo: 10,
    hi: 20,
    ops: JSON.stringify([
      ["Op A", 3],
      ["Op B", 1],
    ]),
  };
  const b = {
    c: "99102",
    nm: "Ville 2e",
    d: "99",
    n: 5,
    n_pub: 5,
    road_km: 30,
    lo: 30,
    hi: 40,
    ops: JSON.stringify([["Op A", 2]]),
  };
  // A piece met twice (a tile seen at two zooms) counts once.
  const f = foldTiles([a, b, { ...a }], "99100", "Ville");
  assert.ok(f);
  assert.equal(f.c, "99100");
  assert.equal(f.n, 15);
  assert.equal(f.n_pub, 9);
  assert.equal(f.n_pro, 6);
  assert.equal(f.road_km, 40);
  assert.equal(f.lo, 25);
  assert.equal(f.hi, 35);
  assert.deepEqual(readOps(f), [
    ["Op A", 5],
    ["Op B", 1],
  ]);
  // A private person's name is never among them (rules/names.yaml operator_persons).
  const ops = JSON.stringify([
    ["M. Untel", 4],
    ["Bijouterie Jean", 2],
    ["Alice Camille", 1],
  ]);
  assert.deepEqual(readOps({ ...a, ops }), [["Bijouterie Jean", 2]]);
  // One piece that is the area itself is the tile as it is.
  assert.equal(foldTiles([a], "99101", "Ville 1er"), a);
  assert.equal(foldTiles([], "99100", "Ville"), null);
});

test("the share of streets: Y, the tile's hi rounded down, never X (lo)", () => {
  const p = { n: 3, lo: 21.9, hi: 33.2 };
  assert.equal(streetShare(p), 33);
  assert.equal(streetShare(null), null);
});

test("the map's class and its words", () => {
  assert.equal(areaClass({ n: 0, hi: 0 }, BREAKS), 0);
  assert.equal(areaClass({ n: 2, hi: 3 }, BREAKS), 1);
  assert.equal(areaClass({ n: 2, hi: 15 }, BREAKS), 3);
  assert.equal(areaClass({ n: 2, hi: 72 }, BREAKS), 5);
  // « publiques » alone: the colour and its words read the same shares, the public cameras' own
  // (Vaulx-en-Velin, painted 5–15 and said 15–30)
  const mixed = { nm: "Ville", n: 9, hi: 22, n_pub: 4, hi_pub: 9 };
  const bare = { nm: "Ville", n: 9, hi: 22, n_pub: 0, hi_pub: 0 };
  assert.deepEqual(areaFields(true), { count: "n_pub", share: "hi_pub" });
  assert.deepEqual([areaClass(mixed, BREAKS), areaClass(mixed, BREAKS, true)], [3, 2]);
  assert.equal(areaClass(bare, BREAKS, true), 0);
  assert.equal(areaNote(mixed, t, "share")?.range, "22 %");
  assert.equal(areaNote(mixed, t, "share", true)?.range, "9 %");
  assert.equal(areaNote(bare, t, "share", true)?.range, "aucune caméra publique relevée");
  // The boards' lines: a commune among the colours, among the streets, a département.
  assert.equal(areaNote({ nm: "Ville", n: 124, hi: 20.9 }, t, "cameras")?.range, "124 caméras");
  assert.equal(areaNote({ nm: "Ville", n: 1, hi: 0.04 }, t, "cameras")?.range, "1 caméra");
  assert.equal(areaNote({ nm: "Ville", n: 1, hi: 0.04 }, t, "share")?.range, "0,1 %");
  assert.equal(
    areaNote({ nm: "Ain", n: 376, hi: 0.86 }, t, "both")?.range,
    "376 caméras · 0,8 % des rues",
  );
  assert.deepEqual(
    classLabels(BREAKS).map((c) => c.label),
    ["< 5 %", "5–15", "15–30", "30–50", "50 %+", "0"],
  );
  // From afar « 0 » is plain on the map, hatched closer: so in the legend.
  assert.equal(classLabels(BREAKS).at(-1)?.cls, "sw q0");
  assert.equal(classLabelsT(BREAKS, t, true).at(-1)?.cls, "sw q0 far");
});

test("the build's figures against the cameras counted now: held, none left, all added since", () => {
  assert.equal(standing(14, 12), "built");
  assert.equal(standing(5, 0), "new"); // a village's first camera
  assert.equal(standing(0, 1), "none"); // its only one taken off
  assert.equal(standing(0, 0), "none");
  // The API silent: the build's own word.
  assert.equal(standing(null, 12), "built");
  assert.equal(standing(undefined, 0), "none");
  // Its files not read yet: nothing against them.
  assert.equal(standing(3, null), "built");
  const village = { nm: "Village", n: 0, hi: 0, n_pub: 0, hi_pub: 0 };
  const one = { nm: "Village", n: 1, hi: 22, n_pub: 0, hi_pub: 0 };
  assert.equal(areaNote(village, t, "share", false, 5)?.range, "pas encore calculé");
  assert.equal(areaNote(village, t, "share", false, null)?.range, "aucune caméra relevée");
  assert.equal(areaNote(one, t, "cameras", false, 0)?.range, "aucune caméra relevée");
  assert.equal(areaNote(one, t, "share", false, 3)?.range, "22 %");
  assert.equal(areaNote(village, t, "cameras", false, 5)?.range, "5 caméras");
  // « publiques »: the public ones against the public ones.
  assert.equal(areaNote(one, t, "share", true, 2)?.range, "pas encore calculé");
  assert.equal(areaNote(one, t, "share", true, 0)?.range, "aucune caméra publique relevée");
});

test("the owners as the API counts them now, whatever the tile says", () => {
  const now = { public: 1, private_outdoor: 0, private_indoor: 0, unknown: 4 };
  assert.deepEqual(
    owners({ n_pub: 0, n_unk: 0 }, now).map((x) => [x.key, x.n]),
    [
      ["public", 1],
      ["outdoor", 0],
      ["indoor", 0],
      ["unknown", 4],
    ],
  );
  assert.equal(owners({ n_pub: 7 }, null)[0].n, 7);
});

test("the four owner classes in the boards' order", () => {
  const o = owners({ n_pub: 7, n_pro: 2, n_unk: 1 });
  assert.deepEqual(
    o.map((x) => [x.cls, x.n]),
    [
      ["c-p", 7],
      ["c-e", 2],
      ["c-i", 0],
      ["c-u", 1],
    ],
  );
});

test("the shapes' tiles: « toutes », the seven drawn kinds, the doorbell only when present", () => {
  const tiles = kindTiles({ fixed: 3, dome: 2 }, 5, "dome");
  assert.equal(tiles.length, 8);
  assert.deepEqual(tiles[0], { kind: null, n: 5, on: false });
  assert.deepEqual(
    tiles.map((x) => x.kind),
    [null, "fixed", "dome", "ptz", "multidome", "panorama", "alpr", "unknown"],
  );
  assert.equal(tiles.find((x) => x.kind === "dome")?.on, true);
  const bell = kindTiles({ doorbell: 1 }, 1, null);
  assert.equal(bell.length, 9);
  assert.equal(bell[7].kind, "doorbell");
  assert.equal(lit("common"), 1);
  assert.equal(lit("unique"), 5);
  assert.equal(lit(null), 0);
});

test("history lines as the board writes them", () => {
  const text = (e: HistoryEntry) =>
    historyBits(e)
      .map((b) => b.text)
      .join("");
  assert.equal(
    text({ day: "2026-11-14", what: "added", by: "ivo", camera: { camera: "c1", name: "Nom Un" } }),
    "ivo · a ajouté Nom Un",
  );
  assert.equal(
    text({ day: "2026-11-08", what: "added", by: "ivo", count: 6, cameras: [] }),
    "ivo · a ajouté 6 caméras",
  );
  assert.equal(
    text({ day: "2026-11-12", what: "seen", by: null, on_site: true, camera: { camera: "n1", name: "Nom Deux" } }),
    "anonyme · a vu Nom Deux sur place",
  );
  const named = historyBits({
    day: "2026-11-12",
    what: "named",
    by: "ana",
    camera: { camera: "n1", name: "Nom Trois" },
    prior: "Nom Deux",
    value: "Nom Trois",
  });
  assert.deepEqual(
    named.map((b) => b.k),
    ["who", "text", "label", "prior", "text", "text"],
  );
  assert.equal(
    text({ day: "2026-11-02", what: "operator", by: null, prior: "unknown", value: "public" }),
    "anonyme · qui filmeinconnu → publique",
  );
  // A written name undone: said without its text, in its entry as in a later one's « avant ».
  assert.equal(text({ what: "named", by: "ana", value: null, withdrawn: true }), "ana · nom retiré");
  assert.equal(
    text({ what: "named", by: "ana", prior: null, prior_withdrawn: true, value: "Nom Trois" }),
    "ana · nomnom retiré → Nom Trois",
  );
  assert.equal(text({ month: "2026-10", what: "osm", count: 12 }), "OpenStreetMap · 12 caméras ajoutées");
  assert.equal(
    text({ month: "2026-10", what: "osm", count: 5, edited: true }),
    "OpenStreetMap · 5 caméras modifiées",
  );
  // The team's gesture is the team's, as on the camera's sheet; an author's is hers.
  const camera = { camera: "n1", name: "Nom Trois" };
  assert.equal(
    text({ what: "undone", of: "named", by: null, by_team: true, camera }),
    "l’équipe · a annulé un changement de Nom Trois",
  );
  assert.equal(text({ what: "kept", by: null, by_team: true, camera }), "l’équipe · a gardé Nom Trois");
  assert.equal(
    text({ what: "undone", of: "named", by: null, by_team: false, camera }),
    "anonyme · a annulé un changement de Nom Trois",
  );
  // A signed pseudonym is a link's text; anonymous is not.
  assert.equal(historyBits({ what: "moved", by: "rev", camera: { camera: "n2", name: "X" } })[0].k, "who");
  const who = historyBits({ what: "moved", by: null, camera: { camera: "n2", name: "X" } })[0];
  assert.ok(who.k === "who" && who.pseudo === null);
  // A signature is a link only where the API says the profile is public.
  const signed = (profile?: true) =>
    historyBits({ what: "moved", by: "ivo", ...(profile && { profile }), camera: null })[0];
  const [shown, kept] = [signed(true), signed()];
  assert.ok(shown.k === "who" && shown.pseudo === "ivo" && shown.signed);
  assert.ok(kept.k === "who" && kept.pseudo === null && kept.signed && kept.text === "ivo");
});

test("history lines agree with their number and their camera's name", () => {
  const text = (e: HistoryEntry) =>
    historyBits(e)
      .map((b) => b.text)
      .join("");
  const group = [{ camera: "c1" }, { camera: "c2" }];
  // Several cameras on one day are one entry, without a camera of its own: said with their count.
  for (const [what, words] of [
    ["undone", "a annulé un changement de 2 caméras"],
    ["restored", "a rétabli un changement de 2 caméras"],
    ["removed", "a supprimé 2 caméras"],
  ] as const)
    assert.equal(text({ what, by: "ivo", count: 2, cameras: group }), `ivo · ${words}`);
  // No camera to name: « d’une », never « de une ».
  assert.equal(text({ what: "undone", by: "ivo" }), "ivo · a annulé un changement d’une caméra");
  assert.equal(text({ what: "restored", by: "ivo" }), "ivo · a rétabli un changement d’une caméra");
  // Before a vowel sound the name takes « d’ », and stays the link it is.
  const hydra = { camera: "c1", name: "Hydre Curieuse" };
  const bits = historyBits({ what: "undone", by: "ivo", camera: hydra });
  assert.deepEqual(
    bits.map((b) => [b.k, b.text]),
    [
      ["who", "ivo"],
      ["text", " · "],
      ["text", "a annulé un changement d’"],
      ["cam", "Hydre Curieuse"],
    ],
  );
  assert.equal(
    text({ what: "restored", by: "ivo", camera: { camera: "c2", name: "Œil Vigilant" } }),
    "ivo · a rétabli un changement d’Œil Vigilant",
  );
  assert.equal(
    text({ what: "undone", by: "ivo", camera: { camera: "c3", name: "Hibou Du Quai" } }),
    "ivo · a annulé un changement de Hibou Du Quai",
  );
  // OpenStreetMap's month: one camera, several, and a thousand.
  assert.equal(text({ month: "2026-10", what: "osm", count: 1 }), "OpenStreetMap · 1 caméra ajoutée");
  assert.equal(
    text({ month: "2026-10", what: "osm", count: 1, edited: true }),
    "OpenStreetMap · 1 caméra modifiée",
  );
  assert.equal(
    text({ month: "2026-10", what: "osm", count: 1234 }),
    "OpenStreetMap · 1\u00a0234 caméras ajoutées",
  );
});

test("a sentence agrees with a number given as it is written", () => {
  const gauge = (n: string | number) => t("go.commune.gauge", { n });
  assert.equal(gauge(1), "1 caméra répertoriée");
  assert.equal(gauge("1"), "1 caméra répertoriée");
  assert.equal(gauge(int(1234)), "1\u00a0234 caméras répertoriées");
  // What is no number keeps the plural and is said as it is.
  assert.equal(gauge("…"), "… caméras répertoriées");
  assert.equal(t("go.commune.who_aria.public", { n: "1" }), "1 publique");
  assert.equal(t("go.commune.who_aria.outdoor", { n: "1" }), "1 privée en extérieur");
  assert.equal(t("go.commune.who_aria.indoor", { n: "2" }), "2 privées en intérieur");
  assert.equal(t("go.commune.others", { n: "1" }), "l’autre →");
  assert.equal(t("go.commune.others", { n: "14" }), "les 14 autres →");
  assert.equal(t("go.classement.more", { n: "1" }), "le suivant →");
});

test("the last changes' marks: one per camera, added or changed, never without a position", () => {
  const m = marks([
    { what: "added", camera: { camera: "c1", name: "A", position: [2.3, 48.8] } },
    { what: "shape", camera: { camera: "c1", name: "A", position: [2.3, 48.8] } },
    { what: "moved", camera: { camera: "n2", name: "B", position: [2.4, 48.9] } },
    { what: "removed", camera: { camera: "n3", name: "C", position: null } },
    { what: "added", count: 2, cameras: [{ camera: "c4", position: [2.5, 48.7] }] },
  ]);
  assert.deepEqual(
    m.map((x) => [x.camera, x.added]),
    [
      ["c1", true],
      ["n2", false],
      ["c4", true],
    ],
  );
});

test("the last changes' marks: a camera added is one, its answers of the same send listed first", () => {
  const c1 = { camera: "c1", name: "A", position: [2.3, 48.8] as [number, number] };
  const m = marks([
    { what: "shape", camera: c1 },
    { what: "height", count: 2, by: "ivo", cameras: [c1, { camera: "c4", position: [2.5, 48.7] }] },
    { what: "added", count: 2, by: "ivo", cameras: [c1, { camera: "c4", position: [2.5, 48.7] }] },
  ]);
  assert.deepEqual(
    m.map((x) => [x.camera, x.added]),
    [
      ["c1", true],
      ["c4", true],
    ],
  );
});

test("Paris, Lyon, Marseille open again: their arrondissements are their units and bounds", () => {
  const idx: Record<string, [string, string, [number, number, number, number]]> = {
    "75101": ["Paris 1er Arrondissement", "75", [2.32, 48.85, 2.35, 48.87]],
    "75102": ["Paris 2e Arrondissement", "75", [2.33, 48.86, 2.36, 48.88]],
    "92026": ["Commune", "92", [2.23, 48.88, 2.27, 48.91]],
  };
  assert.deepEqual(unitsOf(idx, "75056"), ["75101", "75102"]);
  assert.deepEqual(boundsOf(idx, "75056"), [2.32, 48.85, 2.36, 48.88]);
  assert.deepEqual(unitsOf(idx, "92026"), ["92026"]);
  assert.deepEqual(unitsOf(idx, "69123"), []);
  assert.equal(boundsOf(idx, "69123"), null);
});
