// The team page's words (boards V-Suivi-*): what each row, value and question says, from the
// API's answers (api.ts). Pure: the catalogue's t() and the data in, strings out; the days
// counted from the server's day (summary.day), never the browser's clock nor an hour.
import { shortPlace } from "../../arrondissements.ts";
import { has, t } from "../../i18n";
import type { Rich } from "../dc.ts";
import { tiltClass } from "../fiche/model.ts";
import { dec, int } from "../numbers.ts";
import type {
  Account,
  CameraView,
  Effect,
  Gesture,
  Info,
  Key,
  Label,
  LineValue,
  Role,
  Said,
  TeamEntry,
  Why,
} from "./api.ts";

export type Tab = "watch" | "changes" | "accounts" | "stats" | "settings" | "registre";

/** The tabs a role opens: a reviewer « à trancher » and « changements », an administrator the
 * four; the register's reports in a build with the index only. */
export function tabsFor(role: Role, index: boolean): Tab[] {
  const tabs: Tab[] = ["watch", "changes"];
  if (role === "admin") tabs.push("accounts", "stats", "settings");
  return index ? [...tabs, "registre"] : tabs;
}

// --- days and places ---------------------------------------------------------------------------

/** Whole days between two ISO days (`day` before `today`: positive). */
export function daysBetween(day: string, today: string): number {
  const at = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((at(today) - at(day)) / 86_400_000);
}

/** « oct. 2026 » from « 2026-10 » or a day of it. */
export function monthWord(month: string | null | undefined): string {
  if (!month) return t("go.suivi.unknown_day");
  const d = new Date(`${month.slice(0, 7)}-15T12:00:00Z`);
  return d.toLocaleDateString("fr", { month: "short", year: "numeric", timeZone: "UTC" });
}

/** The day, never the hour: « hier », « il y a 3 j. », then its month alone. */
export function dayWord(day: string, today: string, short = false): string {
  const n = Math.max(0, daysBetween(day, today));
  if (n === 0) return t(short ? "go.suivi.day.today_short" : "go.suivi.day.today");
  if (n < 3) return t(`go.suivi.day.${n === 1 ? "yesterday" : "before"}`);
  return n < 31 ? t("go.suivi.day.ago", { n }) : monthWord(day);
}

/** An account made today, yesterday or the day before: « depuis hier ». */
export const arrivedLately = (a: { created_on?: string | null }, today: string): string =>
  a.created_on && daysBetween(a.created_on, today) < 3
    ? t("go.suivi.accounts.arrived", { day: dayWord(a.created_on, today) })
    : "";
/** Under an account's count: what waits for the team, else what was undone, or since when it has
 * done nothing. */
export function accountSmall(a: Account, today: string): string {
  if (a.watched) return t("go.suivi.tab.watch");
  if (a.active !== false || (a.last_day && daysBetween(a.last_day, today) < 30))
    return t("go.suivi.accounts.undone", { n: a.undone });
  if (!a.last_day) return t("go.suivi.accounts.never");
  return t("go.suivi.accounts.quiet", { month: monthWord(a.last_day) });
}

/** « Lyon 2e » with its « e » raised, as the boards write it. */
export function raised(text: string): Rich {
  const cut = text.match(/^(.*\s\d{1,2})(er|e)$/);
  // « Paris 2e » is never cut in two.
  return cut ? [cut[1].replace(/ (\d+)$/, "\u00a0$1"), { span: cut[2], cls: "sup" }] : text;
}
/** Words one after the other, « · » between those there are. */
export function dots(...parts: (Rich | null | undefined | false)[]): Rich {
  const out: Exclude<Rich, string> = [];
  for (const p of parts) {
    if (!p) continue;
    if (out.length) out.push(" · ");
    if (typeof p === "string") out.push(p);
    else out.push(...p);
  }
  return out;
}

export const communeWord = (name: string | null | undefined): string | null =>
  name ? shortPlace(name) : null;

/** « Rue Mercière, Lyon 2e »; the street or the town alone when the other is missing. */
export function placeRich(label: Label, withCommune = true): Rich {
  const commune = communeWord(label?.commune);
  if (!label?.street) return commune ? raised(commune) : t("go.suivi.no_place");
  if (!withCommune || !commune) return label.street;
  const c = raised(commune);
  return [`${label.street}, `, ...(typeof c === "string" ? [c] : c)];
}
/** A place's short name in a row: its street, else its town. */
export const streetRich = (label: Label): Rich => placeRich(label, false);

export const metres = (m: number): string =>
  t("go.suivi.metres", { m: m > 0 && m < 10 ? dec(m) : int(m) });

/** « de nox », « d’ana »: French elides before a vowel (and the mute h of most names). */
export const ofWord = (name: string): string =>
  /^[aeiouyhàâäéèêëîïôöûü]/i.test(name) ? `d’${name}` : `de ${name}`;
/** « à Vénissieux », « au Havre », « aux Lilas ». */
export function atWord(commune: string): string {
  if (/^Le /.test(commune)) return `au ${commune.slice(3)}`;
  if (/^Les /.test(commune)) return `aux ${commune.slice(4)}`;
  return `à ${commune}`;
}
export const whoWord = (account: { pseudonym: string } | null | undefined): string =>
  account?.pseudonym ?? t("go.suivi.anonymous");
export const siteWord = (onSite: boolean): string =>
  t(onSite ? "go.suivi.where.on_site" : "go.suivi.where.remote");
/** Who asks for a deletion, in « à trancher »: how many no longer saw it, from where; or who says
 * it is wrong or a duplicate, never asked where they stood. */
export function removalWord(f: Record<string, unknown>): Rich {
  const [here, far, people] = [f.on_site, f.remote, f.people].map((n) => Number(n ?? 0));
  const says = (n: number, how: string) => `${t("go.suivi.people", { n })}, ${how}`;
  const wrong = f.requests ? whyWord("wrong") : "";
  if (!here && !far) return says(people, wrong || siteWord(false));
  const where = here && far ? t("go.suivi.where.both", { a: here, b: far }) : siteWord(!!here);
  return dots(says(here + far, where), wrong);
}
/** A burst, in « à trancher »: how many changes, and from where; of deletion requests alone, from
 * where only when some were made on site (who says it wrong is not asked). */
export function burstWord(f: Record<string, unknown>, only?: "removal" | null): string {
  const [n, adds, here] = [f.changes, f.adds, f.on_site].map((x) => Number(x ?? 0));
  const what = t(`go.suivi.burst.${only ?? (adds === n ? "add" : "changes")}`, { n });
  if (only && !here) return what;
  return `${what}, ${here ? t("go.suivi.on_site_n", { n: here }) : t("go.suivi.none_on_site")}`;
}
export const saidWord = (s: Said): string => `${whoWord(s.account)}, ${siteWord(s.on_site)}`;

/** The role's own word, inclusive (« administrateur·rice »). */
export const roleWord = (role: string): string =>
  t(`go.suivi.role.${role === "admin" || role === "reviewer" ? role : "contributor"}`);

/** What the team decided of an account's access: « bloqué », « 20 par jour au plus »; « »
 * for one it left alone. */
export const accessWords = (a: {
  disabled: boolean;
  daily_limit: number | null;
  test?: boolean;
}): string =>
  [
    a.test ? t("go.suivi.accounts.test") : "",
    a.disabled ? t("go.suivi.accounts.blocked") : "",
    a.daily_limit == null ? "" : t("go.suivi.accounts.limited", { n: a.daily_limit }),
  ]
    .filter(Boolean)
    .join(" · ");

// --- values ------------------------------------------------------------------------------------

const LINES = ["position", "shape", "owner", "height", "direction", "tilt", "name"];
export const lineWord = (line: string | null | undefined): string =>
  t(`go.suivi.line.${line && LINES.includes(line) ? line : "other"}`);

/** The eighth of the compass a bearing points to: « nord-est ». */
export const compassWord = (deg: number): string =>
  t(`go.fiche.compass.${Math.round((((deg % 360) + 360) % 360) / 45) % 8}`);

const list = (v: unknown): number[] =>
  (Array.isArray(v) ? v : v == null ? [] : [v]).map(Number).filter(Number.isFinite);

/** A value as a cell says it: its word, a detail under it, the bearings its rose shows (« all »:
 * a camera that turns, or sees all round), `none` when nothing was surveyed. */
export type Value = { text: string; small: string; rose: number[] | "all" | null; none: boolean };
const NONE = (): Value => ({ text: t("go.suivi.none"), small: "", rose: null, none: true });
const plain = (text: string, small = ""): Value => ({ text, small, rose: null, none: false });

/** What a line's value says; `status` as the API gives it (an assumed one is told so). */
export function sayValue(line: string | null, value: unknown, status?: string | null): Value {
  const assumed = status === "assumed" ? t(`go.suivi.assumed.${feminine(line) ? "f" : "m"}`) : "";
  switch (line) {
    case "shape": {
      const key = `go.fiche.kind.${String(value)}`;
      return value === "unknown" || !has(key) ? NONE() : plain(t(key), assumed);
    }
    case "owner": {
      const o = (value && typeof value === "object" ? value : { class: value }) as {
        class?: string;
        answer?: string;
        name?: string | null;
      };
      const key = `go.suivi.owner.${o.answer && o.answer !== "public" ? o.answer : o.class}`;
      return !o.class || o.class === "unknown" || !has(key)
        ? NONE()
        : plain(t(key), o.name || assumed);
    }
    case "height":
      return value == null || status === "offered"
        ? NONE()
        : // the answers' three heights (rules/questions.yaml): the last is « 6 m et + »
          plain(
            Number(value) === 7
              ? t("go.suivi.height_up")
              : t("go.suivi.height", { m: dec(+value) }),
            assumed,
          );
    case "tilt": {
      if (value == null) return NONE();
      const d = Math.round(Number(value));
      return plain(t(`go.fiche.tilt.${tiltClass(d)}`), t("go.suivi.degrees", { d }));
    }
    case "direction": {
      const v = list(value);
      if (!v.length)
        return status === "offered" ? { ...plain(t("go.suivi.all_round")), rose: "all" } : NONE();
      return {
        text: [...new Set(v.map(compassWord))].join(", "),
        small: v.map((d) => t("go.suivi.degrees", { d: Math.round(d) })).join(", "),
        rose: v,
        none: false,
      };
    }
    case "name":
      return typeof value === "string" && value ? plain(value) : NONE();
    default:
      return value == null ? NONE() : plain(String(value));
  }
}
const feminine = (line: string | null): boolean => line !== "owner" && line !== "name";

export const viewValue = (line: string, l: LineValue): Value => {
  const v = sayValue(line, l.value, l.status);
  return line === "owner" && l.name ? { ...v, small: l.name } : v;
};

/** « forme demi-boule », « inclinaison non relevée »: a line in the sentence under a table. */
export function lineSays(line: string, l: LineValue): string {
  if (line === "position") return lineWord(line);
  const v = viewValue(line, l);
  return `${lineWord(line)} ${v.none ? t(`go.suivi.none.${feminine(line) ? "f" : "m"}`) : v.text}`;
}

/** What a camera bears, in one line: « grosse boule · publique · 3 / 6 relevés ». */
export function bears(v: CameraView): string[] {
  return [
    ...(["shape", "owner"] as const).map((k) => viewValue(k, v.lines[k])).filter((x) => !x.none),
  ]
    .map((x) => x.text)
    .concat(t("go.suivi.surveyed", v.surveyed));
}

/** The same of a camera a build left out since its deletion: what its line kept. */
export const bore = (b: { kind: string; owner: string | null }): string[] =>
  [sayValue("shape", b.kind), sayValue("owner", b.owner)].filter((x) => !x.none).map((x) => x.text);

// --- « changements » ---------------------------------------------------------------------------

/** What an information did, by its sign, never a colour alone: « + », « ≠ », « ✓ ». */
export type Sign = { sign: string; cls: "add" | "chg" | "ok"; word: string };
export function signOf(what: Info["what"]): Sign {
  const s = (sign: string, cls: Sign["cls"], word: string) => ({
    sign,
    cls,
    word: t(`go.suivi.sign.${word}`),
  });
  if (what === "add" || what === "added") return s("+", "add", "add");
  if (what === "confirm" || what === "seen") return s("✓", "ok", "confirm");
  return s("≠", "chg", what === "removed" ? "removal" : "change");
}

/** An information in a row: « direction », « position, 8 m », « caméra », « toujours là ». */
export function infoWord(i: Info): string {
  if (i.what === "added") return t("go.suivi.info.camera");
  if (i.what === "seen") return t("go.suivi.info.seen");
  if (i.what === "removed") return i.request ? whyWord("wrong") : t("go.suivi.info.gone");
  return i.what !== "confirm" && i.line === "position" && i.m != null
    ? `${lineWord(i.line)}, ${metres(i.m)}`
    : lineWord(i.line);
}
/** Why an information no longer holds: « annulée par l’équipe ». */
export const undoneWord = (i: Info): string =>
  t(
    `go.suivi.undone.${i.undone_by === "author" || i.undone_by === "merge" ? i.undone_by : "team"}`,
  );

const SUM = (o: Record<string, number> = {}): number => Object.values(o).reduce((n, v) => n + v, 0);
const but = (o: Record<string, number> | undefined, k: string): number => SUM(o) - (o?.[k] ?? 0);

/** What a gesture will do, for the question asked before it: how many changes when they are
 * of several sorts, then each consequence in its own sentence. */
export function effectWords(x: Effect): string {
  const said = (key: string, n: number) => (n > 0 ? [t(`go.suivi.effect.${key}`, { n })] : []);
  const what = [
    ...said("off.add", x.off.add ?? 0),
    ...said("off.removal", x.off.removal ?? 0),
    ...(x.kept?.cameras
      ? [t("go.suivi.effect.kept", { n: x.kept.cameras, requests: x.kept.requests })]
      : []),
    ...said("off.change", x.off.change ?? 0),
    ...said("off.seen", x.off.seen ?? 0),
    ...(x.off.name && (x.times ?? 1) > x.off.name
      ? [t("go.suivi.effect.off.name_times", { n: x.off.name, times: x.times ?? 1 })]
      : said("off.name", x.off.name ?? 0)),
    ...said("on.add", x.on.add ?? 0),
    ...said("on.removal", x.on.removal ?? 0),
    ...said("on.change", x.on.change ?? 0),
    ...said("on.seen", x.on.seen ?? 0),
    ...said("wait.name", x.wait.name ?? 0),
    ...said("wait.request", but(x.wait, "name")),
    ...said("lost", x.lost.name ?? 0),
    ...said("drop.name", x.drop?.name ?? 0),
    ...said("drop.request", but(x.drop, "name")),
    ...said("same", SUM(x.same)),
    ...said("own", x.own ?? 0),
  ];
  return what.join(" ");
}

/** What a gesture did, from the API's answer; the cameras other requests keep removed, and
 * what came since the question, left alone (`arrived`). */
export type Did = {
  arrived?: number;
  undone?: number | string[];
  restored?: number | string[];
  waiting?: number | string[];
  /** Cameras put back on the map. */
  cameras?: number;
  /** Those that are not there yet (a build left them out), and those no longer are (add undone). */
  next_data?: number;
  add_undone?: number;
  still_removed?: { cameras: number; requests: number };
  /** Deletion requests set aside with an account's changes. */
  refused?: number;
};
const count = (v: number | string[] | undefined) => (Array.isArray(v) ? v.length : (v ?? 0));
export const arrivedWords = (n?: number): string => (n ? t("go.suivi.done.arrived", { n }) : "");
export function doneWords(d: Did, effect?: Effect): string {
  const say = (key: string, n: number) => (n ? t(`go.suivi.done.${key}`, { n }) : "");
  // Requests granted, then undone: what is seen of it is the cameras they had removed.
  const back = effect && Object.keys(effect.off).join() === "removal" ? effect.off.removal : 0;
  // A merge undone, an add put back: the camera first, then what else came with it.
  const added = Math.min(effect?.on.add ?? 0, count(d.restored));
  const said = [
    back ? say("returned", back) : say("undone", count(d.undone)),
    say("set_aside", d.refused ?? 0),
    say("returned", added + (d.cameras ?? 0)),
    say("next_data", d.next_data ?? 0),
    say("add_undone", d.add_undone ?? 0),
    say("restored", count(d.restored) - added),
    say("waiting", count(d.waiting)),
    d.still_removed?.cameras
      ? t("go.suivi.done.kept", {
          n: d.still_removed.cameras,
          requests: d.still_removed.requests,
        })
      : "",
  ].filter(Boolean);
  return [said.join(" ; ") || t("go.suivi.done.reverse"), arrivedWords(d.arrived)]
    .filter(Boolean)
    .join(" ; ");
}

// --- the team's gestures -----------------------------------------------------------------------

/** Every gesture the journal may hold (the database's list, migration 030; a refused sign-in
 * is left out of the answer): each has its title and its sentence. */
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
  "removal",
];
/** A gesture's title: those the team makes here have their own, the others « compte »,
 * « réglage » or « geste de l’équipe ». */
const TITLES: Record<string, string> = {
  revert: "revert",
  restore: "restore",
  sweep: "sweep",
  settle: "settle",
  merge: "merge",
  name: "name",
  removal: "removal",
  hide: "hide",
  unhide: "unhide",
  dismiss: "dismiss",
  reverse: "reverse",
  limit: "account",
  role: "account",
  disable: "account",
  enable: "account",
  cut: "account",
  reset: "account",
  suspend: "account",
  delete: "account",
  setting: "setting",
  threshold: "setting",
};
export const teamTitle = (e: Gesture): string =>
  t(`go.suivi.team.title.${deletes(e) ? "hide" : (TITLES[e.action] ?? "other")}`);
/** A gesture that took its camera off the map: « supprimer », asked for by someone or not. */
export const deletes = (e: Gesture): boolean =>
  e.action === "hide" || (e.action === "removal" && e.detail?.decision === "remove");
/** « fausse ou en double », « à la demande de quelqu’un ». */
export const whyWord = (why: Why): string => t(`go.suivi.why.${why}`);
/** « caméra supprimée, à la demande de quelqu’un »: a deletion in the list. */
export const deletedTitle = (e: Gesture): string =>
  e.why ? t("go.suivi.team.title.hide_why", { why: whyWord(e.why) }) : teamTitle(e);
/** Who made it: « vous », or her pseudonym. */
export const actorWord = (e: Gesture): string =>
  e.you ? t("go.suivi.team.you") : (e.actor ?? t("go.suivi.anonymous"));

/** A switch or a threshold as « réglages » names it, and its value: « rafale : 25 ». Null for a
 * setting this page does not show. */
export function settingWord(key: unknown, value: unknown): string | null {
  const named = `go.suivi.setting.${String(key)}`;
  if (!has(named)) return null;
  // (the oldest gestures kept no value)
  if (value == null) return t(named);
  const shown =
    typeof value === "boolean" || key === "names_hold"
      ? t(value ? "go.suivi.yes" : "go.suivi.no")
      : int(Number(value));
  return t("go.suivi.setting.value", { name: t(named), value: shown });
}

/** A gesture in a sentence: « vous avez bloqué ana », « rvw a fusionné deux caméras ». */
export function teamWords(e: Gesture): string {
  let action = TEAM_ACTIONS.includes(e.action) ? e.action : "other";
  const d = e.detail ?? {};
  const account = e.account ?? t("go.suivi.anonymous");
  const to = e.to ?? d.to ?? d.value;
  const params: Record<string, string | number> = {
    aux: t(e.you ? "go.suivi.team.aux.you" : "go.suivi.team.aux.other"),
    n: e.n ?? 1,
    account,
    of: ofWord(account),
  };
  if (action === "limit") {
    if (to == null) action = "limit_off";
    else params.to = t("go.suivi.per_day", { n: Number(to) });
  } else if (action === "role") params.role = roleWord(String(to));
  else if (e.why && deletes(e)) {
    action = "hide_why";
    params.why = whyWord(e.why);
  } else if (action === "removal")
    action = d.decision === "remove" ? action : e.why ? "removal_kept_wrong" : "removal_kept";
  else if (action === "sweep" && d.refused && !d.undone) action = "sweep_asks";
  else if (action === "name" && (d.decision === "refuse" || d.decision === "keep")) {
    action = `name_${d.decision}`;
    params.name = e.name ? t("go.suivi.the_name", { name: e.name }) : t("go.suivi.a_name");
  } else if (action === "setting" || action === "threshold") {
    const named = settingWord(d.key, to);
    action = "setting";
    if (named === null) action = "setting_other";
    else params.setting = named;
  }
  return `${actorWord(e)} ${t(`go.suivi.team.${action}`, params)}`;
}

/** « 26 déc. 2026 »: the whole day, for what is kept as a date. */
export const dateWord = (day: string): string =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("fr", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** Under a key: « ajoutée le 26 déc. 2026 · utilisée aujourd’hui ». */
export const keyWord = (k: Key, today: string): string =>
  [
    t("go.suivi.key.when", { day: dateWord(k.added) }),
    k.used && t("go.suivi.key.used", { day: dayWord(k.used, today) }),
  ]
    .filter(Boolean)
    .join(" · ");

/** A line of « dernières entrées »: what let her in and the day, or « refusée », by what. */
export function entryWords(e: TeamEntry, today: string): { name: string; when: string } {
  const day = dayWord(e.day, today);
  if (!e.ok)
    return {
      name: t(e.how === "no_key" ? "go.suivi.entry.stopped" : "go.suivi.entry.refused"),
      when: t(`go.suivi.entry.wrong_${e.how}`, { n: e.n, day }),
    };
  return {
    name: e.how === "password" ? t("go.suivi.entry.password") : (e.key ?? t("go.suivi.entry.gone")),
    when: day,
  };
}
