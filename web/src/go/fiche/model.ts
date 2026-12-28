// The camera's sheet (G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee, G-Noms c): what it reads
// of the data, pure (tests/go-fiche.test.ts). Two sources, the second winning:
// - the tiles' feature (or the living layer's, in the tiles' names: go/livelayers.ts), at once;
// - GET /api/camera?camera= (the effective state: the six lines, the name, the rarity, the
//   commune, the points each line is worth to the reader, her rights, her pending points, the
//   history and its participants: docs/interface/participation.md).
// The street (the position's value) is the caller's: the nearest named road in the basemap.

import type { Contribution } from "../../participate/queue.ts";
import { knownFromTile, lineStates, sheetPoints } from "../game/points.ts";
import { multiplierPct } from "../game/rarity.ts";
import { type Info, RULES, type Step } from "../game/rules.ts";

export { ARC6, ARC6_SMALL } from "../gauge.ts";

/** The catalogue (i18n.ts t), given by the caller: this module reads no file (node's tests). */
export type T = (key: string, params?: Record<string, string | number>) => string;

/** The six lines, in the board's order (rules/game.yaml `infos`). */
export const INFOS = RULES.infos as readonly Info[];

/** A name's words as its lines may part them: a line may end at a hyphen. */
const wordsOf = (name: string): string[] => name.match(/[^ -]*-|[^ -]+/g) ?? [name];

/** The letters of a name's longest word. */
export const longestWord = (name: string): number =>
  Math.max(...wordsOf(name).map((w) => [...w].length));

/** A name as the sheet's head writes it: its last word holds its pencil (never alone on a line),
 * and its longest word (24 letters at most, rules/names.yaml), which no line cuts, gives its size
 * (`long`, its letters: fiche.css .gname). */
export function nameParts(name: string): {
  name: string;
  first: string;
  last: string;
  nameStyle: string;
} {
  const cut = name.length - (wordsOf(name).at(-1)?.length ?? 0);
  const nameStyle = `--long:${longestWord(name)}`;
  return { name, first: name.slice(0, cut), last: name.slice(cut), nameStyle };
}

export type LineStatus = "surveyed" | "assumed" | "empty" | "offered";
export type ApiLine = {
  value: unknown;
  status: LineStatus;
  changed?: boolean;
  name?: string | null;
  /** An offered line: what it is without the shape that offers it. */
  under?: LineStatus;
};
export type HistoryEntry = {
  what: string;
  line?: string | null;
  prior?: unknown;
  /** What it replaced was surveyed, or only assumed. */
  prior_status?: LineStatus | null;
  value?: unknown;
  /** A written name undone: the API gives its entry, or what a later one replaced, without
   * its text. */
  withdrawn?: boolean;
  prior_withdrawn?: boolean;
  day?: string;
  month?: string | null;
  on_site?: boolean;
  by?: string | null;
  /** Her profile is public: her name is a link to it. Nothing said of a private one. */
  profile?: boolean;
  by_team?: boolean;
  /** Of a removal: « fausse ou en double » was asked of the team, the camera not said gone. */
  request?: boolean;
  of?: string;
  status?: string;
  /** « osm »: the month is a later edit's, not the addition's (the API knows no other). */
  edited?: boolean;
};
export type Participants = {
  signed: string[];
  /** Those of `signed` whose profile is public. */
  profiles?: string[];
  anonymous: number;
  osm: boolean;
};
export type Rarity = { step: Step; multiplier_pct: number };
export type PendingBox = {
  points: number;
  counts_on: string | null;
  waits: string[];
  /** The lines they answer (none: a « toujours là ? » alone). */
  lines?: Info[];
  uuids: string[];
  undo: boolean;
};
/** What the reader asked of the team on this camera and that it has not decided yet: that the
 * camera be taken off (« toujours là ? », non), a name held before it shows. Said to her alone. */
export type Asked = {
  what: "removal" | "name";
  uuid: string;
  day: string;
  name?: string;
  /** Of a removal: « demander la suppression », fausse ou en double (else « toujours là ? », non).
   * Absent from an older API. */
  request?: boolean;
};
/** GET /api/camera?camera= (pipeline/lacarte/api/state.py camera_answer, game.py extras). */
export type CameraAnswer = {
  camera: string;
  kind: string;
  name: string | null;
  lines: Record<Info, ApiLine>;
  surveyed: { n: number; of: number };
  added: boolean;
  /** « toujours là ? » (`still`), « vous la voyez aussi ? » (`also`), or not asked. */
  still?: "still" | "also" | null;
  moved: boolean;
  reshaped: boolean;
  removed: boolean;
  osm: boolean;
  rarity: Rarity | null;
  commune: { code: string; name: string | null; town: string; town_name: string | null } | null;
  points: Record<string, number> | null;
  /** The lines the reader was already paid for here (their points are 0). */
  paid?: Info[];
  rights: Record<string, { allowed: boolean; missing: number }> | null;
  pending_points: PendingBox | null;
  /** Absent from an older API. */
  asked?: Asked[];
  history?: HistoryEntry[];
  participants?: Participants;
};

/** Her requests of one kind that wait for the team, the newest first. */
export const askedOf = (a: Pick<CameraAnswer, "asked"> | null, what: Asked["what"]): Asked[] =>
  (a?.asked ?? []).filter((r) => r.what === what);
/** Her removals of one sort that wait: « fausse ou en double » (`request`), or said gone. */
export const removalsOf = (a: Pick<CameraAnswer, "asked"> | null, request: boolean): Asked[] =>
  askedOf(a, "removal").filter((r) => (r.request ?? false) === request);

/** « elle me concerne »: a message to the site's contact address (`to`), its subject and the
 * camera's link already there. Written on the reader's own device: the site keeps nothing. */
export const deletionMail = (to: string, link: string, t: T): string =>
  `mailto:${to}?subject=${encodeURIComponent(t("go.fiche.delete.subject"))}` +
  `&body=${encodeURIComponent(t("go.fiche.delete.body", { link }).replaceAll("\n", "\r\n"))}`;

/** Whether its reader has added this camera, still unconfirmed, or answered one of its lines `today`
 * (« YYYY-MM-DD »): the points of her last answer count so many days after it. */
export function justAnswered(a: CameraAnswer, today: string): boolean {
  const box = a.pending_points;
  if (!box?.lines?.length) return false;
  if (a.added && box.lines.includes("position")) return true;
  if (!box.counts_on) return true;
  const day = new Date(`${box.counts_on}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - RULES.pending.days);
  return day.toISOString().slice(0, 10) >= today;
}

/** Whether OpenStreetMap changed the camera of a tile (`ed`, « YYYY-MM-DD ») in the days during
 * which « toujours là ? » is put to nobody (rules/game.yaml asked_again). */
export function freshEdit(props: Record<string, unknown>, today: string): boolean {
  const since = new Date(`${today}T12:00:00Z`);
  since.setUTCDate(since.getUTCDate() - RULES.asked_again.days);
  return String(props.ed ?? "") > since.toISOString().slice(0, 10);
}

/** A line as the sheet reads it: its state and its value in the API's terms. */
export type Fact = { status: LineStatus; value: unknown };
export type Facts = Record<Info, Fact>;

/** rules/questions.yaml tilt `bounds` (not in the build's meta): the class of a tilt in
 * degrees, as pipeline/lacarte/participation.tilt_class gives it. */
const TILT_BOUNDS = [17.5, 35] as const;
export const tiltClass = (deg: number): string =>
  deg < TILT_BOUNDS[0] ? "horizon" : deg < TILT_BOUNDS[1] ? "slight" : "steep";

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

/** The six lines from a tiles' feature's properties (`k`, `kc`, `o`, `h`, `hc`, `d`, `ds`,
 * `dc`, `t`): surveyed when certain, assumed when the build guessed (a default kind, height or
 * direction), empty when unknown, offered when the kind never asks it. A live camera's
 * properties are the tiles' (an added one has only `k`): what it lacks is empty. */
export function factsFromTile(p: Record<string, unknown>): Facts {
  const kind = String(p.k ?? "unknown");
  const known = knownFromTile(p);
  const offered = lineStates(kind, known);
  const o = String(p.o ?? "unk");
  const h = num(p.h);
  const dirs = String(p.ds ?? (num(p.d) !== null && Number(p.d) >= 0 ? p.d : ""))
    .split(";")
    .map(num)
    .filter((d): d is number => d !== null && d >= 0);
  const state = (info: Info, surveyed: boolean, assumed: boolean): LineStatus =>
    offered[info] === "offered" ? "offered" : surveyed ? "surveyed" : assumed ? "assumed" : "empty";
  return {
    position: { status: "surveyed", value: null },
    shape: { status: state("shape", known.shape, kind !== "unknown"), value: kind },
    owner: { status: state("owner", known.owner, false), value: ownerOfCode(o) },
    height: { status: state("height", known.height, h !== null), value: h },
    direction: { status: state("direction", known.direction, dirs.length > 0), value: dirs },
    tilt: {
      status: state("tilt", known.tilt, false),
      value: p.t ? { cls: String(p.t) } : null,
    },
  };
}

/** The owner class of a tiles' `o` code (rules/game.yaml rarity.tile_codes). */
export function ownerOfCode(code: string): string {
  const codes = RULES.rarity.tile_codes as Record<string, string>;
  return Object.keys(codes).find((c) => codes[c] === code) ?? "unknown";
}

/** The six lines from the API's answer; the owner with its operator's name; a height somebody
 * answered as the class they chose (`classes`: the metres each is stored as, rules/questions.yaml
 * height_m): « 6 m et + » said again as « 7 m » was a measure nobody took. */
export function factsFromApi(a: CameraAnswer, classes: Record<string, number> = {}): Facts {
  const out = {} as Facts;
  for (const info of INFOS) {
    const l = a.lines?.[info];
    out[info] = l
      ? {
          status: l.status,
          value: info === "owner" && l.name ? { class: l.value, name: l.name } : l.value,
        }
      : { status: "empty", value: null };
  }
  const h = a.lines?.height;
  const cls = Object.keys(classes).find((c) => c !== "pole" && classes[c] === num(h?.value));
  if (h?.changed && h.status === "surveyed" && cls) out.height.value = { cls };
  return out;
}

/** « n » of « n / 6 relevés »: surveyed and offered lines. */
export const surveyedOf = (facts: Facts): number =>
  INFOS.filter((i) => facts[i].status === "surveyed" || facts[i].status === "offered").length;

/** What each line, and « toujours là ? », is worth to anyone (the public amounts), before the
 * API says what they are worth to the reader. */
export function publicPoints(facts: Facts, step: Step): Record<string, number> {
  const states = {} as Record<Info, "empty" | "surveyed" | "offered">;
  for (const i of INFOS)
    states[i] =
      facts[i].status === "offered"
        ? "offered"
        : facts[i].status === "surveyed"
          ? "surveyed"
          : "empty";
  // An assumed line counts as empty (rules/game.yaml points: « une information supposée
  // compte comme vide »).
  return sheetPoints(states, step);
}

/** The rarity's look: five diamonds (lit up to the step), its word, its multiplier. */
export function rarityLook(
  step: Step,
  t: T,
): {
  diamonds: { cls: string }[];
  word: string;
  wordCls: string;
  mult: string;
  label: string;
} {
  const steps = RULES.rarity.steps.map((s) => s.step);
  const at = Math.max(0, steps.indexOf(step));
  const mult = multiplier(multiplierPct(step));
  const word = t(`go.fiche.rarity.${step}`);
  return {
    diamonds: steps.map((_, i) => ({ cls: i <= at ? "on" : "" })),
    word,
    wordCls: step === "common" ? "k0" : "",
    mult,
    label: t("go.fiche.rarity_label", { word, mult }),
  };
}

/** The rarity's line before it is known: no diamond lit, `word` in its place. */
export const unknownRarity = (word: string): ReturnType<typeof rarityLook> => ({
  diamonds: RULES.rarity.steps.map(() => ({ cls: "" })),
  word,
  wordCls: "k0",
  mult: "",
  label: word,
});

/** « ×1 », « ×1,75 »: the multiplier in hundredths, written the French way. */
export function multiplier(pct: number): string {
  const whole = Math.floor(pct / 100);
  const rest = pct % 100;
  if (!rest) return `×${whole}`;
  return `×${whole},${String(rest).padStart(2, "0").replace(/0$/, "")}`;
}

/** The lines whose French word is masculine: « nom annulé », « propriétaire non relevé ». */
const MASCULINE = ["name", "owner"];
/** What a line nobody read says, in its word's gender. */
export const unsurveyed = (line: string, t: T): string =>
  t(`go.fiche.not_surveyed${MASCULINE.includes(line) ? "_masculine" : ""}`);

/** A line's value as its row says it: the words, the small « supposée », dimmed when empty. */
export type LineText = { value: string; small: string; no: boolean };

/** `street`: the nearest named one; null: none near (the place is known all the same);
 * undefined: the basemap not read yet. */
export function lineText(info: Info, f: Fact, t: T, street: string | null | undefined): LineText {
  const unread = t("go.fiche.unread");
  if (f.status === "offered") return { value: t("go.fiche.offered"), small: "", no: false };
  if (info === "position")
    return street === undefined
      ? { value: t("go.fiche.reading"), small: "", no: true }
      : { value: street ?? t("go.fiche.no_street"), small: "", no: false };
  if (f.status === "empty") return { value: unsurveyed(info, t), small: "", no: true };
  const small = f.status === "assumed" ? t("go.fiche.assumed") : nameOf(info, f.value);
  return { value: wordOf(info, f.value, t) ?? unread, small, no: false };
}

/** The operator's name an owner's value holds (« publique », then « Ville de Lyon » small). */
const nameOf = (info: string, v: unknown): string =>
  info === "owner" && typeof v === "object" && v !== null
    ? String((v as { name?: string | null }).name ?? "")
    : "";

/** A line's value in words, whole (the history, the after-send): « publique · Ville de Lyon ». */
export function valueText(info: string, v: unknown, t: T): string | null {
  const word = wordOf(info, v, t);
  const name = nameOf(info, v);
  return word && name ? t("go.fiche.owner_named", { owner: word, name }) : word;
}

/** A line's value in words (null: none to say), an owner's name aside. */
function wordOf(info: string, v: unknown, t: T): string | null {
  if (v === null || v === undefined) return null;
  switch (info) {
    case "shape":
      return t(`go.fiche.kind.${String(v)}`);
    case "owner": {
      const cls = typeof v === "object" ? String((v as { class?: string }).class) : String(v);
      return t(`go.fiche.owner.${cls}`);
    }
    case "height": {
      if (typeof v === "object") return t(`go.modifier.height.${(v as { cls: string }).cls}`);
      const m = num(v);
      return m === null ? null : t("go.fiche.metres", { n: Math.round(m) });
    }
    case "direction": {
      const list = (Array.isArray(v) ? v : [v]).map(num).filter((d): d is number => d !== null);
      if (!list.length) return null;
      return list.map((d) => t(`go.fiche.compass.${Math.round(d / 45) % 8}`)).join(", ");
    }
    case "tilt": {
      const cls =
        typeof v === "object" && v && "cls" in v
          ? String((v as { cls: string }).cls)
          : num(v) === null
            ? null
            : tiltClass(Number(v));
      return cls ? t(`go.fiche.tilt.${cls}`) : null;
    }
    case "name":
      return String(v);
    default:
      return null;
  }
}

/** What a row's pencil does, for its label: move it, correct it, survey it. */
export const verbOf = (info: Info, f: Fact): string =>
  info === "position" ? "move" : f.status === "surveyed" ? "modify" : "survey";

/** « 3 nov. 2026 » of an ISO day; « mars 2022 » of a month. */
export function dayText(day: string, locale = "fr-FR"): string {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m) return day;
  const date = new Date(Date.UTC(y, m - 1, d || 1));
  return new Intl.DateTimeFormat(locale, {
    day: d ? "numeric" : undefined,
    month: d ? "short" : "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** The fixed row's « modifiée »: the newest change's day (an entry of the history that has
 * one), else the OSM edit's month; null when the history says nothing. */
export function modifiedOn(history: HistoryEntry[] | undefined): string | null {
  for (const e of history ?? []) {
    if (e.day && e.what !== "kept") return e.day;
    if (e.what === "osm" && e.month) return e.month;
  }
  return null;
}

/** The fixed row's « origine »: OSM, the adder's pseudonym when she signs, else null (the
 * site's word for anonymous). */
export function originOf(a: Pick<CameraAnswer, "osm" | "history">): {
  osm: boolean;
  by: string | null;
  profile: boolean;
} {
  if (a.osm) return { osm: true, by: null, profile: false };
  const add = (a.history ?? []).find((e) => e.what === "added");
  return { osm: false, by: add?.by ?? null, profile: add?.profile === true };
}

export type HistoryLine = {
  day: string;
  /** `profile`: signed by someone whose profile is public, a link to it. */
  who: { text: string; signed: boolean; profile: boolean; site: boolean };
  key: string;
  prior: string;
  value: string;
  plain: string;
  undone: boolean;
};

/** Undone or put back, these say what they were: they stand on no line of the sheet. */
const SAID_WHOLE = ["seen", "removed", "added"];

/** A history entry as the tab writes it (G-Fiche-histo): the day (a month for OSM), who
 * (the pseudonym when signed, « anonyme », « OpenStreetMap », the site for a drawn name, « l'équipe »
 * for an undo by the team), the line in capitals, `prior → value` (prior struck) or a plain
 * sentence. */
export function historyLine(e: HistoryEntry, t: T, origin: string | null): HistoryLine {
  const empty = { prior: "", value: "", plain: "", key: "" };
  const unsigned = (key: string) => ({
    text: t(`go.fiche.history.${key}`),
    signed: false,
    profile: false,
    site: false,
  });
  const who = (by: string | null | undefined) =>
    by
      ? { text: by, signed: true, profile: e.profile === true, site: false }
      : unsigned("anonymous");
  const undone = e.status === "undone";
  // « fausse ou en double », asked of the team: not a camera said gone.
  const asked = e.request ? "_asked" : "";
  if (e.what === "osm")
    return {
      day: e.month ? dayText(e.month) : t("go.fiche.unread"),
      who: unsigned("osm"),
      ...empty,
      plain: e.edited
        ? t("go.fiche.history.osm_edited")
        : origin
          ? t("go.fiche.history.osm_added_at", { street: origin })
          : t("go.fiche.history.osm_added"),
      undone: false,
    };
  const day = e.day ? dayText(e.day) : t("go.fiche.unread");
  const line = e.line ?? "";
  const label = line ? t(`go.fiche.line.${line === "name" ? "name" : line}`) : "";
  const text = (v: unknown) => valueText(line, v, t) ?? unsurveyed(line, t);
  switch (e.what) {
    case "seen":
      return {
        day,
        who: who(e.by),
        ...empty,
        plain: t(e.on_site ? "go.fiche.history.seen_on_site" : "go.fiche.history.seen"),
        undone,
      };
    case "removed":
      return {
        day,
        who: who(e.by),
        ...empty,
        plain: t(`go.fiche.history.removed${asked}`),
        undone,
      };
    case "kept":
      return {
        day,
        who: unsigned("team"),
        ...empty,
        plain: t(`go.fiche.history.kept${asked}`),
        undone: false,
      };
    case "added": {
      const v = (e.value ?? {}) as { name?: string };
      return {
        day,
        who: who(e.by),
        ...empty,
        plain: v.name
          ? t("go.fiche.history.added_named", { name: v.name })
          : t(e.withdrawn ? "go.fiche.history.added_withdrawn" : "go.fiche.history.added"),
        undone,
      };
    }
    case "moved":
      return {
        day,
        who: who(e.by),
        ...empty,
        key: label,
        plain: t("go.fiche.history.moved"),
        undone,
      };
    case "undone":
    case "restored": {
      // What it undoes: its line, or, of what is on none, the words themselves.
      const whole = SAID_WHOLE.includes(e.of ?? "");
      const of = whole ? `_${e.of}${asked}` : MASCULINE.includes(line) ? "_masculine" : "";
      const gone = e.what === "undone" && e.of === "named" && e.withdrawn;
      return {
        day,
        who: e.by_team ? unsigned("team") : who(e.by),
        ...empty,
        key: whole || gone ? "" : label,
        plain: t(gone ? "go.fiche.history.withdrawn" : `go.fiche.history.${e.what}${of}`),
        undone: false,
      };
    }
    default: {
      if (e.withdrawn)
        return { day, who: who(e.by), ...empty, plain: t("go.fiche.history.withdrawn"), undone };
      // named, shape, direction, operator, height, tilt: prior → value
      // « 4 m, supposée → 4 m »: what was only a guess has been surveyed.
      const was = e.prior_withdrawn
        ? t("go.fiche.history.withdrawn")
        : e.prior === null || e.prior === undefined
          ? ""
          : text(e.prior);
      const prior =
        was && e.prior_status === "assumed" ? t("go.fiche.history.assumed", { value: was }) : was;
      return {
        day,
        who: who(e.by),
        key: label,
        prior: prior || (line === "name" ? "" : unsurveyed(line, t)),
        value: text(e.value),
        plain: "",
        undone,
      };
    }
  }
}

/** The site writes the names in capitals: one written again in others reads the same. */
const sameName = (a: unknown, b: unknown): boolean =>
  String(a ?? "").toLocaleUpperCase("fr") === String(b ?? "").toLocaleUpperCase("fr");

/** G-Noms c: renamed by someone else — the latest name entry that holds (neither undone nor its
 * text refused by the team) and changed the name as it reads, when its author is not the reader
 * (null: never renamed, or by the reader, or unsigned with nothing to say). */
export function renamedBy(
  history: HistoryEntry[] | undefined,
  me: string | null,
): { prior: string; by: string | null; profile: boolean; onSite: boolean } | null {
  const e = (history ?? []).find(
    (x) =>
      x.what === "named" && x.status !== "undone" && !x.withdrawn && !sameName(x.prior, x.value),
  );
  if (!e || e.prior === null || e.prior === undefined) return null;
  if (me && e.by && e.by.toLowerCase() === me.toLowerCase()) return null;
  return {
    prior: String(e.prior),
    by: e.by ?? null,
    profile: e.profile === true,
    onSite: e.on_site === true,
  };
}

/** The legend's reaches, one per level (focus.ts cameraReaches): rounded up to the metre; no
 * field at a level the camera has none at (tilted so, it identifies nobody); null while the
 * whole field is still to load. */
export function reachTexts(reaches: readonly number[], t: T): string[] | null {
  if (!reaches.some(Number.isFinite)) return null;
  return reaches.map((m) =>
    Number.isFinite(m) ? t("go.fiche.metres", { n: metres(m) }) : t("go.fiche.legend.nobody"),
  );
}
/** A reach in whole metres, rounded up; none is 0. */
export const metres = (m: number | undefined): number =>
  m === undefined || !Number.isFinite(m) ? 0 : Math.ceil(m - 1e-9);

/** What an answer still on the device says of the sheet's lines: the line and its words, null
 * for one that is no line's (« toujours là ? », an opinion). `kinds`: the shapes' kinds
 * (rules/questions.yaml), `moved`: where a move takes it, in words. */
export function waitingLine(
  body: Contribution,
  t: T,
  kinds: Record<string, string>,
  moved: (at: [number, number]) => string,
): { info: Info; value: string; small: string } | null {
  const a = body.answer;
  const one = (info: Info, value: string, small = "") => ({ info, value, small });
  if (a === "unknown" || a === "not_visible") return null;
  switch (body.kind) {
    case "move":
    case "add":
      return body.lon === undefined || body.lat === undefined
        ? null
        : one("position", moved([body.lon, body.lat]));
    case "shape":
      return one("shape", t(`go.fiche.kind.${kinds[String(a)] ?? "unknown"}`));
    case "direction":
      return body.direction === undefined
        ? null
        : one("direction", t(`go.fiche.compass.${Math.round(body.direction / 45) % 8}`));
    case "height":
      // `pole`: the first interface's answer, « vers 4 m » (questions.yaml height.legacy).
      return one("height", t(`go.modifier.height.${a === "pole" ? "first" : a}`));
    case "tilt":
      return one("tilt", t(`go.fiche.tilt.${a}`));
    case "operator":
      return one(
        "owner",
        t(`go.modifier.owner.${a}`),
        body.operator_name ?? body.operator_proposed ?? "",
      );
    default:
      return null;
  }
}

/** An icon's piece (the boards' 40 × 40 line icons): a path, a circle or a « ? ». */
export type IconPart = {
  path?: string;
  cx?: number;
  cy?: number;
  r?: number;
  x?: number;
  y?: number;
  text?: string;
  cls?: string;
};

/** The six lines' icons (G-Fiche .gl2 .g7), and « toujours là ? »'s eye. */
export const ICONS: Record<Info | "still", IconPart[]> = {
  position: [
    {
      path: "M20 5c-6 0-10.5 4.4-10.5 10.2C9.5 22.5 20 31 20 31s10.5-8.5 10.5-15.8C30.5 9.4 26 5 20 5z",
    },
    { cx: 20, cy: 15.5, r: 3.8 },
    {
      path: "M11 32.5c-3 .7-5 1.7-5 2.9M29 32.5c3 .7 5 1.7 5 2.9M14 37.3c1.8.3 3.8.5 6 .5s4.2-.2 6-.5",
      cls: "th",
    },
  ],
  shape: [
    { path: "M7 12h26v4H7z" },
    { path: "M10 16a10 10 0 0 0 20 0" },
    { cx: 20, cy: 21, r: 3.2 },
  ],
  owner: [{ path: "M5 16L20 6l15 10zM5 33h30" }, { path: "M10 18v12M17 18v12M23 18v12M30 18v12" }],
  height: [
    { path: "M3 37h34M24 37V13" },
    { path: "M19 7h13v6H19z" },
    { path: "M10 9v26M7 12l3-3 3 3M7 32l3 3 3-3", cls: "th" },
  ],
  direction: [
    { cx: 20, cy: 20, r: 14, cls: "da" },
    { path: "M20 3v5" },
    { x: 20, y: 26, text: "?" },
  ],
  tilt: [
    { path: "M8 10H36", cls: "da" },
    { path: "M8 10L35 21", cls: "da" },
    { path: "M8 10L24 35", cls: "da" },
    { cx: 8, cy: 10, r: 3, cls: "fl" },
    { x: 30, y: 36, text: "?" },
  ],
  still: [
    { path: "M3 20c5-8 11-12 17-12s12 4 17 12c-5 8-11 12-17 12S8 28 3 20z" },
    { cx: 20, cy: 20, r: 5 },
  ],
};

/** A département's code from a commune's (2A, 2B, 971…). */
export const depOf = (insee: string): string =>
  insee.startsWith("97") ? insee.slice(0, 3) : insee.slice(0, 2);
