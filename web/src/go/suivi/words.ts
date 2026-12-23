// The suivi's words (boards V-Suivi-*): what each figure, row and journal line says, from the
// API's answers (GET /api/review/suivi/*, docs/interface/participation.md « Suivi »). Pure: the
// catalogue's t() and the data in, strings out; the days counted from the server's day
// (summary.day), never the browser's clock nor an hour.
import { shortPlace } from "../../arrondissements.ts";
import { has, t } from "../../i18n";
import { int } from "../numbers.ts";

export type Role = "reviewer" | "admin";
/** The four tabs of the boards, and the register's reports (a build with the index only). */
export type Tab = "watch" | "journal" | "accounts" | "settings" | "registre";
export const TABS: readonly Tab[] = ["watch", "journal", "accounts", "settings"];

/** The tabs a role opens: a reviewer « à regarder » and the journal, an administrator the
 * four (the API's `tabs` says the same; the register's fifth when the build has the index). */
export function tabsFor(role: Role, index: boolean): Tab[] {
  const tabs: Tab[] = role === "admin" ? [...TABS] : ["watch", "journal"];
  return index ? [...tabs, "registre"] : tabs;
}

/** Whole days between two ISO days (`day` before `today`: positive). */
export function daysBetween(day: string, today: string): number {
  const a = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
  const b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** « aujourd'hui », « hier », « il y a 3 jours »: the day, never the hour. */
export function dayWord(day: string, today: string): string {
  const n = Math.max(0, daysBetween(day, today));
  return n === 0
    ? t("go.suivi.day.today")
    : n === 1
      ? t("go.suivi.day.yesterday")
      : t("go.suivi.day.ago", { n });
}

/** The role's own word, inclusive (« administrateur·rice »). */
export const roleWord = (role: string): string =>
  t(`go.suivi.role.${role === "admin" || role === "reviewer" ? role : "contributor"}`);

/** What the team decided of an account's access: « bloqué », « 20 par jour au plus »; « »
 * for one it left alone. */
export function accessWords(a: { disabled: boolean; daily_limit: number | null }): string {
  return [
    ...(a.disabled ? [t("go.suivi.accounts.blocked")] : []),
    ...(a.daily_limit == null ? [] : [t("go.suivi.accounts.limited", { n: a.daily_limit })]),
  ].join(" · ");
}

/** « oct. 2026 » from « 2026-10 ». */
export function monthWord(month: string | null): string {
  if (!month) return t("go.suivi.unread");
  const d = new Date(`${month}-15T12:00:00Z`);
  return d.toLocaleDateString("fr", { month: "short", year: "numeric", timeZone: "UTC" });
}

/** A commune's name as the map and every title write it: « Paris 9e », never « Paris 9e
 * Arrondissement »; null unread. */
export const communeWord = (name: string | null | undefined): string | null =>
  name ? shortPlace(name) : null;

export type Label = {
  street: string | null;
  commune: string | null;
  kind: string | null;
  added?: boolean;
};

/** A camera's place as the rows say it: « rue Mercière », « rue Sainte-Catherine, Lyon 1er »
 * (`withCommune`), « non lu » when the API knows nothing. */
export function placeWord(label: Label | null | undefined, withCommune = false): string {
  if (!label) return t("go.suivi.unread");
  const commune = communeWord(label.commune);
  const parts = [label.street, withCommune ? commune : null].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return commune ?? t("go.suivi.unread");
}

/** A line's name (« forme », « hauteur »…). */
export const lineKey = (line: string | null | undefined): string =>
  line && LINES.includes(line) ? line : "other";
export const lineWord = (line: string | null | undefined): string =>
  t(`go.suivi.line.${lineKey(line)}`);
const LINES = ["position", "shape", "owner", "height", "direction", "tilt", "name"];

const SHAPES = ["dome", "fixed", "ptz", "panorama", "multidome"];
const OWNERS = ["public", "private_outdoor", "private_indoor"];

/** What a value of a line says (state.change_value's values): a shape, an owner's class, metres,
 * degrees, a name; « non lu » for nothing. */
export function valueWord(line: string | null | undefined, value: unknown): string {
  if (value == null || (Array.isArray(value) && value.length === 0)) return t("go.suivi.unread");
  switch (line) {
    case "shape":
      return typeof value === "string" && SHAPES.includes(value)
        ? t(`go.suivi.shape.${value}`)
        : // OpenStreetMap's own (no answer gives them): what a corrected shape replaced.
          value === "alpr" || value === "doorbell"
          ? t(`go.fiche.kind.${value}`)
          : t("go.suivi.unread");
    case "owner": {
      const o = value as { class?: string; answer?: string };
      const k = o.answer === "business" || o.answer === "household" ? o.answer : o.class;
      return k && [...OWNERS, "business", "household"].includes(k)
        ? t(`go.suivi.owner.${k}`)
        : t("go.suivi.unread");
    }
    case "height":
      return t("go.suivi.metres", { m: Math.round(Number(value)) });
    case "tilt":
      return t("go.suivi.degrees", { d: Math.round(Number(value)) });
    case "direction":
      return t("go.suivi.degrees", {
        d: Math.round(Number(Array.isArray(value) ? value[0] : value)),
      });
    case "position":
      return t("go.suivi.moved");
    default:
      return String(value);
  }
}

/** An old queue's piece (GET watch, type queue): « forme : tube », « déplacée de 7 m »,
 * « ajout », « je ne sais pas ». */
export function pieceWord(p: Record<string, unknown>): string {
  const kind = String(p.kind ?? "");
  const answer = p.answer == null ? null : String(p.answer);
  const piece = t(`go.suivi.piece.${PIECES.includes(kind) ? kind : "other"}`);
  if (answer === "unknown" || answer === "not_visible" || answer === "unsure")
    return t("go.suivi.piece.with", { piece, value: t("go.suivi.piece.unknown") });
  if (kind === "move" && p.move_m != null)
    return t("go.suivi.piece.moved", { m: Number(p.move_m) });
  if (kind === "direction" && p.direction != null)
    return t("go.suivi.piece.with", {
      piece,
      value: t("go.suivi.degrees", { d: Math.round(Number(p.direction)) }),
    });
  if (kind === "shape" && answer) {
    const k = SHAPE_ANSWERS[answer] ?? answer;
    return t("go.suivi.piece.with", {
      piece,
      value: SHAPES.includes(k) ? t(`go.suivi.shape.${k}`) : k,
    });
  }
  if (kind === "operator" && answer)
    return t("go.suivi.piece.with", {
      piece,
      value: valueWord("owner", { answer, class: answer }),
    });
  if ((kind === "height" || kind === "tilt" || kind === "verify") && answer) {
    const key = `go.suivi.answer.${kind}.${answer}`;
    return t("go.suivi.piece.with", { piece, value: has(key) ? t(key) : answer });
  }
  return piece;
}
const PIECES = ["add", "verify", "move", "shape", "direction", "operator", "height", "tilt"];
const SHAPE_ANSWERS: Record<string, string> = { bullet: "fixed", multi: "panorama" };

/** The four figures' captions. */
export type Summary = {
  day: string;
  pseudonym: string;
  role: Role;
  tabs: string[];
  watch: { n: number; requests: number; alerts: number; by_type: Record<string, number> };
  changes: { since: string; n: number; undone: number; undone_pct: number };
  on_site: { days: number; n: number; on_site: number; pct: number };
  accounts: { days: number; active: number; arrived_today: number };
};

export function figures(s: Summary) {
  return [
    {
      lab: t("go.suivi.fig.watch"),
      num: int(s.watch.n),
      cls: "num t1",
      sub: t("go.suivi.fig.watch.sub", { r: s.watch.requests, a: s.watch.alerts }),
    },
    {
      lab: t("go.suivi.fig.changes"),
      num: int(s.changes.n),
      cls: "num ",
      sub: t("go.suivi.fig.changes.sub", { pct: s.changes.undone_pct }),
    },
    {
      lab: t("go.suivi.fig.on_site"),
      // No change in 30 days: no share to give.
      num: s.on_site.n ? t("go.suivi.pct", { pct: s.on_site.pct }) : t("go.suivi.unread"),
      cls: "num t1",
      sub: t("go.suivi.fig.on_site.sub", { days: s.on_site.days }),
    },
    {
      lab: t("go.suivi.fig.accounts"),
      num: int(s.accounts.active),
      cls: "num t1",
      sub: t("go.suivi.fig.accounts.sub", { n: s.accounts.arrived_today }),
    },
  ];
}

/** Of a burst's streets, the first three and « autres rues » for the rest (the board's list). */
export function streetRows(
  streets: { street: string | null; n: number }[],
  keep = 3,
): { name: string; n: number }[] {
  const rows = streets
    .slice(0, keep)
    .map((s) => ({ name: s.street ?? t("go.suivi.unread"), n: s.n }));
  const rest = streets.slice(keep).reduce((a, s) => a + s.n, 0);
  if (rest > 0) rows.push({ name: t("go.suivi.watch.other_streets"), n: rest });
  return rows;
}

/** A burst's detail in one sentence, from what was done: its changes by kind, its
 * communes and where they were made (never « ajoute » of an account that added nothing). */
export function burstLead(b: {
  created: string;
  day: string;
  changes: number;
  byWhat: Record<string, number>;
  onSite: number;
  communes: (string | null)[];
}): string {
  const what = (["add", "change", "seen", "removal"] as const)
    .filter((k) => (b.byWhat[k] ?? 0) > 0)
    .map((k) => t(`go.suivi.burst.what.${k}`, { n: b.byWhat[k] }))
    .join(", ");
  const place =
    b.communes.length > 1
      ? t("go.suivi.communes_n", { n: b.communes.length })
      : (communeWord(b.communes[0]) ?? t("go.suivi.unread"));
  const where =
    b.onSite === 0
      ? t("go.suivi.burst.where.none")
      : b.onSite >= b.changes
        ? t("go.suivi.burst.where.all")
        : t("go.suivi.where.both", { a: b.onSite, b: b.changes - b.onSite });
  return t("go.suivi.burst.lead", {
    created: b.created,
    day: b.day,
    n: b.changes,
    place,
    what,
    where,
  });
}

/** Where changes were made: « sur place », « à distance », or both counted. */
export function whereWord(onSite: number, remote: number): string {
  if (remote === 0 && onSite > 0) return t("go.suivi.where.on_site");
  if (onSite === 0) return t("go.suivi.where.remote");
  return t("go.suivi.where.both", { a: onSite, b: remote });
}

// --- the journal ------------------------------------------------------------------------------

/** The cameras other deletion requests keep removed, and how many. */
export type Others = { cameras: number; requests: number };
/** What a gesture would do now, counted by the API as the gesture will (moves.py effect): what
 * leaves the map (`off`), is published again (`on`), waits in « à regarder » (`wait`) or
 * leaves it (`drop`), and the names that do not come back (`lost`); `n` contributions touched.
 * `times`: how many lines say the names withdrawn; `same`: how many of the contributions
 * change nothing on the map; `kept`: the cameras other requests keep removed; `own`: how many
 * « tout rétablir » leaves, their author having undone them herself. */
export type Effect = {
  off: Record<string, number>;
  on: Record<string, number>;
  wait: Record<string, number>;
  lost: Record<string, number>;
  drop?: Record<string, number>;
  times?: number;
  same?: Record<string, number>;
  kept?: Others;
  own?: number;
  n: number;
};

/** One gesture of a team line that holds several. */
export type Part = {
  n: number;
  account?: string | null;
  camera?: string | null;
  label?: Label | null;
  kinds?: string[];
  seqs: number[];
  reversed?: boolean;
  undoable?: boolean;
  effect?: Effect;
};

export type Entry = {
  type: "group" | "change" | "team";
  key: string;
  day: string;
  account?: { id: string | null; pseudonym: string | null } | string | null;
  what?: string;
  n?: number;
  on_site?: number | boolean;
  /** A group's cameras, and those of them seen where they stand: not its changes. */
  cameras?: number;
  cameras_on_site?: number;
  commune?: string | null;
  statuses?: Record<string, number>;
  uuid?: string;
  status?: string;
  kind?: string;
  line?: string | null;
  prior?: unknown;
  prior_status?: string | null;
  value?: unknown;
  name?: string | null;
  /** What « défaire » and « rétablir » would do to a change or a group now. */
  undo?: Effect;
  restore?: Effect;
  /** What the line shows of a group, sent back by its gesture: what came since is left. */
  seen?: string;
  /** An administrator's to put back: undone with a whole account. */
  locked?: boolean;
  label?: Label | null;
  // team
  actor?: string | null;
  you?: boolean;
  action?: string;
  to?: unknown;
  detail?: Record<string, unknown>;
  seqs?: number[];
  reversed?: boolean;
  undoable?: boolean;
  effect?: Effect;
  kinds?: string[];
  /** A line's gestures one by one, the latest first; `parts_left` of them not sent. */
  parts?: Part[];
  parts_left?: number;
};

/** The gesture a journal line offers: « tout défaire » / « tout rétablir » (a group),
 * « défaire » / « rétablir » (a change), « défaire » (a team gesture the API can reverse);
 * none when it would change nothing, nor to who may not. */
export function entryAction(
  e: Entry,
): "group_undo" | "group_restore" | "undo" | "restore" | "reverse" | null {
  if (e.type === "group") {
    if ((e.statuses?.published ?? 0) > 0) return "group_undo";
    return (e.statuses?.undone ?? 0) > 0 && restorable(e) ? "group_restore" : null;
  }
  if (e.type === "change")
    return e.status === "published"
      ? "undo"
      : e.status === "undone" && restorable(e)
        ? "restore"
        : null;
  return e.undoable ? "reverse" : null;
}

const restorable = (e: Entry): boolean => !e.locked && (e.restore?.n ?? 1) > 0;

const SUM = (o: Record<string, number>, ...keys: string[]): number =>
  keys.reduce((n, k) => n + (o[k] ?? 0), 0);

/** What a gesture will do, for the question asked before it: how many changes when they are
 * of several sorts (« 6 changements, dont 1 suppression. »), then each consequence in its own
 * sentence — cameras leaving the map or coming back, names withdrawn and how often they were
 * written, names that wait in « à regarder », the cameras other requests keep removed, and
 * what changes nothing on the map. */
export function effectWords(x: Effect): string {
  const said = (key: string, n: number) => (n > 0 ? [t(`go.suivi.effect.${key}`, { n })] : []);
  const names = x.off.name ?? 0;
  const same = x.same ?? {};
  const what = [
    ...said("off.add", x.off.add ?? 0),
    ...said("off.removal", x.off.removal ?? 0),
    ...(x.kept
      ? [t("go.suivi.effect.kept", { n: x.kept.cameras, requests: x.kept.requests })]
      : []),
    ...said("off.change", x.off.change ?? 0),
    ...said("off.seen", x.off.seen ?? 0),
    ...(x.times
      ? [t("go.suivi.effect.off.name_times", { n: names, times: x.times })]
      : said("off.name", names)),
    ...said("on.add", x.on.add ?? 0),
    ...said("on.removal", x.on.removal ?? 0),
    ...said("on.change", x.on.change ?? 0),
    ...said("on.seen", x.on.seen ?? 0),
    ...said("wait.name", x.wait.name ?? 0),
    ...said("wait.request", SUM(x.wait, "removal", "add", "change", "seen")),
    ...said("lost", x.lost.name ?? 0),
    ...said("drop.name", x.drop?.name ?? 0),
    ...said("drop.request", SUM(x.drop ?? {}, "removal", "add", "change", "seen")),
    ...said("same", SUM(same, ...Object.keys(same))),
  ];
  const still = (x.kept?.cameras ?? 0) + (same.removal ?? 0);
  const removals = Math.max(
    ...[x.off, x.on].map((o) => (o.removal ?? 0) + still),
    x.wait.removal ?? 0,
  );
  if (x.n > 1 && what.length > 1) what.unshift(t("go.suivi.effect.count", { n: x.n, removals }));
  what.push(...said("own", x.own ?? 0));
  return what.join(" ");
}

/** The question before a journal line's gesture: what it will do (effectWords), and how to
 * come back on it. */
export function askWords(
  action: "group_undo" | "group_restore" | "undo" | "restore" | "reverse",
  e: Entry | Part,
  team?: string,
): string {
  if (action === "reverse") {
    const x = (e as Part).effect;
    if (x?.n) return effectWords(x);
    return t(`go.suivi.confirm.reverse.${team === "limit" ? "limit" : "alert"}`);
  }
  const back = action === "undo" || action === "group_undo";
  const x = back ? (e as Entry).undo : (e as Entry).restore;
  const what = x?.n ? effectWords(x) : "";
  return [what, t(`go.suivi.confirm.${back ? "undone" : "restored"}`)].filter(Boolean).join(" ");
}

/** What came between the question and the gesture: how many changes, left as they are. */
export const arrivedWords = (n?: number): string => (n ? t("go.suivi.done.arrived", { n }) : "");

/** What a gesture of the journal did, from the API's answer: how many undone, published
 * again, waiting for a decision; the cameras other requests keep removed; what came since the
 * question, left alone (`arrived`). */
export type Did = {
  arrived?: number;
  undone?: number | string[];
  restored?: number | string[];
  waiting?: number | string[];
  still_removed?: Others;
};
export function doneWords(d: Did): string {
  const count = (v: number | string[] | undefined) => (Array.isArray(v) ? v.length : (v ?? 0));
  const [undone, restored, waiting] = [d.undone, d.restored, d.waiting].map(count);
  const said = [
    ...(undone ? [t("go.suivi.done.group_undo", { n: undone })] : []),
    ...(restored ? [t("go.suivi.done.group_restore", { n: restored })] : []),
    ...(waiting ? [t("go.suivi.done.waiting", { n: waiting })] : []),
    ...(d.still_removed?.cameras
      ? [
          t("go.suivi.done.kept", {
            n: d.still_removed.cameras,
            requests: d.still_removed.requests,
          }),
        ]
      : []),
  ];
  const did = said.length ? said.join(" ; ") : t("go.suivi.done.reverse");
  return [did, arrivedWords(d.arrived)].filter(Boolean).join(" ; ");
}

/** Who a line names: « vous », the pseudonym, or « anonyme » (a deleted account). */
export function whoWord(e: Entry): string {
  if (e.type === "team")
    return e.you ? t("go.suivi.journal.you") : (e.actor ?? t("go.suivi.anonymous"));
  const a = e.account;
  const name = a && typeof a === "object" ? a.pseudonym : null;
  return name ?? t("go.suivi.anonymous");
}

/** Every gesture the journal may hold (the database's list, migration 030; a refused
 * sign-in is left out of the answer): each has its own words. */
export const TEAM_ACTIONS = [
  "publish",
  "refuse",
  "revert",
  "restore",
  "undo",
  "decide",
  "on_site",
  "sweep",
  "settle",
  "merge",
  "name",
  "limit",
  "dismiss",
  "reverse",
  "setting",
  "threshold",
  "hide",
  "unhide",
  "role",
  "disable",
  "enable",
  "cut",
  "reset",
  "suspend",
  "delete",
  "export_account",
  "export_csv",
  "registre_accept",
  "registre_refuse",
];

/** A group's words: its cameras (« a modifié 5 caméras · 11 changements » when a camera
 * changed more than once), and for what was seen, how many of them where they stand. */
function groupWords(e: Entry): string {
  const what = e.what ?? "change";
  const changes = e.n ?? 1;
  const n = e.cameras ?? changes;
  if (what === "seen") {
    const here = e.cameras_on_site ?? 0;
    const key = here >= n ? "seen" : here === 0 ? "seen_remote" : "seen_both";
    return t(`go.suivi.journal.group.${key}`, { n, here });
  }
  const text = t(`go.suivi.journal.group.${what}`, { n });
  return what === "change" && changes > n
    ? `${text} · ${t("go.suivi.changes_n", { n: changes })}`
    : text;
}

/** What an undone change was: « ajout annulé », « hauteur annulée », « nom annulé »… (the
 * words agree with each); a name with its text, which only this journal still says. */
function undoneWords(e: Entry): string {
  const what = e.what ?? "";
  const name = what === "add" ? e.name : e.line === "name" ? e.value : null;
  if (typeof name === "string" && name)
    return t(`go.suivi.journal.undone.${what === "add" ? "add" : "name"}_is`, { name });
  const key = ["add", "seen", "removal"].includes(what)
    ? what
    : e.line && LINES.includes(e.line)
      ? e.line
      : "other";
  return t(`go.suivi.journal.undone.${key}`);
}

/** A switch or a threshold as « réglages » names it, and its value: « contributions
 * ouvertes : non », « rafale : 25 ». Null for a setting the suivi does not show. */
export function settingWord(key: unknown, value: unknown): string | null {
  const named = `go.suivi.setting.${String(key)}`;
  if (!has(named)) return null;
  const shown =
    typeof value === "boolean" || key === "names_hold"
      ? t(value ? "go.suivi.yes" : "go.suivi.no")
      : int(Number(value));
  return t("go.suivi.setting.value", { name: t(named), value: shown });
}

/** « de nox », « d’ana »: French elides before a vowel (and the mute h of most names). */
export const ofWord = (name: string): string =>
  /^[aeiouyhàâäéèêëîïôöûü]/i.test(name) ? `d’${name}` : `de ${name}`;

/** What the contributions of a team gesture were: « ajout », « forme », « suppression »…, each
 * once. */
function kindWords(kinds: readonly string[]): string {
  const word = (k: string) =>
    k === "verify:not_found"
      ? t("go.suivi.type.removal")
      : k.startsWith("verify")
        ? t("go.suivi.kind.seen")
        : k === "name"
          ? t("go.suivi.line.name")
          : t(`go.suivi.piece.${PIECES.includes(k) ? k : "other"}`);
  return [...new Set(kinds.map(word))].join(", ");
}

/** A team gesture: who did it is the « qui » column's (« vous avez bloqué ana »). What it
 * decided is said: a name refused or left, a switch's value, the kinds of the contributions
 * (« avez accepté 3 changements : ajout, suppression »). */
export function teamWords(e: Entry): string {
  let action = e.action && TEAM_ACTIONS.includes(e.action) ? e.action : "other";
  const d = e.detail ?? {};
  const account = typeof e.account === "string" ? e.account : t("go.suivi.anonymous");
  const to = e.to ?? d.to ?? d.value;
  const params: Record<string, string | number> = {
    aux: t(e.you ? "go.suivi.journal.aux.you" : "go.suivi.journal.aux.other"),
    n: e.n ?? 1,
    account,
    of: ofWord(account),
  };
  if (action === "limit") {
    if (to == null) action = "limit_off";
    else params.to = t("go.suivi.per_day", { n: Number(to) });
  } else if (action === "role") params.role = roleWord(String(to));
  else if (action === "name" && (d.decision === "refuse" || d.decision === "keep")) {
    action = `name_${d.decision}`;
    params.name = e.name ? t("go.suivi.the_name", { name: e.name }) : t("go.suivi.a_name");
  } else if (action === "setting" || action === "threshold") {
    const named = settingWord(d.key, to);
    if (named === null) action = "setting_other";
    else params.setting = named;
    // « noms » is a yes or no, not a threshold
    if (action === "threshold" && d.key === "names_hold") action = "setting";
  }
  const text = t(`go.suivi.journal.team.${action}`, params);
  return e.kinds?.length
    ? t("go.suivi.piece.with", { piece: text, value: kindWords(e.kinds) })
    : text;
}

/** What a line says; `prior` apart (struck through on the board: « forme : demi-boule → tube »). */
export function whatWords(e: Entry): { text: string; prior: string | null; after: string | null } {
  const plain = (text: string) => ({ text, prior: null, after: null });
  if (e.type === "group") return plain(groupWords(e));
  if (e.type === "team") return plain(teamWords(e));
  if (e.status === "undone") return plain(undoneWords(e));
  if (e.what === "add")
    return plain(
      e.name ? t("go.suivi.journal.add_named", { name: e.name }) : t("go.suivi.journal.add"),
    );
  if (e.what === "seen")
    return plain(t(e.on_site ? "go.suivi.journal.seen" : "go.suivi.journal.seen_remote"));
  if (e.what === "removal") return plain(t("go.suivi.journal.removal"));
  const line = lineWord(e.line);
  const value = valueWord(e.line, e.value);
  if (e.prior == null || e.line === "position")
    return plain(t("go.suivi.journal.change", { line, value }));
  const prior = valueWord(e.line, e.prior);
  // The same answer again: no change to strike, a value confirmed (or, only assumed until
  // then, surveyed).
  if (prior === value)
    return plain(
      t(`go.suivi.journal.${e.prior_status === "assumed" ? "surveyed" : "same"}`, { line, value }),
    );
  return {
    text: t("go.suivi.journal.change_from", { line }),
    prior,
    after: t("go.suivi.journal.change_to", { value }),
  };
}

/** A line's state said in words, grey (never a colour alone): waiting still, undone, or a
 * team gesture since taken back. « » when it stands as written. */
export function stateNote(e: Entry): string {
  if (e.type === "team") return e.reversed ? t("go.suivi.journal.state.reversed") : "";
  if (e.type === "change")
    // an undone change's words already say so
    return e.status === "pending" || e.status === "waiting"
      ? t("go.suivi.journal.state.pending")
      : "";
  const all = e.n ?? 0;
  return (["pending", "undone"] as const)
    .flatMap((status) => {
      const n =
        (e.statuses?.[status] ?? 0) + (status === "pending" ? (e.statuses?.waiting ?? 0) : 0);
      if (!n) return [];
      return n === all
        ? [t(`go.suivi.journal.state.${status}`)]
        : [t(`go.suivi.journal.state.${status}_n`, { n })];
    })
    .join(" · ");
}

/** Where a line happened: a single change's street, a group's commune, a team gesture's
 * camera street and account. */
export function whereEntry(e: Entry): string {
  const commune = communeWord(e.commune) ?? t("go.suivi.unread");
  if (e.type === "group") return commune;
  if (e.type === "change") return e.label?.street ?? commune;
  return aboutWhere(e);
}

/** A team gesture's camera street and account (« rue Bayard · dan »). */
export function aboutWhere(e: Entry | Part): string {
  return [e.label?.street, typeof e.account === "string" ? e.account : null]
    .filter(Boolean)
    .join(" · ");
}
