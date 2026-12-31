// « Statistiques » (board V-Suivi-stats): what GET /api/review/stats?period= gives, as the
// tab draws it — the four figures, the two bar charts with what a bar says, the same numbers
// as tables, and the three lists. Pure: the state and the width come in, the template's
// values go out (tests/suivi-stats.test.ts). A figure from before its counting is never 0:
// it says « — », or since when.
import { has, t } from "../../i18n";
import { int } from "../numbers.ts";

export type Period = "24h" | "7d" | "30d" | "13m";
export const PERIODS: Period[] = ["24h", "7d", "30d", "13m"];
export type Counted = number | null;
export type Point = { at: string; map: Counted; changes: Counted; signups: Counted };
/** A figure of a split, as the API says it: to the nearest ten, "few" under the floor. */
export type Part = number | "few" | null;
export type Screen = {
  period: Period;
  /** Paris days. */
  today: string;
  start: string;
  since: { map: string | null; added: string | null; signups: string | null };
  points: Point[];
  /** Over 24 h: under the floor, no hour is said. */
  hours_few: boolean;
  totals: { map: Counted; changes: number; signups: Counted };
  /** The period has fewer openings than the floor: nothing of it is split. */
  few: boolean;
  /** Over the period; over 24 h, today's (only the openings have an hour). */
  parts: Record<"opened" | "phone" | "computer" | "sheet" | "add" | "send" | "received", Part>;
  before: { map: Counted; signups: Counted };
  month_before: { month: string; phone: number; computer: number } | null;
  /** Enough openings on the period for the phone's share to be worth saying. */
  phone_share: boolean;
  share_min_openings: number;
  sources: { source: string; n: number | "few" }[];
  departements: { code: string; n: number }[];
  min_openings: number;
};

export type Chart = "map" | "changes";
/** The bar pointed at. */
export type Tip = { chart: Chart; i: number } | null;
export type Ui = {
  tip: Tip;
  table: boolean;
  /** The charts' width, and whether the page is the boards' phone. */
  width: number;
  phone: boolean;
};

const word = (key: string, params: Record<string, string | number> = {}) =>
  t(`go.suivi.stats.${key}`, params);

// --- dates -----------------------------------------------------------------------------------

function dated(iso: string, options: Intl.DateTimeFormatOptions): string {
  const day = new Date(`${iso.length === 7 ? `${iso}-15` : iso.slice(0, 10)}T12:00:00Z`);
  const said = new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(day);
  return said.replace(/(^| )1 /, "$11er ");
}
const short = (day: string) => dated(day, { day: "numeric", month: "short" });
const long = (day: string) => dated(day, { day: "numeric", month: "long" });
const monthLong = (month: string) => dated(month, { month: "long", year: "numeric" });
/** An hour's start as the API writes it, in Paris time: « 14 h ». */
const hour = (start: string) => word("hour", { h: Number(start.slice(11, 13)) });

/** Under an axis. */
function tickWord(period: Period, start: string, last: boolean): string {
  if (period === "24h") return hour(start);
  if (period === "13m") return dated(start, { month: "short", year: "2-digit" });
  return last ? word("today_short") : short(start);
}
/** What a bar and a table's line are of. */
function whenWord(period: Period, start: string): string {
  const day = () => dated(start, { weekday: "long", day: "numeric", month: "short" });
  if (period === "24h") return word("at_hour", { day: day(), hour: hour(start) });
  return period === "13m" ? monthLong(start) : day();
}

// --- the four figures --------------------------------------------------------------------------

const figure = (n: Counted) => (n === null ? "—" : int(n));
const since = (day: string) => word("since", { day: short(day) });
/** Since when, if the period began before the counting did. */
const sinceIn = (s: Screen, from: string | null): string =>
  from === null ? word("not_yet") : from > s.start ? since(from) : "";
const spanWord = (p: Period) => word(`span.${p}`);
const signed = (n: number) => `${n < 0 ? "−" : "+"} ${int(Math.abs(n))}`;

function mapSub(s: Screen): string {
  const { map } = s.totals;
  const before = s.before.map;
  if (map === null || !before) return sinceIn(s, s.since.map);
  const pct = Math.round((100 * (map - before)) / before);
  return word("change_pct", { change: signed(pct), span: spanWord(s.period) });
}

/** The day or the month with the most. */
function changesSub(s: Screen): string {
  if (s.period === "24h") return word("today");
  let top: Point | null = null;
  for (const p of s.points) if ((p.changes ?? 0) > (top?.changes ?? 0)) top = p;
  if (!top) return "";
  const n = int(top.changes as number);
  return s.period === "13m"
    ? word("peak_month", { n, month: dated(top.at, { month: "long" }) })
    : word("peak_day", { n, day: short(top.at) });
}

function signupsSub(s: Screen): string {
  if (s.since.signups && s.since.signups > s.start) return since(s.since.signups);
  if (s.period === "24h") return word("today");
  const { signups } = s.totals;
  if (signups === null || s.before.signups === null) return "";
  return word("change", { change: signed(signups - s.before.signups), span: spanWord(s.period) });
}

/** The phone's share of the loads whose layout was counted. */
function share(phone: number, computer: number): string {
  if (!(phone + computer)) return "—";
  return t("go.suivi.pct", { pct: Math.round((100 * phone) / (phone + computer)) });
}

function phoneSub(s: Screen): string {
  const { phone, computer } = s.parts;
  const n = s.min_openings;
  if (s.few) return word("few_openings", { n });
  if (phone === "few") return word("few_phone", { n });
  if (computer === "few") return word("few_computer", { n });
  if (!s.phone_share) return word("floor", { n: s.share_min_openings });
  if (s.period === "24h" && phone !== null) return word("today");
  const b = s.month_before;
  if (!b) return sinceIn(s, s.since.added);
  const month = dated(b.month, { month: "long" });
  return word("share_month", { share: share(b.phone, b.computer), month });
}

function kpis(s: Screen) {
  const { phone, computer } = s.parts;
  const both = typeof phone === "number" && typeof computer === "number";
  return [
    { n: figure(s.totals.map), word: word("openings_card"), sub: mapSub(s) },
    { n: figure(s.totals.changes), word: word("changes_card"), sub: changesSub(s) },
    { n: figure(s.totals.signups), word: word("signups_card"), sub: signupsSub(s) },
    {
      n: both && s.phone_share ? share(phone, computer) : "—",
      word: word("phone_card"),
      sub: phoneSub(s),
    },
  ];
}

// --- the charts --------------------------------------------------------------------------------

/** The height of each drawing and of its baseline, as the boards draw them. */
const SIZES = {
  wide: { map: { h: 216, base: 196 }, changes: { h: 112, base: 92 } },
  phone: { map: { h: 170, base: 150 }, changes: { h: 90, base: 70 } },
};
const TOP = 22;
/** A bar no wider than this: seven days are not seven blocks. */
const BAR_MAX = 48;

/** The scale's top: the first round number that holds `max`, its half round too. */
export function scaleTop(max: number): number {
  for (const n of [2, 4, 6, 8]) if (max <= n) return n;
  for (let k = 10; ; k *= 10) for (const n of [1, 2, 4, 5]) if (max <= n * k) return n * k;
}

/** A value as SVG writes it. */
const at = (n: number) => String(Math.round(n * 10) / 10);

function drawing(s: Screen, ui: Ui, chart: Chart) {
  const { h, base } = SIZES[ui.phone ? "phone" : "wide"][chart];
  const w = ui.width;
  const n = s.points.length;
  const slot = w / n;
  const bar = Math.min(BAR_MAX, slot - (ui.phone ? Math.max(1.5, slot / 5) : 4));
  const top = scaleTop(Math.max(0, ...s.points.map((p) => p[chart] ?? 0)));
  const y = (v: number) => base - (v / top) * (base - TOP);
  const grid = [top, top / 2].map((v) => ({
    d: `M0 ${at(y(v))}H${w}`,
    x: String(w),
    y: at(y(v) - 5),
    word: int(v),
  }));
  const bars = s.points.flatMap((p, i) => {
    const v = p[chart];
    if (!v) return [];
    const cls = ui.tip?.i === i ? "b1 hi" : "b1";
    const x = at(i * slot + (slot - bar) / 2);
    return [{ cls, x, y: at(y(v)), w: at(bar), h: at(base - y(v)) }];
  });
  const marks = [0, Math.floor((n - 1) / 3), Math.floor((2 * (n - 1)) / 3), n - 1];
  const ticks = [...new Set(marks)].map((i) => {
    const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
    const x = anchor === "start" ? 0 : anchor === "end" ? w : (i + 0.5) * slot;
    const said = tickWord(s.period, s.points[i].at, i === n - 1);
    return { x: at(x), y: String(base + 15), anchor, word: said };
  });
  return {
    box: `0 0 ${w} ${h}`,
    w: String(w),
    h: String(h),
    base: `M0 ${base}H${w}`,
    grid,
    bars,
    ticks,
  };
}

/** What the pointed bar says, beside it. */
function tipOf(s: Screen, ui: Ui, chart: Chart) {
  if (ui.tip?.chart !== chart) return null;
  const p = s.points[ui.tip.i];
  if (!p) return null;
  const x = Math.round((ui.tip.i + 0.5) * (ui.width / s.points.length));
  const openings =
    p.map === null
      ? { n: "—", word: word("openings_unknown") }
      : { n: int(p.map), word: word("openings", { n: p.map }) };
  const changes =
    p.changes === null ? [] : [{ n: int(p.changes), word: word("changes", { n: p.changes }) }];
  // To the left of its bar where the right would not hold it.
  const room = ui.phone ? ui.width / 2 : 190;
  return {
    left: String(x),
    cls: x > ui.width - room ? "tip l" : "tip",
    lines: [openings, ...changes],
    when: whenWord(s.period, p.at),
  };
}

const unit = (p: Period) => (p === "24h" ? "hour" : p === "13m" ? "month" : "day");

function chartVals(s: Screen, ui: Ui, chart: Chart) {
  const title = word(`${chart}_title`);
  if (s.hours_few) {
    const none = word("floor", { n: s.min_openings });
    return { chart, title, since: "", none, svg: null, tip: null };
  }
  const counted = chart === "changes" || s.points.some((p) => p.map !== null);
  const by = unit(s.period);
  const month = by === "month";
  const label = word(`label_${by}`, {
    title,
    from: month ? monthLong(s.points[0].at) : long(s.start),
    to: month ? monthLong(s.today) : long(s.today),
  });
  const from = chart === "map" ? s.since.map : null;
  return {
    chart,
    title,
    since: counted && from && from > s.start ? since(from) : "",
    none: counted ? "" : word("not_yet"),
    svg: counted ? { ...drawing(s, ui, chart), label } : null,
    tip: counted ? tipOf(s, ui, chart) : null,
  };
}

/** The same numbers as a table, the latest first. */
function tableVals(s: Screen) {
  // Changes and accounts have no hour.
  const hours = s.period === "24h";
  const cell = (n: Counted) => ({ n: figure(n), unsaid: n === null ? word("not_counted") : "" });
  const others = hours ? [] : [word("col_changes"), word("col_signups")];
  return {
    caption: word("caption"),
    head: [word(`col_${unit(s.period)}`), word("col_openings"), ...others],
    rows: [...s.points].reverse().map((p) => ({
      when: whenWord(s.period, p.at),
      cells: [cell(p.map), ...(hours ? [] : [cell(p.changes), cell(p.signups)])],
    })),
  };
}

// --- the lists beside --------------------------------------------------------------------------

type Row = { name: string; n: Part };

const percent = (n: Part, base: number): number =>
  base && typeof n === "number" ? Math.min(100, Math.round((100 * n) / base)) : 0;

type Said = { floor: number; notes: string[] };

function list(title: string, rows: Row[], base: number, none: string, { floor, notes }: Said) {
  return {
    title,
    note: notes.filter(Boolean).join(", "),
    none: rows.length ? "" : none,
    rows: rows.map((r) => ({
      name: r.name,
      cls: r.n === "few" ? "few" : "",
      n: r.n === "few" ? word("few", { n: floor }) : figure(r.n),
      width: `width:${percent(r.n, base)}%`,
    })),
  };
}

/** « le Rhône » (dep.art.69) as a list names it: « Rhône ». */
export const departementName = (code: string): string =>
  has(`dep.art.${code}`) ? t(`dep.art.${code}`).replace(/^(le |la |les |l’|l')/i, "") : code;

const SOURCE_WORDS = ["direct", "search", "assistant", "other"];

function lists(s: Screen) {
  const { opened, sheet, add, send, received } = s.parts;
  const counted = s.since.added !== null;
  const floor = s.min_openings;
  const few = s.few ? word("few_openings", { n: floor }) : "";
  const none = !counted ? word("not_yet") : few || word("nothing");
  // What splits the openings has no hour: over 24 h, today's.
  const today = s.period === "24h" && counted ? word("today") : "";
  const partial = counted ? sinceIn(s, s.since.added) : "";
  const funnel: Row[] =
    counted && !s.few
      ? [
          { name: word("step.map"), n: opened },
          { name: word("step.sheet"), n: sheet },
          { name: word("step.add"), n: add },
          { name: word("step.send"), n: send },
          { name: word("step.received"), n: received },
        ]
      : [];
  const sources = s.sources.map((r) => ({
    name: SOURCE_WORDS.includes(r.source) ? word(`source.${r.source}`) : r.source,
    n: r.n,
  }));
  const deps = s.departements.map((d) => ({ name: departementName(d.code), n: d.n as Part }));
  const most = (rows: Row[]) =>
    Math.max(0, ...rows.map((r) => (typeof r.n === "number" ? r.n : 0)));
  const from = deps.length ? word("floor", { n: floor }) : "";
  const noDep = counted && !s.few ? word("no_departement", { n: floor }) : none;
  return [
    list(word("funnel"), funnel, typeof opened === "number" ? opened : 0, none, {
      floor,
      notes: [today, partial],
    }),
    list(word("sources"), sources, most(sources), none, { floor, notes: [today] }),
    list(word("departements"), deps, most(deps), noDep, { floor, notes: [today, from] }),
  ];
}

export function statsVals(s: Screen, ui: Ui) {
  const charts: Chart[] = s.period === "24h" ? ["map"] : ["map", "changes"];
  // No hour said: the block says why, and there is no table of them to turn to.
  const table = ui.table && !s.hours_few;
  return {
    kpis: kpis(s),
    charts: table ? [] : charts.map((c) => chartVals(s, ui, c)),
    table: table ? tableVals(s) : null,
    toggle: s.hours_few ? "" : word(table ? "as_chart" : "as_table"),
    lists: lists(s),
    // Once, under the lists: what splits the openings is not said as counted.
    rounded: s.since.added !== null && !s.few ? word("rounded") : "",
  };
}
