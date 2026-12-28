// A line of the team page once chosen (boards V-Suivi-*): the API's sheet turned into what the
// template draws (fiche.html) and what the map does (carte.ts). Pure: no request, no DOM; a
// gesture is described (what it asks, what it sends, what it says once done), the view runs it.
import { t } from "../../i18n";
import type { Rich, RichItem } from "../dc.ts";
import { int } from "../numbers.ts";
import type {
  Account,
  BurstSheet,
  CameraView,
  ChangeSheet,
  DisagreementSheet,
  DuplicateSheet,
  GestureSheet,
  Info,
  Item,
  Line,
  NameSheet,
  OpenItem,
  Person,
  RemovalSheet,
  Why,
} from "./api.ts";
import type { Bands, Look, Pin, Scene } from "./carte.ts";
import { levelOf, recognises, rings, shown } from "./field.ts";
import { ICONS, type Stroke, wedges } from "./glyphs.ts";
import { viewHash } from "./place.ts";
import * as W from "./words.ts";

/** A gesture's button. `ask`: what it will do, said first, and « confirmer » waited for; without
 * it, the gesture takes nothing away and is done at once. */
export type Act = {
  id: string;
  word: string;
  small?: string;
  /** `end`: on the far right of the others. */
  cls?: "pri" | "q" | "q end" | "";
  ask?: string;
  /** A grave gesture: the server asks the password for it, each time (`proved`). The window says
   * what it does (`what`) and takes the place of `ask`. */
  grave?: { title: string; what: string; verb: string };
  path?: string;
  body?: unknown;
  // biome-ignore lint/suspicious/noExplicitAny: each route's own answer
  done?: string | ((answer: any) => string);
  /** What is said once it is done offers this one beside its way back. */
  offers?: Act;
  /** Not a gesture: an address of this page, or a panel of the sheet. */
  href?: string;
  panel?: "limit" | "role";
  /** The account is gone with it. */
  leaves?: boolean;
  /** What the account is once done: in the page at once, before its sheet is read again. */
  sets?: Partial<Pick<Account, "role" | "daily_limit" | "disabled">>;
};
export type Cell = {
  cls: string;
  rose: string | null;
  text: string;
  small: string;
};
export type Row = {
  key: string;
  cls: string;
  sign: string;
  signWord: string;
  icon: Stroke[];
  name: string;
  note: string;
  cells: Cell[];
  act: Act | null;
};
export type Vote = {
  cls: string;
  n: string;
  rose: string | null;
  who: string;
  what: string;
  when: string;
};
export type Sheet = {
  key: string;
  title: string;
  sub: Rich;
  scene: Scene | null;
  /** « ouvrir sur la carte → », to the public page. */
  href: string;
  facts: { dt: string; dd: string }[];
  bars: { name: string; n: string; pct: string }[];
  votes: Vote[];
  /** The votes numbered, as the fields on the map. */
  numbered: boolean;
  table: {
    cols: { word: string; letter: string; hidden: boolean }[];
    rows: Row[];
  } | null;
  notes: { b: string; text: Rich }[];
  acts: Act[];
};
export type Context = { today: string; admin: boolean };

const SIGN_NE = "≠";
export const cameraHref = (camera: string, at: [number, number]): string =>
  `/?cam=${encodeURIComponent(camera)}#18/${at[1].toFixed(5)}/${at[0].toFixed(5)}`;
const pointsHref = (points: readonly { at: [number, number] }[]): string =>
  points.length ? `/${viewHash(points.map((p) => p.at))}` : "/";
export const accountHref = (id: string): string =>
  `/revue?vue=comptes&compte=${encodeURIComponent(id)}`;
/** A pseudonym, leading to her public profile when she has one. */
export const personRich = (p: Person | undefined): RichItem =>
  p?.public
    ? { a: { href: `/?profil=${encodeURIComponent(p.pseudonym)}`, text: p.pseudonym } }
    : W.whoWord(p);

const cell = (v: W.Value, old = false): Cell => ({
  cls: old && !v.none ? "old" : v.none ? "no" : "",
  rose: v.rose && wedges(v.rose),
  text: v.text,
  small: v.small,
});
const words = (text: string, small = "", cls = ""): Cell => ({ cls, rose: null, text, small });
const col = (word: string, letter = "", hidden = false) => ({ word, letter, hidden });
const first = () => col(t("go.suivi.col.info"), "", true);
const base = (
  key: string,
): Pick<Sheet, "key" | "facts" | "bars" | "votes" | "numbered" | "table" | "notes"> => ({
  key,
  facts: [],
  bars: [],
  votes: [],
  numbered: false,
  table: null,
  notes: [],
});
const pin = (v: CameraView, more: Partial<Pin> = {}): Pin => ({
  at: v.at,
  kind: v.kind,
  label: v.name ?? t("go.suivi.camera"),
  ...more,
});
/** What the map cannot show of a field, said under its table: indoors, a wall before it, or that
 * the fields are drawn where they detect (the level the frame really draws, `scene`): because the
 * camera in force recognises nobody, else (one that does is drawn at that level too) said of the
 * drawing alone. `now`: the camera or cameras in force, the first the one spoken of. */
const unseen = (
  scene: Scene | null | undefined,
  ...now: (CameraView | null | undefined)[]
): Sheet["notes"] => {
  const [v] = now;
  const fields = (scene?.fields ?? []).map((f) => f.bands);
  const level = levelOf(fields);
  const far = level === 1 && fields.some((b) => shown(b, level).length > 0);
  // Said of the camera only when it has a field in force and none recognises.
  const blind =
    now.some((c) => shown(c?.bands).length > 0) && !now.some((c) => recognises(c?.bands));
  const detects = blind ? "detects" : "detects_too";
  const why =
    v?.no_field === "indoor" ? "indoor" : v && walled(v.bands) ? "wall" : far ? detects : "";
  return why ? [{ b: t("go.suivi.field"), text: t(`go.suivi.field.${why}`) }] : [];
};
/** A field of less than 3 m: the camera looks into a wall, nothing of it reads on the map. */
export function walled(bands: Bands | undefined): boolean {
  const at = shown(bands).flatMap((f) => rings(f.geometry).flat());
  if (!at.length) return false;
  const span = (k: 0 | 1) => Math.max(...at.map((p) => p[k])) - Math.min(...at.map((p) => p[k]));
  const lat = 111_320;
  return Math.hypot(span(1) * lat, span(0) * lat * Math.cos((at[0][1] * Math.PI) / 180)) < 3;
}
/** Two fields drawn alike: one is enough. */
export const alike = (a: Bands | undefined, b: Bands | undefined): boolean =>
  JSON.stringify((a?.features ?? []).map((f) => f.geometry)) ===
  JSON.stringify((b?.features ?? []).map((f) => f.geometry));
const one = (key: string, v: CameraView, say: string, more: Partial<Scene> = {}): Scene => ({
  key,
  say,
  fields: [{ bands: v.bands ?? null, look: 1 }],
  pins: [pin(v, { look: "sel" })],
  ...more,
});

/** Over this, « tout annuler » is a grave gesture: lacarte.api.suivi.PROVED_OVER, which decides. */
export const PROVED_OVER = 10;
/** What an undoing of `n` changes asks: the window over PROVED_OVER, else its question in place. */
const sweeping = (n: number, title: string, what: string): Pick<Act, "ask" | "grave"> =>
  n > PROVED_OVER
    ? { grave: { title, what, verb: t("go.suivi.act.undo_all", { n: int(n) }) } }
    : { ask: what };

const other = (why: Why): Why => (why === "wrong" ? "asked" : "wrong");
/** Why these cameras are off the map, changed to `why`: one click, both ways. */
const reason = (cameras: string[], why: Why, deep = true): Act => ({
  id: "why",
  word: W.whyWord(why),
  path: "suivi/why",
  body: { cameras, why },
  done: t("go.suivi.done.why", { why: W.whyWord(why) }),
  ...(deep ? { offers: reason(cameras, other(why), false) } : {}),
});
/** « supprimer la caméra », whatever the line is about: on the right of the other gestures, and
 * without a question, for one click puts it back. As wrong or a duplicate: what says it is done
 * offers « à la demande de quelqu’un ». */
const deletion = (cameras: string[], cls: Act["cls"] = "q end"): Act => ({
  id: "delete-camera",
  word: t(cameras.length > 1 ? "go.suivi.act.delete_both" : "go.suivi.act.delete_camera"),
  cls,
  path: "suivi/delete",
  body: { cameras },
  done: t("go.suivi.done.deleted", { n: cameras.length }),
  offers: reason(cameras, "asked"),
});
/** « remettre la caméra »: the deletion's own line, reversed; one someone asked to take off, only
 * once that was read (the server holds to it: 409 asked). */
const putBack = (seqs: number[], why?: Why | null, effect?: GestureSheet["effect"]): Act => ({
  id: "put-back",
  word: t("go.suivi.act.put_back"),
  cls: "pri",
  path: "suivi/reverse",
  ...(why === "asked"
    ? { ask: t("go.suivi.confirm.put_back_asked"), body: { seqs, asked: true } }
    : { body: { seqs } }),
  done: (r: W.Did) => W.doneWords(r, effect),
});
/** Its camera is out of the data since: when it would be on the map again. */
const nextData = (b: string) => ({ b, text: t("go.suivi.done.next_data", { n: 1 }) });
const onMap = (v: CameraView | null | undefined): v is CameraView => !!v && !v.removed && !v.hidden;

// --- « à trancher » ------------------------------------------------------------------------------

export function itemSheet(it: OpenItem, c: Context): Sheet {
  switch (it.type) {
    case "duplicate":
      return duplicate(it, it.sheet as DuplicateSheet, c);
    case "removal":
      return removal(it, it.sheet as RemovalSheet, c);
    case "disagreement":
      return disagreement(it, it.sheet as DisagreementSheet, c);
    case "burst":
      return burst(it, it.sheet as BurstSheet, c);
    default:
      return held(it, it.sheet as NameSheet, c);
  }
}

const dismiss = (it: Item, word: string): Act[] =>
  it.dismiss
    ? [
        {
          id: "dismiss",
          word,
          cls: "q",
          path: "suivi/dismiss",
          body: it.dismiss,
          done: t("go.suivi.done.dismiss"),
        },
      ]
    : [];

/** « forme, hauteur et direction ». */
const listed = (names: string[]): string =>
  names.join(", ").replace(/, ([^,]*)$/, ` ${t("go.suivi.and")} $1`);

function duplicate(it: OpenItem, s: DuplicateSheet, c: Context): Sheet {
  const [a, b] = s.sides;
  const m = Number(it.facts.m ?? 0);
  const letter = (v: { side: "a" | "b" }) => v.side.toUpperCase();
  // Two values the page would write alike are alike (« non relevée », asked or not).
  const says = (v: CameraView, k: Line) => {
    const x = W.viewValue(k, v.lines[k]);
    return `${x.text}|${x.small}`;
  };
  const differ = s.differ.filter((k) => k !== "position" && says(a, k) !== says(b, k));
  const same = [...s.alike, ...s.differ.filter((k) => k !== "position" && !differ.includes(k))];
  const rows: Row[] = differ.map((k) => ({
    key: k,
    cls: "ne",
    sign: SIGN_NE,
    signWord: t("go.suivi.sign.differs"),
    icon: ICONS[k] ?? [],
    name: W.lineWord(k),
    note: "",
    cells: s.sides.map((v) => cell(W.viewValue(k, v.lines[k]))),
    act: null,
  }));
  rows.push({
    key: "arrival",
    cls: "ne",
    sign: SIGN_NE,
    signWord: t("go.suivi.sign.differs"),
    icon: ICONS.day,
    name: t("go.suivi.arrival"),
    note: "",
    cells: s.sides.map((v) =>
      words(
        v.arrived ? W.saidWord(v.arrived) : v.osm ? "OpenStreetMap" : t("go.suivi.anonymous"),
        [
          v.arrived ? W.dayWord(v.arrived.day, c.today) : W.monthWord(v.osm_month),
          t("go.suivi.surveyed", v.surveyed),
        ].join(" · "),
      ),
    ),
    act: null,
  });
  const allowed = s.keep.filter((k) => k.allowed);
  const side = (id: string) => s.sides.find((v) => v.camera === id) as (typeof s.sides)[number];
  const merge = (k: DuplicateSheet["keep"][number], answers: boolean): Act => {
    const [keep, drop] = [side(k.keep), side(k.drop)];
    const taken = answers ? k.take.map(W.lineWord) : [];
    const lines = listed(taken);
    return {
      id: `keep-${keep.side}${answers && taken.length ? "-with" : ""}`,
      word: t("go.suivi.act.keep_side", { side: letter(keep) }),
      small: taken.length ? t("go.suivi.act.with_lines", { lines, side: letter(drop) }) : "",
      ask: [
        t("go.suivi.confirm.merge", { side: letter(drop), name: drop.name ?? "" }),
        taken.length ? t("go.suivi.confirm.merge_with", { lines, side: letter(keep) }) : "",
        !answers && k.take.length ? t("go.suivi.confirm.merge_without") : "",
        answers && k.renamed
          ? t("go.suivi.confirm.renamed", { side: letter(keep), name: k.renamed })
          : "",
        t("go.suivi.confirm.back"),
      ]
        .filter(Boolean)
        .join(" "),
      path: "suivi/merge",
      body: {
        keep: k.keep,
        drop: k.drop,
        answers,
        ...(answers ? { take: k.take } : {}),
        seen: k.seen,
      },
      done: t("go.suivi.done.merge", {
        keep: (answers && k.renamed) || keep.name || letter(keep),
      }),
    };
  };
  // Against a camera of OpenStreetMap only one can stay: with the other's answers, or without.
  const keeps =
    allowed.length === 1 && allowed[0].take.length
      ? [merge(allowed[0], false), merge(allowed[0], true)]
      : allowed.map((k) => merge(k, true));
  const scene: Scene = {
    key: it.key,
    say: t("go.suivi.map.duplicate", { a: a.name ?? "", b: b.name ?? "", m: W.metres(m) }),
    fields: [
      { bands: a.bands ?? null, look: 1 },
      { bands: b.bands ?? null, look: 2 },
    ],
    pins: s.sides.map((v) =>
      pin(v, { letter: letter(v), label: `${letter(v)}, ${v.name ?? t("go.suivi.camera")}` }),
    ),
  };
  return {
    ...base(it.key),
    title: t("go.suivi.type.duplicate"),
    sub: W.dots(
      W.placeRich(it.label),
      m < 0.5 ? t("go.suivi.same_place") : t("go.suivi.apart", { m: W.metres(m) }),
    ),
    href: cameraHref(a.camera, a.at),
    scene,
    table: {
      cols: [first(), ...s.sides.map((v) => col(v.name ?? "", letter(v)))],
      rows,
    },
    notes: [
      ...(same.length
        ? [
            {
              b: t("go.suivi.alike"),
              text: W.dots(...same.map((k) => W.lineSays(k, a.lines[k]))),
            },
          ]
        : []),
      ...(it.facts.said_distinct
        ? [{ b: t("go.suivi.at_add"), text: t("go.suivi.said_distinct") }]
        : []),
      ...unseen(scene, a, b),
    ],
    acts: [
      ...dismiss(it, t("go.suivi.act.distinct")),
      ...keeps,
      deletion(s.sides.map((v) => v.camera)),
    ],
  };
}

function removal(it: OpenItem, s: RemovalSheet, c: Context): Sheet {
  const v = s.view;
  const where = (x: { on_site: boolean }) => W.siteWord(x.on_site);
  const votes: Vote[] = [
    ...s.gone.map((g) => ({
      cls: "",
      n: "",
      rose: null,
      who: W.whoWord(g.account),
      what: t(`go.suivi.vote.${g.explicit ? "asked" : "gone"}`, { where: where(g) }),
      when: W.dayWord(g.day, c.today),
    })),
    ...s.saw.map((g) => ({
      cls: "m",
      n: "",
      rose: null,
      who: W.whoWord(g.account),
      what: t(`go.suivi.vote.${g.what}`, { where: where(g) }),
      when: W.dayWord(g.day, c.today),
    })),
    ...(s.osm
      ? [
          {
            cls: "m",
            n: "",
            rose: null,
            who: "OpenStreetMap",
            what: t(`go.suivi.vote.${s.osm.edited ? "osm_edited" : "osm"}`),
            when: W.monthWord(s.osm.month),
          },
        ]
      : []),
  ];
  const scene = v && one(it.key, v, t("go.suivi.map.one", { name: v.name ?? "" }));
  return {
    ...base(it.key),
    title: t("go.suivi.title.removal"),
    sub: W.placeRich(it.label),
    href: v ? cameraHref(v.camera, v.at) : "/",
    scene,
    votes,
    notes: v
      ? [
          {
            b: t("go.suivi.bears"),
            text: W.dots(
              v.name,
              ...W.bears(v),
              s.named_by && t("go.suivi.named_by", { who: W.whoWord(s.named_by.account) }),
            ),
          },
          ...unseen(scene, v),
        ]
      : [],
    acts: [
      {
        id: "remove",
        word: t("go.suivi.act.delete_camera"),
        cls: "pri",
        path: "suivi/removal",
        body: { camera: it.camera, decision: "remove" },
        done: t("go.suivi.done.deleted", { n: 1 }),
        offers: reason([it.camera ?? ""], "asked"),
      },
      {
        id: "keep",
        word: t("go.suivi.act.keep"),
        path: "suivi/removal",
        body: { camera: it.camera, decision: "keep" },
        done: t("go.suivi.done.keep"),
      },
    ],
  };
}

function disagreement(it: OpenItem, s: DisagreementSheet, c: Context): Sheet {
  // The latest said first, what the base says last; a value said twice keeps its number.
  const latest = (o: DisagreementSheet["opinions"][number]) => o.said[0]?.day ?? "";
  const opinions = [...s.opinions].sort((a, b) => latest(b).localeCompare(latest(a)));
  const values: { text: string; opinions: typeof opinions }[] = [];
  const says = (o: (typeof opinions)[number]) => {
    const v = W.sayValue(s.line, o.value);
    return { ...v, whole: v.small ? `${v.text} · ${v.small}` : v.text };
  };
  for (const o of opinions) {
    const text = says(o).whole;
    const same = values.find((x) => x.text === text);
    if (same) same.opinions.push(o);
    else values.push({ text, opinions: [o] });
  }
  const number = (o: (typeof opinions)[number]) =>
    values.findIndex((x) => x.opinions.includes(o)) + 1;
  const votes: Vote[] = opinions.flatMap((o) => {
    const v = says(o);
    const row = {
      n: String(number(o)),
      rose: s.line === "direction" && v.rose ? wedges(v.rose) : null,
      who: v.whole,
    };
    if (!o.said.length)
      return [
        {
          ...row,
          cls: "m",
          what: o.source === "osm" ? "OpenStreetMap" : t("go.suivi.vote.at_add"),
          when: o.month ? W.monthWord(o.month) : "",
        },
      ];
    return o.said.map((x) => ({
      ...row,
      cls: "",
      what: W.saidWord(x),
      when: W.dayWord(x.day, c.today),
    }));
  });
  const drawn = values.map((v) => v.opinions[0].view).filter((v): v is CameraView => !!v);
  // Their fields apart only when they are: a name or an owner moves none.
  const apart = drawn.length > 1 && drawn.some((v) => !alike(v.bands, drawn[0].bands));
  const view = drawn[0] ?? null;
  const days = Math.max(1, W.daysBetween(String(it.facts.first_day ?? it.day), it.day) + 1);
  const scene = view && {
    ...one(it.key, view, t("go.suivi.map.opinions", { name: view.name ?? "", n: values.length })),
    ...(apart
      ? {
          fields: values.map((v, i) => ({
            bands: v.opinions[0].view?.bands ?? null,
            look: ((i % 4) + 1) as Look,
            tag: String(i + 1),
          })),
        }
      : {}),
  };
  // Apart, each walled field is said by its number.
  const walls = apart
    ? values.flatMap((v, i) =>
        walled(v.opinions[0].view?.bands)
          ? [{ b: t("go.suivi.field"), text: t("go.suivi.field.wall_of", { n: i + 1 }) }]
          : [],
      )
    : [];
  const current = opinions.find((o) => o.current)?.view ?? view;
  return {
    ...base(it.key),
    title: t(`go.suivi.title.disagreement.${s.line}`),
    sub: W.dots(
      W.placeRich(it.label),
      t("go.suivi.changed_times", { n: Number(it.facts.changes ?? 0), days }),
    ),
    href: view ? cameraHref(view.camera, view.at) : "/",
    scene,
    votes,
    numbered: true,
    notes: walls.length ? walls : unseen(scene, current),
    acts: [
      ...values.map((v, i) => {
        const text = says(v.opinions[0]).text;
        // What OpenStreetMap says is nobody's change: kept or not, it is never undone.
        const people = (x: (typeof values)[number]) =>
          x.opinions.some((o) => o.source === "people");
        const others = values.filter((x) => x !== v && people(x)).length;
        const osm = values.some((x) => x !== v && !people(x));
        return {
          id: `settle-${i + 1}`,
          word: t("go.suivi.act.settle", { n: i + 1, value: text }),
          ask: [
            t("go.suivi.confirm.settle", { value: v.text, n: others }),
            osm ? t("go.suivi.confirm.settle_osm") : "",
            t("go.suivi.confirm.back"),
          ]
            .filter(Boolean)
            .join(" "),
          path: "suivi/settle",
          body: {
            camera: it.camera,
            line: s.line,
            keep: v.opinions[0].keep,
            seen: it.seen,
          },
          done: (r: W.Did) => since(t("go.suivi.done.settle", { value: v.text }), r),
        };
      }),
      ...dismiss(it, t("go.suivi.act.dismiss")),
      deletion([it.camera ?? ""]),
    ],
  };
}
/** What a gesture did, and what came since the question, which it left alone. */
export const since = (did: string, a: { arrived?: number }): string =>
  [did, W.arrivedWords(a.arrived)].filter(Boolean).join(" ; ");

function burst(it: OpenItem, s: BurstSheet, c: Context): Sheet {
  const who = W.whoWord(it.account);
  const n = Number(it.facts.changes ?? 0);
  const by = (it.detail?.by_what ?? {}) as Record<string, number>;
  const kinds = Object.keys(by).filter((k) => by[k] > 0);
  const what = t(`go.suivi.burst.${kinds.length === 1 ? kinds[0] : "changes"}`, { n });
  const place =
    s.communes.length === 1 && s.communes[0].commune
      ? W.atWord(W.communeWord(s.communes[0].commune) ?? "")
      : t("go.suivi.in_communes", { n: s.communes.length });
  const onSite = Number(it.facts.on_site ?? 0);
  const streets = [
    ...s.streets.first.map((x) => ({ name: x.street, n: x.n })),
    ...(s.streets.others ? [{ name: t("go.suivi.streets.others"), n: s.streets.others }] : []),
    ...(s.streets.none ? [{ name: t("go.suivi.streets.none"), n: s.streets.none }] : []),
  ];
  const most = Math.max(1, ...streets.map((x) => x.n));
  const created = it.account?.created_on;
  const back = t("go.suivi.confirm.back");
  const left = n - s.confirmed;
  const asks = Number(it.detail?.asked ?? 0);
  const takes = [
    left > asks ? t("go.suivi.confirm.sweep", { n: left - asks, of: W.ofWord(who) }) : "",
    asks ? t("go.suivi.confirm.sweep_asks", { n: asks, of: W.ofWord(who) }) : "",
    back,
  ];
  return {
    ...base(it.key),
    title: t("go.suivi.title.burst", { of: W.ofWord(who) }),
    sub: W.dots(
      `${what} ${W.dayWord(it.day, c.today)}, ${place}`,
      created && t("go.suivi.created", { day: W.dayWord(created, c.today) }),
    ),
    href: pointsHref(s.points),
    scene: {
      key: it.key,
      say: t("go.suivi.map.points", { n: s.points.length, confirmed: s.confirmed }),
      fields: [],
      pins: [],
      dots: s.points.map((p) => ({
        at: p.at,
        state: p.undone ? "off" : p.confirmed ? "ok" : "on",
      })),
    },
    facts: [
      ...(it.only && !onSite
        ? []
        : [{ dt: t("go.suivi.fact.on_site"), dd: onSite ? int(onSite) : t("go.suivi.fact.none") }]),
      { dt: t("go.suivi.fact.confirmed", { n: s.confirmed }), dd: int(s.confirmed) },
      { dt: t("go.suivi.fact.already_undone", { n: s.undone }), dd: int(s.undone) },
    ],
    bars: streets.map((x) => ({
      name: x.name,
      n: int(x.n),
      pct: `${Math.max(1, Math.round((100 * x.n) / most))}%`,
    })),
    notes: s.left
      ? [{ b: t("go.suivi.map.word"), text: t("go.suivi.map.left", { n: s.left }) }]
      : [],
    acts: [
      {
        id: "sweep",
        word: s.confirmed
          ? t("go.suivi.act.sweep_but", { n: s.confirmed })
          : t("go.suivi.act.sweep"),
        cls: "pri",
        ...sweeping(
          left,
          s.confirmed ? t("go.suivi.act.sweep_but", { n: s.confirmed }) : t("go.suivi.act.sweep"),
          takes.filter(Boolean).join(" "),
        ),
        path: "suivi/sweep",
        body: {
          account: it.account?.id,
          day: it.day,
          keep_confirmed: true,
          ...(it.only ? { only: it.only } : {}),
          seen: it.seen,
        },
        done: (r: W.Did) => W.doneWords(r),
      },
      ...(s.daily_limit == null && it.account
        ? [
            {
              id: "limit",
              word: t("go.suivi.act.limit_to", { who, n: 10 }),
              ask: t("go.suivi.confirm.limit", { who, n: 10 }),
              path: "suivi/limit",
              body: { account: it.account.id, per_day: 10 },
              done: t("go.suivi.done.limit", { who, n: 10 }),
            },
          ]
        : []),
      ...dismiss(it, t("go.suivi.act.dismiss")),
    ],
  };
}

function held(it: OpenItem, s: NameSheet, c: Context): Sheet {
  const v = s.view;
  const by = s.proposed.said;
  const why = s.why.map((w) => t(`go.suivi.why.${w}`)).join(", ");
  const scene = v && one(it.key, v, t("go.suivi.map.one", { name: s.today.name ?? "" }));
  return {
    ...base(it.key),
    title: t("go.suivi.type.name"),
    sub: W.dots(
      W.placeRich(it.label),
      by &&
        t("go.suivi.proposed_by", {
          who: W.whoWord(by.account),
          day: W.dayWord(by.day, c.today),
        }),
    ),
    href: v ? cameraHref(v.camera, v.at) : "/",
    scene,
    table: {
      cols: [first(), col(t("go.suivi.col.today")), col(t("go.suivi.col.proposed"))],
      rows: [
        {
          key: "name",
          cls: "chg",
          sign: SIGN_NE,
          signWord: t("go.suivi.sign.change"),
          icon: ICONS.name,
          name: W.lineWord("name"),
          note: "",
          cells: [
            words(
              s.today.name ?? t("go.suivi.none.m"),
              s.today.drawn
                ? t("go.suivi.drawn")
                : s.today.said
                  ? t("go.suivi.named_by", { who: W.whoWord(s.today.said.account) })
                  : "",
            ),
            words(s.proposed.name, why),
          ],
          act: null,
        },
      ],
    },
    notes: unseen(scene, v),
    acts: [
      {
        id: "refuse",
        word: t("go.suivi.act.refuse"),
        cls: "pri",
        ask: `${t(`go.suivi.confirm.refuse${s.why.includes("in_force") ? "_shown" : ""}`, {
          name: s.proposed.name,
        })} ${t("go.suivi.confirm.back")}`,
        path: "suivi/name",
        body: { uuid: it.uuid, decision: "refuse" },
        done: t("go.suivi.done.refuse"),
      },
      {
        id: "publish",
        word: t("go.suivi.act.publish"),
        path: "suivi/name",
        body: { uuid: it.uuid, decision: "keep" },
        done: t("go.suivi.done.publish"),
      },
      deletion([it.camera ?? ""]),
    ],
  };
}

// --- « changements » -----------------------------------------------------------------------------

const undoOne = (i: Info): string => {
  const key = i.line === "name" ? "name" : i.what === "seen" ? "seen" : "change";
  return `${W.effectWords({ off: { [key]: 1 }, on: {}, wait: {}, lost: {}, n: 1 })} ${t("go.suivi.confirm.here")}`;
};

/** Every information of the line undone: said once, at the head of the sheet. */
const allOff = (s: ChangeSheet): boolean =>
  s.infos.length > 0 && s.infos.every((i) => i.status === "undone");

function infoRow(i: Info, s: ChangeSheet, alone: boolean): Row {
  const sign = W.signOf(i.what);
  const off = i.status === "undone";
  let [before, after]: [Cell, Cell] = [words(""), words("")];
  if (i.line === "position" && i.what === "confirm") {
    before = words(t("go.suivi.place.now"));
    after = words(t("go.suivi.place.same"));
  } else if (i.line === "position") {
    before = words(t("go.suivi.place.before"), "", off ? "" : "old");
    after = words(
      i.m == null ? t("go.suivi.place.after") : t("go.suivi.place.moved", { m: W.metres(i.m) }),
    );
  } else if (i.line) {
    const was = W.sayValue(i.line, i.before, i.before_status);
    before =
      i.what === null
        ? words(t("go.suivi.unknown"), "", "no")
        : // (a value confirmed as it stood is not a value replaced)
          // (nor is one whose replacement was undone)
          cell(was, !off && (i.what !== "confirm" || i.before_status === "assumed"));
    after = cell(W.sayValue(i.line, i.value));
  } else {
    before = words(t("go.suivi.was_there"));
    after = words(infoAfter(i), W.siteWord(i.on_site));
  }
  if (off) after = { ...after, cls: "old", small: allOff(s) ? "" : W.undoneWord(i) };
  else if (i.from) after = { ...after, small: t("go.suivi.taken") };
  const again = off && s.restore.uuids.includes(i.uuid);
  const act: Act | null =
    i.status === "published" && !alone
      ? {
          id: `undo-${i.uuid}`,
          word: t("go.suivi.act.undo"),
          ask: undoOne(i),
          path: "suivi/undo",
          body: { uuids: [i.uuid] },
          done: (r: W.Did) => W.doneWords(r),
        }
      : again && !alone
        ? {
            id: `restore-${i.uuid}`,
            word: t("go.suivi.act.restore"),
            path: "suivi/restore",
            body: { uuids: [i.uuid] },
            done: (r: W.Did) => W.doneWords(r),
          }
        : null;
  return {
    key: i.uuid,
    cls: `${sign.cls}${off ? " off" : ""}`,
    sign: sign.sign,
    signWord: "",
    icon: ICONS[i.line ?? "camera"] ?? [],
    name: i.line ? W.lineWord(i.line) : t("go.suivi.line.presence"),
    note: sign.word,
    cells: [before, after],
    act,
  };
}
const infoAfter = (i: Info): string =>
  i.what === "removed" ? W.infoWord(i) : t("go.suivi.info.seen");

/** An add's lines: what was surveyed, and « toutes » for a camera that looks all round. */
function addRows(s: ChangeSheet): Row[] {
  const v = s.after;
  if (!v) return [];
  const sign = W.signOf("add");
  return (["shape", "owner", "height", "direction", "tilt"] as Line[])
    .map((k) => ({ k, value: W.viewValue(k, v.lines[k]) }))
    .filter(
      ({ k, value }) => !value.none && (v.lines[k].status === "surveyed" || value.rose === "all"),
    )
    .map(({ k, value }) => ({
      key: k,
      cls: "add",
      sign: sign.sign,
      signWord: sign.word,
      icon: ICONS[k],
      name: W.lineWord(k),
      note: "",
      cells: [cell(value)],
      act: null,
    }));
}

export function changeSheet(s: ChangeSheet, c: Context): Sheet {
  const view = s.after ?? s.before;
  const add = s.what === "add";
  const on = s.infos.filter((i) => i.status === "published").length;
  const lines = s.infos.filter((i) => i.what !== "added");
  const alone = add || s.infos.length === 1;
  const acts: Act[] = [];
  const there = !s.gone && !s.deleted && onMap(s.now ?? s.after);
  // Off the map by the team's « supprimer »: nothing else is offered before it is back.
  // (an administrator's older way is hers to undo)
  if (s.deleted && (c.admin || !s.deleted.admin))
    acts.push(putBack([s.deleted.seq], s.deleted.why));
  // An add's own gesture is « supprimer la caméra », first of all.
  if (add && there) acts.push(deletion([s.camera], ""));
  const n = s.deleted || (add && there) ? 0 : s.undo.uuids.length;
  if (n && (alone || n > 1))
    acts.push({
      id: "undo",
      word: add
        ? t("go.suivi.act.undo_add")
        : s.infos.length === 1
          ? t("go.suivi.act.undo_one")
          : t("go.suivi.act.undo_all", { n }),
      ...sweeping(
        n,
        t("go.suivi.act.undo_all", { n: int(n) }),
        `${W.effectWords(s.undo.effect)} ${t("go.suivi.confirm.here")}`,
      ),
      path: "suivi/undo",
      body: { uuids: s.undo.uuids },
      done: (r: W.Did) => W.doneWords(r, s.undo.effect),
    });
  const m = s.deleted ? 0 : s.restore.uuids.length;
  if (m && (alone || m > 1) && !s.restore.locked) {
    const takes = Object.keys(s.restore.effect.on).includes("removal");
    acts.push({
      id: "restore",
      word: add ? t("go.suivi.act.restore_add") : t("go.suivi.act.restore_all", { n: m }),
      ...(takes || s.restore.effect.n > 1
        ? { ask: `${W.effectWords(s.restore.effect)} ${t("go.suivi.confirm.here")}` }
        : {}),
      path: "suivi/restore",
      body: { uuids: s.restore.uuids },
      done: (r: W.Did) => W.doneWords(r, s.restore.effect),
    });
  }
  const named = s.infos.find((i) => i.what === "added" && i.erasable);
  if (named && !s.deleted)
    acts.push({
      id: "refuse-name",
      word: t("go.suivi.act.refuse_name"),
      ask: `${t("go.suivi.confirm.refuse_shown", { name: named.name ?? "" })} ${t("go.suivi.confirm.back")}`,
      path: "suivi/name",
      body: { uuid: named.uuid, decision: "refuse" },
      done: t("go.suivi.done.refuse"),
    });
  if (s.account && c.admin)
    acts.push({
      id: "account",
      word: t("go.suivi.act.account", { of: W.ofWord(s.account.pseudonym) }),
      cls: "q",
      href: accountHref(s.account.id),
    });
  if (!add && there) acts.push(deletion([s.camera]));
  const notes: Sheet["notes"] = [];
  const rows = add ? addRows(s) : lines.map((i) => infoRow(i, s, alone || !!s.deleted));
  if (add) {
    if (!rows.length) notes.push({ b: t("go.suivi.col.at_add"), text: t("go.suivi.nothing") });
    if (s.nearest)
      notes.push({
        b: t("go.suivi.nearest"),
        text: W.dots(
          [
            {
              a: {
                href: cameraHref(s.nearest.camera, s.nearest.at),
                text: s.nearest.name ?? t("go.suivi.camera"),
              },
            },
            `, ${t("go.suivi.at_metres", { m: W.metres(s.nearest.m) })}`,
          ],
          W.viewValue("shape", s.nearest.lines.shape).none
            ? null
            : W.viewValue("shape", s.nearest.lines.shape).text,
          s.said_distinct?.length ? t("go.suivi.said_distinct") : null,
        ),
      });
    else if (s.nearest === null)
      notes.push({ b: t("go.suivi.nearest"), text: t("go.suivi.nearest.none") });
  } else if (s.unchanged.length && view)
    notes.push({
      b: t("go.suivi.unchanged"),
      text: W.dots(...s.unchanged.map((k) => W.lineSays(k, view.lines[k]))),
    });
  const state = [
    s.deleted ? t("go.suivi.state.deleted") : "",
    s.deleted?.why ? W.whyWord(s.deleted.why) : "",
    s.gone && !(add && allOff(s)) ? t("go.suivi.state.gone") : "",
    s.since && !s.gone ? t("go.suivi.state.changed_since") : "",
    s.restore.own ? t("go.suivi.state.own", { n: s.restore.own }) : "",
    s.restore.merged ? t("go.suivi.state.merged") : "",
    s.restore.locked ? t("go.suivi.state.locked") : "",
  ].filter(Boolean);
  if (state.length) notes.push({ b: t("go.suivi.since"), text: W.dots(...state) });
  const scene = view && changeScene(s, view);
  // Gone, the map shows what it was; else the camera as it is today.
  notes.push(...unseen(scene, s.gone ? view : (s.now ?? view)));
  const asked = s.what === "removal" && s.infos.every((i) => i.request);
  return {
    ...base(s.key),
    title: s.name ?? t("go.suivi.camera"),
    sub: W.dots(
      allOff(s) && offWord(s.infos),
      [
        `${t(`go.suivi.by.${asked ? "asked" : s.what}`)} `,
        personRich(s.account),
        // Where one stands is not asked for a camera said wrong.
        `, ${[W.dayWord(s.day, c.today), !asked && W.siteWord(s.on_site)].filter(Boolean).join(", ")}`,
      ],
      W.placeRich(s.label),
    ),
    // A camera gone since has no sheet on the map: its place.
    href:
      s.gone || s.deleted
        ? pointsHref(view ? [view] : [])
        : view
          ? cameraHref(view.camera, view.at)
          : "/",
    scene,
    table: rows.length
      ? {
          cols: add
            ? [first(), col(t("go.suivi.col.at_add"))]
            : [
                first(),
                col(t("go.suivi.col.before")),
                col(t("go.suivi.col.after")),
                col(t("go.suivi.col.act"), "", true),
              ],
          rows,
        }
      : null,
    notes,
    acts: on || acts.length ? acts : [],
  };
}

/** « annulé par l’équipe », of a line undone whole; « annulé » when several did. */
function offWord(infos: Info[]): string {
  const said = new Set(infos.map(W.undoneWord));
  return said.size === 1 ? [...said][0] : t("go.suivi.undone.head");
}

/** A line undone, whole or in part: the camera as it is today, and what was undone as a grey
 * outline beside it — alone when the camera left the map with it. */
function undoneScene(s: ChangeSheet, view: CameraView, name: string): Scene {
  const now = s.gone ? null : (s.now ?? view);
  const there = now && !now.removed ? now : null;
  const moved = s.infos.find((i) => i.line === "position" && i.m && i.status === "undone");
  return {
    key: s.key,
    say: t(`go.suivi.map.${there ? "not_in_force" : "gone"}`, { name }),
    fields: [
      ...(view.removed || (there && alike(there.bands, view.bands))
        ? []
        : [{ bands: view.bands ?? null, look: 0 as const, tag: t("go.suivi.map.undone") }]),
      ...(there ? [{ bands: there.bands ?? null, look: 1 as const }] : []),
    ],
    pins: [
      ...(there ? [pin(there, { look: "sel" })] : []),
      ...(!there || moved
        ? [pin(view, { look: "far", label: t("go.suivi.map.undone_at", { name }) })]
        : []),
    ],
    ...(moved?.m && there ? { gap: { from: there.at, to: view.at, text: W.metres(moved.m) } } : {}),
  };
}

function changeScene(s: ChangeSheet, view: CameraView): Scene {
  const { before, after } = s;
  const name = s.name ?? view.name ?? "";
  const near = s.what === "add" ? (s.nearest ?? null) : null;
  const beside = near
    ? [pin(near, { look: "far", label: t("go.suivi.map.near", { name: near.name ?? "" }) })]
    : [];
  const apart = near ? { gap: { from: view.at, to: near.at, text: W.metres(near.m) } } : {};
  if (s.infos.some((i) => i.status === "undone")) {
    const scene = undoneScene(s, view, name);
    return { ...apart, ...scene, pins: [...scene.pins, ...beside] };
  }
  if (s.what === "add")
    return {
      ...one(s.key, view, t("go.suivi.map.add", { name })),
      pins: [pin(view, { look: "sel" }), ...beside],
      ...apart,
    };
  const gone = !after || after.removed;
  const was = before ?? view;
  const moved = s.infos.find((i) => i.line === "position" && i.m);
  const same = !gone && !!before && alike(before.bands, after.bands);
  const now = after ?? view;
  return {
    key: s.key,
    say: t(gone ? "go.suivi.map.gone" : same ? "go.suivi.map.one" : "go.suivi.map.change", {
      name,
    }),
    fields: gone
      ? [{ bands: was.bands ?? null, look: 0, tag: t("go.suivi.map.before") }]
      : same || !before
        ? [{ bands: now.bands ?? null, look: 1 }]
        : [
            { bands: before.bands ?? null, look: 0, tag: t("go.suivi.map.before") },
            { bands: now.bands ?? null, look: 1, tag: t("go.suivi.map.after") },
          ],
    pins: [
      pin(gone ? was : now, { look: gone ? "far" : "sel" }),
      ...(moved && before && !gone
        ? [pin(before, { look: "far", label: t("go.suivi.map.stood", { name }) })]
        : []),
    ],
    ...(moved?.m && before && !gone
      ? { gap: { from: before.at, to: now.at, text: W.metres(moved.m) } }
      : {}),
  };
}

/** « caméra supprimée », standing: what it bore and where it came from, and « remettre ». A
 * camera out of the data since (`bore`) has no map any more: what its line kept. */
function deletedSheet(s: GestureSheet, v: CameraView | null, c: Context): Sheet {
  const name = (v ?? s.bore)?.name ?? t("go.suivi.camera");
  const by = s.arrived?.by;
  // (of a camera out of the data, maybe nothing was known)
  const bore = v ? W.bears(v) : s.bore ? W.bore(s.bore) : [];
  return {
    ...base(s.key),
    title: name,
    sub: W.dots(
      t("go.suivi.deleted_by", { who: W.actorWord(s), day: W.dayWord(s.day, c.today) }),
      s.label && W.placeRich(s.label),
    ),
    href: pointsHref(v ? [v] : []),
    scene: v && {
      key: s.key,
      say: t("go.suivi.map.gone", { name }),
      fields: [{ bands: v.bands ?? null, look: 0 }],
      pins: [pin(v, { look: "gone", label: t("go.suivi.map.dropped", { name }) })],
    },
    notes: [
      ...(s.why ? [{ b: t("go.suivi.why"), text: W.whyWord(s.why) }] : []),
      ...(bore.length
        ? [
            {
              b: t("go.suivi.bore"),
              text: W.dots(
                ...bore,
                s.named_by && t("go.suivi.named_by", { who: W.whoWord(s.named_by.account) }),
              ),
            },
          ]
        : []),
      ...(s.arrived
        ? [
            {
              b: t("go.suivi.arrived"),
              text: s.arrived.osm
                ? t("go.suivi.arrived.osm")
                : by
                  ? W.dots(W.saidWord(by), W.dayWord(by.day, c.today))
                  : t("go.suivi.anonymous"),
            },
          ]
        : []),
      ...(s.undoable
        ? s.next_data
          ? [nextData(t("go.suivi.act.put_back"))]
          : []
        : [{ b: t("go.suivi.act.reverse"), text: t("go.suivi.state.not_undoable") }]),
    ],
    acts: [
      ...(s.undoable ? [putBack(s.seqs, s.why, s.effect)] : []),
      // Whichever way it left the map, and whoever may put it back.
      ...(s.may_say && s.camera
        ? [
            {
              ...reason([s.camera], other(s.why ?? "wrong")),
              word: t(`go.suivi.act.why.${other(s.why ?? "wrong")}`),
              cls: "q end" as const,
            },
          ]
        : []),
    ],
  };
}

export function gestureSheet(s: GestureSheet, c: Context): Sheet {
  const v = s.view;
  if ((v || s.bore) && W.deletes(s) && !s.reversed) return deletedSheet(s, v, c);
  const kept = v?.name ?? t("go.suivi.camera");
  // A merge undone would show again a camera someone asked to take off: read first, and said in
  // the place of « une caméra ajoutée reviendra ».
  const asked = s.why === "asked";
  const { effect } = s;
  const others =
    asked && effect?.on.add ? { ...effect, on: { ...effect.on, add: effect.on.add - 1 } } : effect;
  const undo = [
    asked ? t("go.suivi.confirm.merge_asked") : "",
    others?.n
      ? W.effectWords(others)
      : t(`go.suivi.confirm.reverse.${s.action === "limit" ? "limit" : "alert"}`),
    s.leaves?.lines.length
      ? t("go.suivi.confirm.gives_back", {
          name: kept,
          lines: listed(s.leaves.lines.map(W.lineWord)),
        })
      : "",
    s.leaves?.renamed ? t("go.suivi.confirm.named_again", { name: s.leaves.renamed }) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const scene: Scene | null = v
    ? one(s.key, v, t("go.suivi.map.one", { name: v.name ?? "" }), {
        pins: [
          pin(v, { look: "sel" }),
          ...(s.dropped
            ? [
                pin(s.dropped, {
                  look: "far",
                  label: t("go.suivi.map.dropped", { name: s.dropped.name ?? "" }),
                }),
              ]
            : []),
        ],
      })
    : s.points.length
      ? {
          key: s.key,
          say: t("go.suivi.map.points", { n: s.points.length, confirmed: 0 }),
          fields: [],
          pins: [],
          dots: s.points.map((p) => ({ at: p.at, state: p.undone ? "off" : "on" })),
        }
      : null;
  return {
    ...base(s.key),
    title: W.teamTitle(s),
    sub: W.dots(W.dayWord(s.day, c.today), s.label && W.placeRich(s.label)),
    href: v ? cameraHref(v.camera, v.at) : pointsHref(s.points),
    scene,
    notes: [
      { b: t("go.suivi.team.word"), text: W.teamWords(s) },
      ...(v ? [{ b: t("go.suivi.camera"), text: W.dots(v.name, ...W.bears(v)) }] : []),
      ...(s.dropped
        ? [{ b: t("go.suivi.dropped"), text: W.dots(s.dropped.name, ...W.bears(s.dropped)) }]
        : []),
      ...(s.reversed ? [{ b: t("go.suivi.since"), text: t("go.suivi.state.reversed") }] : []),
      ...(s.reversed && s.next_data ? [nextData(t("go.suivi.since"))] : []),
      ...(!s.undoable && !s.reversed
        ? [{ b: t("go.suivi.act.reverse"), text: t("go.suivi.state.not_undoable") }]
        : []),
      ...unseen(scene, v),
    ],
    acts: s.undoable
      ? [
          {
            id: "reverse",
            word: t("go.suivi.act.reverse_this"),
            ask: undo,
            path: "suivi/reverse",
            body: asked ? { seqs: s.seqs, asked } : { seqs: s.seqs },
            done: (r: W.Did) => W.doneWords(r, s.effect),
          },
          ...(s.camera && onMap(v) ? [deletion([s.camera])] : []),
        ]
      : s.camera && onMap(v)
        ? [deletion([s.camera])]
        : [],
  };
}

// --- « comptes » ---------------------------------------------------------------------------------

/** What limiting an account to `n` a day (null: no limit) asks first. To 0 it blocks it, from 0
 * it opens it again: the password, as for « bloquer » and « débloquer ». */
export function limitAsks(a: Account, n: number | null): Pick<Act, "ask" | "grave"> {
  const who = a.pseudonym;
  const zero = n === 0 || a.daily_limit === 0;
  if (n === null && !zero) return {};
  const open = t("go.suivi.act.unblock");
  if (n === null)
    return {
      grave: { title: `${open} ${who}`, what: t("go.suivi.confirm.reopen", { who }), verb: open },
    };
  const what = t("go.suivi.confirm.limit", { who, n });
  if (!zero) return { ask: what };
  return {
    grave: {
      title: t("go.suivi.act.limit_to", { who, n }),
      what,
      verb: t("go.suivi.act.limit_save"),
    },
  };
}

/** An account's sheet: at once from its row, its points once they came. `mine`: her own. */
export function accountSheet(a: Account, points: Scene["dots"] | null, mine: boolean): Sheet {
  const key = `account:${a.id}`;
  const did = (["adds", "modifications", "verifications", "removals"] as const)
    .filter((k) => a[k] > 0)
    .map((k) => t(`go.suivi.did.${k}`, { n: a[k] }));
  const own: Act[] = mine
    ? []
    : [
        { id: "access", word: t("go.suivi.act.limit_or_block"), panel: "limit" },
        { id: "role", word: t("go.suivi.act.role"), panel: "role" },
      ];
  return {
    ...base(key),
    title: a.pseudonym,
    sub: W.dots(
      t("go.suivi.since_month", { role: W.roleWord(a.role), month: W.monthWord(a.since) }),
      a.points == null ? null : t("go.suivi.points", { n: a.points }),
      W.accessWords(a),
      a.public && [
        {
          a: {
            href: `/?profil=${encodeURIComponent(a.pseudonym)}`,
            text: t("go.suivi.profile"),
          },
        },
      ],
    ),
    href: pointsHref(points ?? []),
    scene: points?.length
      ? {
          key,
          say: t("go.suivi.map.account", { n: points.length, of: W.ofWord(a.pseudonym) }),
          fields: [],
          pins: [],
          dots: points,
        }
      : null,
    facts: [
      { dt: t("go.suivi.fact.changes", { n: a.changes }), dd: int(a.changes) },
      {
        dt: t("go.suivi.fact.on_site"),
        dd: a.changes ? t("go.suivi.pct", { pct: a.on_site_pct }) : t("go.suivi.fact.none"),
      },
      { dt: t("go.suivi.fact.undone", { n: a.undone }), dd: int(a.undone) },
    ],
    notes: did.length
      ? [
          {
            b: t("go.suivi.did"),
            text: W.dots(...did, [
              {
                a: {
                  href: `/revue?vue=changements&qui=${encodeURIComponent(a.id)}`,
                  text: t("go.suivi.did.see"),
                },
              },
            ]),
          },
        ]
      : [],
    acts: [
      ...own,
      ...(a.published || a.asked
        ? [
            {
              id: "sweep_all",
              word: t("go.suivi.act.sweep_all"),
              grave: {
                title: t("go.suivi.act.sweep_all"),
                what: [
                  a.published
                    ? t("go.suivi.confirm.sweep_all", {
                        n: a.published,
                        of: W.ofWord(a.pseudonym),
                      })
                    : "",
                  a.asked
                    ? t("go.suivi.confirm.sweep_asks", { n: a.asked, of: W.ofWord(a.pseudonym) })
                    : "",
                  t("go.suivi.confirm.back"),
                ]
                  .filter(Boolean)
                  .join(" "),
                verb: a.asked
                  ? t("go.suivi.act.sweep")
                  : t("go.suivi.act.undo_all", { n: int(a.published) }),
              },
              path: "suivi/sweep",
              body: { account: a.id, keep_confirmed: false, seen: a.seen },
              done: (r: W.Did) => W.doneWords(r),
            },
          ]
        : []),
      ...(mine
        ? []
        : [
            {
              id: "delete",
              word: t("go.suivi.act.delete"),
              cls: "q end" as const,
              grave: {
                title: t("go.suivi.act.delete_of", { of: W.ofWord(a.pseudonym) }),
                what: t("go.suivi.confirm.delete", { n: a.changes }),
                verb: t("go.suivi.act.delete_it"),
              },
              path: "account/delete",
              body: { id: a.id, pseudonym: a.pseudonym },
              done: t("go.suivi.done.delete", { who: a.pseudonym }),
              leaves: true,
            },
          ]),
    ],
  };
}
