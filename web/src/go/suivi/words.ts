// The suivi's words (boards V-Suivi-*): what each figure, row and journal line says, from the
// API's answers (GET /api/review/suivi/*, docs/interface/participation.md « Suivi »). Pure: the
// catalogue's t() and the data in, strings out; the days counted from the server's day
// (summary.day), never the browser's clock nor an hour.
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

/** « oct. 2026 » from « 2026-10 ». */
export function monthWord(month: string | null): string {
  if (!month) return t("go.suivi.unread");
  const d = new Date(`${month}-15T12:00:00Z`);
  return d.toLocaleDateString("fr", { month: "short", year: "numeric", timeZone: "UTC" });
}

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
  const parts = [label.street, withCommune ? label.commune : null].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return label.commune ?? t("go.suivi.unread");
}

/** A line's name (« forme », « hauteur »…). */
export const lineWord = (line: string | null | undefined): string =>
  t(`go.suivi.line.${line && LINES.includes(line) ? line : "other"}`);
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
        : value === "unknown"
          ? t("go.suivi.unread")
          : String(value);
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
      : (b.communes[0] ?? t("go.suivi.unread"));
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
  value?: unknown;
  name?: string | null;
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
  kinds?: string[];
};

/** The gesture a journal line offers: « tout défaire » / « tout rétablir » (a group),
 * « défaire » / « rétablir » (a change), « défaire » (a team gesture the API can reverse);
 * none otherwise. */
export function entryAction(
  e: Entry,
): "group_undo" | "group_restore" | "undo" | "restore" | "reverse" | null {
  if (e.type === "group") {
    if ((e.statuses?.published ?? 0) > 0) return "group_undo";
    if ((e.statuses?.undone ?? 0) > 0) return "group_restore";
    return null;
  }
  if (e.type === "change")
    return e.status === "published" ? "undo" : e.status === "undone" ? "restore" : null;
  return e.undoable ? "reverse" : null;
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
 * words agree with each). */
function undoneWords(e: Entry): string {
  const what = e.what ?? "";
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

/** A team gesture: who did it is the « qui » column's (« vous avez bloqué ana »). */
function teamWords(e: Entry): string {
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
  else if (action === "setting" || action === "threshold") {
    const named = settingWord(d.key, to);
    if (named === null) action = "setting_other";
    else params.setting = named;
  }
  return t(`go.suivi.journal.team.${action}`, params);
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
  if (e.prior == null || e.line === "position")
    return plain(t("go.suivi.journal.change", { line, value: valueWord(e.line, e.value) }));
  return {
    text: t("go.suivi.journal.change_from", { line }),
    prior: valueWord(e.line, e.prior),
    after: t("go.suivi.journal.change_to", { value: valueWord(e.line, e.value) }),
  };
}

/** A line's state said in words, grey (never a colour alone): waiting still, undone, or a
 * team gesture since taken back. « » when it stands as written. */
export function stateNote(e: Entry): string {
  if (e.type === "team") return e.reversed ? t("go.suivi.journal.state.reversed") : "";
  if (e.type === "change")
    // an undone change's words already say so
    return e.status === "pending" ? t("go.suivi.journal.state.pending") : "";
  const all = e.n ?? 0;
  return (["pending", "undone"] as const)
    .flatMap((status) => {
      const n = e.statuses?.[status] ?? 0;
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
  if (e.type === "group") return e.commune ?? t("go.suivi.unread");
  if (e.type === "change") return e.label?.street ?? e.commune ?? t("go.suivi.unread");
  const parts = [e.label?.street, typeof e.account === "string" ? e.account : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "";
}
