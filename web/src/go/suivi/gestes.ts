// What becomes of a gesture of the team page once sent: answered, refused, or without an answer,
// and what is said of each. Pure: no request, no DOM; suivi.ts sends, reads again and says.
// An answer can be lost though the gesture was made: nothing is said of it before the line has
// been read again. A refusal is told in words, never by the server's code.
import { has, t } from "../../i18n";
import type { Account, Entry } from "./api.ts";
import type { Act, Sheet } from "./sheets.ts";

/** After a gesture, the buttons of the row it leaves on screen (its own, or the next one, opened by
 * itself in its place) do nothing this long, ms: a press that was a double one, a finger's or the
 * mouse's, falls on what has just taken the place of what it meant. */
export const REST = 700;
export type Rest = { key: string | null; until: number } | null;
/** Whether a press does nothing: too soon after the gesture (`now`, performance.now()), or the
 * second click of a double one (`clicks`, the event's count; the keyboard's is 0). */
export const resting = (rest: Rest, key: string | null, now: number, clicks = 0): boolean =>
  clicks > 1 || (!!rest && rest.key === key && now < rest.until);

/** The API's refusal (participate/api.ts ApiError), by its shape: this module asks no server. */
const refusal = (e: unknown): { status: number; code: string } | null =>
  e instanceof Error && "status" in e && "code" in e ? (e as never) : null;
/** Offline, connection reset: fetch throws a TypeError. */
const cut = (e: unknown): boolean => e instanceof TypeError;
/** The page gave the request up (suivi.ts PATIENCE, its only reason to): « TimeoutError » by the
 * standard, « AbortError » in WebKit once the request had left. */
const late = (e: unknown): boolean =>
  e instanceof DOMException && ["TimeoutError", "AbortError"].includes(e.name);

/** No answer, or a failing server's: whether the gesture was made is not known. */
export const unanswered = (e: unknown): boolean =>
  late(e) || cut(e) || (refusal(e)?.status ?? 0) >= 500;

/** What a refusal says. `deciding`: of a line of « à trancher », which someone else has just
 * decided whatever the API found missing — but `changed`: it waits still, not as shown. */
export function errorWord(e: unknown, deciding = false): string {
  if (late(e)) return t("go.suivi.error.slow");
  if (cut(e)) return t("go.suivi.error.offline");
  const r = refusal(e);
  if (!r) return t("go.suivi.error.other");
  if (r.status >= 500) return t("go.suivi.error.server");
  if (deciding && [404, 409].includes(r.status) && r.code !== "changed")
    return t("go.suivi.error.meanwhile");
  const key = `go.suivi.error.${r.code}`;
  return has(key) ? t(key) : t("go.suivi.error.other");
}

/** Whether the gesture was made, from what is read after it (`null`: the line, or the account,
 * is no more): the account is as the gesture sets it, or the sheet no longer offers it. */
export function made(a: Act, now: Sheet | null, account?: Account | null): boolean {
  if (!now) return !a.sets;
  if (a.sets) return Object.entries(a.sets).every(([k, v]) => account?.[k as keyof Account] === v);
  const offered = [...now.acts, ...(now.table?.rows ?? []).map((r) => r.act)];
  return !offered.some((x) => x?.id === a.id);
}

/** What tells a gesture's line from another of the same kind, per route of /api/review/: what was
 * sent, against what the line says. */
const SAME: Record<
  string,
  (body: Record<string, unknown>, e: Entry & { type: "team" }) => boolean
> = {
  "suivi/merge": (b, e) => e.camera === b.keep,
  "suivi/removal": (b, e) => e.camera === b.camera,
  "suivi/delete": (b, e) => (b.cameras as string[]).includes(e.camera ?? ""),
  "suivi/settle": (b, e) => e.camera === b.camera,
  "suivi/sweep": (b, e) => e.account === b.account,
  "suivi/limit": (b, e) => e.account === b.account,
  "suivi/name": (b, e) => e.detail.decision === b.decision,
  "suivi/dismiss": (b, e) => e.detail.alert === b.alert && e.detail.subject === b.subject,
};

/** The team's line of a gesture whose answer was lost, to undo it from: the newest of hers that
 * stands, of that kind, on that camera or account. `entries`: the team's lines, newest first. */
export function gestureLine(a: Act, entries: Entry[]): string | null {
  const same = SAME[a.path ?? ""];
  if (!same) return null;
  const body = (a.body ?? {}) as Record<string, unknown>;
  const route = a.path?.split("/")[1];
  const action = route === "delete" ? "hide" : route; // the journal's word (migration 020)
  const found = entries.find(
    (e) => e.type === "team" && e.you && !e.reversed && e.action === action && same(body, e),
  );
  return found?.key ?? null;
}

/** Where the lines of one press are undone: its own, or the team's when it made several. */
export const linesHref = (gestures: string[]): string =>
  gestures.length === 1 ? lineHref(gestures[0]) : "/revue?vue=changements&quoi=team";
/** The address of a gesture's own line, where it is undone (`t26`). */
export const lineHref = (gesture: string): string =>
  `/revue?vue=changements&ligne=${encodeURIComponent(gesture)}`;
