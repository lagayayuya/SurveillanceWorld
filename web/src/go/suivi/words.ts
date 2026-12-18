// The suivi's words (boards V-Suivi-*): what each figure, row and journal line says, from the
// API's answers (GET /api/review/suivi/*, docs/interface/participation.md « Suivi »). Pure: the
// catalogue's t() and the data in, strings out; the days counted from the server's day
// (summary.day), never the browser's clock nor an hour.
import { has, t } from "../../i18n";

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
      num: String(s.watch.n),
      cls: "num t1",
      sub: t("go.suivi.fig.watch.sub", { r: s.watch.requests, a: s.watch.alerts }),
    },
    {
      lab: t("go.suivi.fig.changes"),
      num: String(s.changes.n),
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
      num: String(s.accounts.active),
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

const TEAM_ACTIONS = [
  "publish",
  "refuse",
  "revert",
  "restore",
  "sweep",
  "settle",
  "merge",
  "name",
  "limit",
  "dismiss",
  "setting",
  "threshold",
  "hide",
  "unhide",
  "role",
  "state",
  "delete",
  "decide",
  "reverse",
];

/** What a line says; `prior` apart (struck through on the board: « forme : demi-boule → tube »). */
export function whatWords(e: Entry): { text: string; prior: string | null; after: string | null } {
  const n = e.n ?? 1;
  if (e.type === "group") {
    const what = e.what ?? "change";
    return { text: t(`go.suivi.journal.group.${what}`, { n }), prior: null, after: null };
  }
  if (e.type === "change") {
    if (e.status === "undone" && e.line)
      return {
        text: t("go.suivi.journal.undone", { line: lineWord(e.line) }),
        prior: null,
        after: null,
      };
    if (e.what === "add")
      return {
        text: e.name
          ? t("go.suivi.journal.add_named", { name: e.name })
          : t("go.suivi.journal.add"),
        prior: null,
        after: null,
      };
    if (e.what === "seen") return { text: t("go.suivi.journal.seen"), prior: null, after: null };
    if (e.what === "removal")
      return { text: t("go.suivi.journal.removal"), prior: null, after: null };
    const line = lineWord(e.line);
    if (e.prior == null || e.line === "position")
      return {
        text: t("go.suivi.journal.change", { line, value: valueWord(e.line, e.value) }),
        prior: null,
        after: null,
      };
    return {
      text: t("go.suivi.journal.change_from", { line }),
      prior: valueWord(e.line, e.prior),
      after: t("go.suivi.journal.change_to", { value: valueWord(e.line, e.value) }),
    };
  }
  const action = e.action && TEAM_ACTIONS.includes(e.action) ? e.action : "other";
  const account = typeof e.account === "string" ? e.account : t("go.suivi.anonymous");
  const d = e.detail ?? {};
  const decision = typeof d.decision === "string" ? d.decision : "";
  const to = e.to ?? d.to ?? d.value;
  return {
    text: t(`go.suivi.journal.team.${action}`, {
      n,
      account,
      decision,
      to: to == null ? t("go.suivi.journal.no_limit") : t("go.suivi.per_day", { n: String(to) }),
    }),
    prior: null,
    after: null,
  };
}

/** Where a line happened: a single change's street, a group's commune, a team gesture's
 * camera street and account. */
export function whereEntry(e: Entry): string {
  if (e.type === "group") return e.commune ?? t("go.suivi.unread");
  if (e.type === "change") return e.label?.street ?? e.commune ?? t("go.suivi.unread");
  const parts = [e.label?.street, typeof e.account === "string" ? e.account : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "";
}
