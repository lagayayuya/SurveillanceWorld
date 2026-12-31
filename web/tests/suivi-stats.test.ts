// « Statistiques » as the tab draws it (src/go/suivi/stats.ts) from the API's figures: the
// boards' four figures and two charts, a number not counted yet never 0, a day, a site and a
// month with nothing, the table with the charts' numbers. The browser side is
// bench/smoke-suivi.mjs.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { Point, Screen, Ui } from "../src/go/suivi/stats.ts";

register("./index-flag-hooks.mjs", import.meta.url);
const { statsVals, scaleTop, departementName } = await import("../src/go/suivi/stats.ts");

const NB = "\u00a0";
const days = (n: number, last = "2026-12-27"): string[] =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(`${last}T12:00:00Z`) - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10),
  );

/** Thirty days counted whole, the board's figures. */
function screen(over: Partial<Screen> = {}): Screen {
  const at = days(30);
  const points: Point[] = at.map((d, i) => ({
    at: d,
    map: d === "2026-12-19" ? 412 : 100 + i,
    changes: d === "2026-12-19" ? 31 : 3,
    signups: i % 10 === 0 ? 1 : 0,
  }));
  return {
    period: "30d",
    today: "2026-12-27",
    start: at[0],
    since: { map: "2026-10-17", added: "2026-10-30", signups: null },
    points,
    hours_few: false,
    totals: { map: 4366, changes: 230, signups: 12 },
    few: false,
    parts: { opened: 4366, phone: 2969, computer: 1397, sheet: 1730, add: 214, send: 40, received: 96 },
    before: { map: 3164, signups: 8 },
    month_before: { month: "2026-11", phone: 610, computer: 390 },
    phone_share: true,
    share_min_openings: 100,
    sources: [
      { source: "direct", n: 2460 },
      { source: "mastodon.social", n: 812 },
      { source: "search", n: 604 },
      { source: "other", n: 388 },
    ],
    departements: [
      { code: "75", n: 611 },
      { code: "69", n: 344 },
      { code: "13", n: 208 },
      { code: "27", n: 96 },
    ],
    min_openings: 10,
    ...over,
  };
}
const UI: Ui = { tip: null, table: false, width: 858, phone: false };
const text = (v: unknown) => JSON.stringify(v).replaceAll("\\u00a0", " ").replaceAll(NB, " ");

test("the board's four figures", () => {
  const { kpis } = statsVals(screen(), UI);
  assert.deepEqual(
    kpis.map((k) => [k.n, k.word, k.sub].map((x) => x.replaceAll(NB, " "))),
    [
      ["4 366", "ouvertures de la carte", "+ 38 % sur 30 jours"],
      ["230", "changements", "31 le 19 déc."],
      ["12", "comptes créés", "+ 4 sur 30 jours"],
      ["68 %", "au téléphone", "61 % en novembre"],
    ],
  );
});

test("the two charts as the boards draw them: the scale, four dates, a bar a day", () => {
  const { charts } = statsVals(screen(), UI);
  const [map, changes] = charts.map((c) => c.svg);
  assert.equal(map?.box, "0 0 858 216");
  assert.deepEqual(map?.grid.map((g) => [g.word, g.d]), [
    ["500", "M0 22H858"],
    ["250", "M0 109H858"],
  ]);
  assert.deepEqual(changes?.grid.map((g) => [g.word, g.d]), [
    ["40", "M0 22H858"],
    ["20", "M0 57H858"],
  ]);
  assert.deepEqual(map?.ticks.map((k) => k.word.replaceAll(NB, " ")), [
    "28 nov.", "7 déc.", "17 déc.", "auj.",
  ]);
  assert.equal(map?.bars.length, 30);
  assert.deepEqual([map?.bars[0].x, map?.bars[0].w], ["2", "24.6"]);
  const phone = statsVals(screen(), { ...UI, width: 358, phone: true }).charts[0].svg;
  assert.deepEqual([phone?.box, phone?.grid[1].d], ["0 0 358 170", "M0 86H358"]);
});

test("what a bar says, turned to its left near the right edge", () => {
  const i = screen().points.findIndex((p) => p.at === "2026-12-19");
  const { charts } = statsVals(screen(), { ...UI, tip: { chart: "map", i } });
  assert.deepEqual(text(charts[0].tip), text({
    left: "615",
    cls: "tip",
    lines: [
      { n: "412", word: "ouvertures" },
      { n: "31", word: "changements" },
    ],
    when: "samedi 19 déc.",
  }));
  assert.equal(charts[1].tip, null);
  assert.equal(charts[0].svg?.bars[i].cls, "b1 hi");
  const last = statsVals(screen(), { ...UI, tip: { chart: "map", i: 29 } }).charts[0].tip;
  assert.equal(last?.cls, "tip l");
});

test("a day not counted yet has no bar, says — and since when, never 0", () => {
  // Counted since the 27th alone: a site of one day.
  const points = screen().points.map((p, i) => ({ ...p, map: i === 29 ? 7 : null }));
  const s = screen({
    points,
    since: { map: "2026-12-27", added: "2026-12-27", signups: null },
    totals: { ...screen().totals, map: 7 },
    before: { map: null, signups: 8 },
    month_before: null,
  });
  const v = statsVals(s, { ...UI, tip: { chart: "map", i: 0 } });
  assert.equal(v.charts[0].svg?.bars.length, 1);
  assert.equal(v.charts[0].since.replaceAll(NB, " "), "compté depuis le 27 déc.");
  assert.match(text(v.charts[0].tip), /"n":"—","word":"ouvertures, non comptées"/);
  assert.equal(v.kpis[0].sub.replaceAll(NB, " "), "compté depuis le 27 déc.");
  assert.equal(v.kpis[3].sub.replaceAll(NB, " "), "compté depuis le 27 déc.");
  const table = statsVals(s, { ...UI, table: true }).table;
  assert.equal(table?.rows[29].cells[0].n, "—");
  assert.equal(table?.rows[29].cells[0].unsaid, "non compté");
});

test("nothing counted at all: no chart, no figure, each list says so", () => {
  const nothing = { opened: null, phone: null, computer: null, sheet: null, add: null, send: null, received: null };
  const s = screen({
    since: { map: null, added: null, signups: null },
    points: screen().points.map((p) => ({ ...p, map: null, changes: 0, signups: 0 })),
    totals: { map: null, signups: 0, changes: 0 },
    parts: nothing,
    before: { map: null, signups: 0 },
    month_before: null,
    sources: [],
    departements: [],
  });
  const v = statsVals(s, UI);
  assert.deepEqual([v.charts[0].svg, v.charts[0].none], [null, "pas encore compté"]);
  assert.deepEqual(v.kpis.map((k) => k.n), ["—", "0", "0", "—"]);
  assert.equal(v.kpis[0].sub, "pas encore compté");
  assert.deepEqual(v.lists.map((l) => [l.none, l.rows.length]), [
    ["pas encore compté", 0],
    ["pas encore compté", 0],
    ["pas encore compté", 0],
  ]);
});

test("a month with nothing keeps its axes and says 0", () => {
  const s = screen({
    points: screen().points.map((p) => ({ ...p, map: 0, changes: 0 })),
    totals: { map: 0, changes: 0, signups: 0 },
    few: true,
    parts: {
      opened: "few", phone: "few", computer: "few", sheet: "few", add: "few", send: "few", received: "few",
    },
    before: { map: 0, signups: 0 },
    sources: [],
    departements: [],
    month_before: null,
  });
  const v = statsVals(s, UI);
  assert.deepEqual(v.charts.map((c) => [c.svg?.bars.length, c.svg?.grid[0].word]), [[0, "2"], [0, "2"]]);
  assert.deepEqual(v.kpis.map((k) => k.n), ["0", "0", "0", "—"]);
});

test("under ten openings nothing is split: the figure and the three lists say so", () => {
  const few = {
    opened: "few", phone: "few", computer: "few", sheet: "few", add: "few", send: "few", received: "few",
  } as const;
  const v = statsVals(
    screen({ few: true, parts: few, sources: [], departements: [], month_before: null }),
    UI,
  );
  assert.equal(v.kpis[3].n, "—");
  assert.equal(v.kpis[3].sub.replaceAll(NB, " "), "moins de 10 ouvertures");
  assert.deepEqual(
    v.lists.map((l) => [l.none.replaceAll(NB, " "), l.rows.length, l.note]),
    [
      ["moins de 10 ouvertures", 0, ""],
      ["moins de 10 ouvertures", 0, ""],
      ["moins de 10 ouvertures", 0, ""],
    ],
  );
});

test("a line under ten says so, with no bar; a device under ten gives no share", () => {
  const s = screen({
    parts: { opened: 40, phone: 37, computer: "few", sheet: 12, add: "few", send: "few", received: "few" },
    sources: [
      { source: "direct", n: 30 },
      { source: "mastodon.social", n: "few" },
    ],
    departements: [],
  });
  const v = statsVals(s, UI);
  assert.equal(v.kpis[3].n, "—");
  assert.equal(v.kpis[3].sub.replaceAll(NB, " "), "moins de 10 à l’ordinateur");
  const [funnel, sources, deps] = v.lists;
  assert.deepEqual(
    funnel.rows.map((r) => [r.name.replaceAll(NB, " "), r.n.replaceAll(NB, " "), r.width]),
    [
      ["carte ouverte", "40", "width:100%"],
      ["fiche ouverte", "12", "width:30%"],
      ["« + ajouter »", "moins de 10", "width:0%"],
      ["« envoyer » sans compte", "moins de 10", "width:0%"],
      ["ajouts reçus", "moins de 10", "width:0%"],
    ],
  );
  assert.deepEqual(
    sources.rows.map((r) => [r.n.replaceAll(NB, " "), r.width]),
    [
      ["30", "width:100%"],
      ["moins de 10", "width:0%"],
    ],
  );
  assert.equal(deps.none.replaceAll(NB, " "), "aucun département ouvert 10 fois");
  // No bar for such a line: its words take the bar's place (the column holds figures).
  assert.deepEqual(funnel.rows.map((r) => r.cls), ["", "", "few", "few", "few"]);
  const phone = statsVals(screen({ parts: { ...s.parts, phone: "few", computer: 37 } }), UI);
  assert.equal(phone.kpis[3].sub.replaceAll(NB, " "), "moins de 10 au téléphone");
});

test("under ten openings no hour is drawn, as a chart or a table: the block says why", () => {
  const s = screen({
    period: "24h",
    points: [],
    hours_few: true,
    start: "2026-12-27",
    totals: { map: 1, changes: 1, signups: 0 },
  });
  for (const table of [false, true]) {
    const v = statsVals(s, { ...UI, table });
    assert.deepEqual(
      v.charts.map((c) => [c.chart, c.none.replaceAll(NB, " "), c.svg, c.since]),
      [["map", "à partir de 10 ouvertures", null, ""]],
    );
    assert.deepEqual([v.table, v.toggle], [null, ""]);
    assert.equal(v.kpis[0].n, "1");
  }
});

test("the splits are said to be rounded, once, and no bar passes its row", () => {
  // 15 openings, 15 sheets: the total stays, the line is said to the ten.
  const parts = { opened: 15, phone: 10, computer: 10, sheet: 20, add: "few", send: "few", received: 1 } as const;
  const v = statsVals(screen({ parts, month_before: null, phone_share: false }), UI);
  assert.equal(v.rounded, "arrondi à la dizaine");
  assert.equal(text(v).split("arrondi").length, 2);
  // Under a hundred openings no share: two figures to the ten make none worth saying.
  assert.equal(v.kpis[3].n, "—");
  assert.equal(v.kpis[3].sub.replaceAll(NB, " "), "à partir de 100 ouvertures");
  const [funnel] = v.lists;
  assert.deepEqual(
    funnel.rows.map((r) => [r.n.replaceAll(NB, " "), r.width]),
    [
      ["15", "width:100%"],
      ["20", "width:100%"],
      ["moins de 10", "width:0%"],
      ["moins de 10", "width:0%"],
      ["1", "width:7%"],
    ],
  );
  // Nothing split, nothing rounded to speak of.
  const few = { opened: "few", phone: "few", computer: "few", sheet: "few", add: "few", send: "few", received: "few" } as const;
  assert.equal(statsVals(screen({ few: true, parts: few, sources: [], departements: [] }), UI).rounded, "");
  const unsaid = { opened: null, phone: null, computer: null, sheet: null, add: null, send: null, received: null };
  const before = screen({ since: { map: null, added: null, signups: null }, parts: unsaid, sources: [], departements: [] });
  assert.equal(statsVals(before, UI).rounded, "");
});

test("the table holds the charts' numbers, the latest first", () => {
  const { table, charts } = statsVals(screen(), { ...UI, table: true });
  assert.equal(charts.length, 0);
  assert.deepEqual(table?.head, ["jour", "ouvertures", "changements", "comptes créés"]);
  assert.equal(table?.rows.length, 30);
  assert.equal(table?.rows[8].when.replaceAll(NB, " "), "samedi 19 déc.");
  assert.deepEqual(table?.rows[8].cells.map((c) => c.n), ["412", "31", "0"]);
});

test("24 h by the hour (no hourly changes), 13 months by the month", () => {
  const hours = Array.from({ length: 24 }, (_, i) => ({
    at: `2026-12-27T${String(i).padStart(2, "0")}:00:00+01:00`,
    map: i,
    changes: null,
    signups: null,
  }));
  const h = statsVals(screen({ period: "24h", points: hours, start: "2026-12-27" }), UI);
  assert.deepEqual(h.charts.map((c) => c.chart), ["map"]);
  assert.deepEqual(h.charts[0].svg?.ticks.map((k) => k.word.replaceAll(NB, " ")), [
    "0 h", "7 h", "15 h", "23 h",
  ]);
  assert.equal(h.kpis[1].sub, "aujourd’hui");
  // What splits the openings has no hour: today's, and each block says so.
  assert.equal(h.kpis[3].sub, "aujourd’hui");
  assert.deepEqual(
    h.lists.map((l) => l.note.replaceAll(NB, " ")),
    ["aujourd’hui", "aujourd’hui", "aujourd’hui, à partir de 10 ouvertures"],
  );
  const t = statsVals(screen({ period: "24h", points: hours }), { ...UI, table: true }).table;
  assert.deepEqual(t?.head, ["heure", "ouvertures"]);

  const months = Array.from({ length: 13 }, (_, i) => ({
    at: new Date(Date.UTC(2025, 11 + i, 15)).toISOString().slice(0, 7),
    map: 10,
    changes: i,
    signups: 0,
  }));
  const m = statsVals(screen({ period: "13m", points: months, start: "2025-12-01" }), UI);
  assert.deepEqual(m.charts[0].svg?.ticks.map((k) => k.word.replaceAll(NB, " ")), [
    "déc. 25", "avr. 26", "août 26", "déc. 26",
  ]);
  assert.equal(m.charts[0].svg?.bars[0].w, "48");
  assert.equal(m.kpis[1].sub.replaceAll(NB, " "), "12 en décembre");
});

test("a source by its words or its name, a département by its name", () => {
  const [, sources, deps] = statsVals(screen(), UI).lists;
  assert.deepEqual(sources.rows.map((r) => [r.name, r.width]), [
    ["adresse tapée ou lien privé", "width:100%"],
    ["mastodon.social", "width:33%"],
    ["un moteur de recherche", "width:25%"],
    ["autres sites", "width:16%"],
  ]);
  assert.deepEqual(deps.rows.map((r) => r.name), ["Paris", "Rhône", "Bouches-du-Rhône", "Eure"]);
  assert.equal(departementName("2A"), "Corse-du-Sud");
  assert.equal(departementName("zz"), "zz");
});

test("the scale's top holds the figure, its half a round number", () => {
  assert.deepEqual(
    [0, 1, 5, 9, 31, 412, 500, 501, 4366].map(scaleTop),
    [2, 2, 6, 10, 40, 500, 500, 1000, 5000],
  );
});
