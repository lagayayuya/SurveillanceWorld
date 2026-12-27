// Where a return from OpenStreetMap lands and the line it says (go/connexion/land.ts reads the
// return; this is its pure part, run by web/tests/go-connexion.test.ts).
import type { Outcome, Why } from "../../account/back.ts";

/** A line said where the person lands: its catalogue key, on the warning's side when what was
 * asked did not go through (role alert), and the server's reason (shown under ?debug=1). */
export type Notice = {
  key: string;
  params?: Record<string, string>;
  warn: boolean;
  why: Why | null;
};

/** A line that goes away by itself: it says what the page shows already (one is signed in, the
 * account is made). What did not go through stays, and what changes for later. */
export const leaves = (n: Notice): boolean =>
  !n.warn && n.key !== "account.osm.outcome.write_on" && n.key !== "go.reglages.deleted";

/** The outcomes that did not go through. */
const WARN: Outcome[] = [
  "link_taken",
  "link_other",
  "failed",
  "denied",
  "write_failed",
  "write_other",
  "signups_closed",
];

/** What went through on OpenStreetMap, and holds only in a session. */
const THROUGH: Outcome[] = ["signed", "linked", "write_on"];

/** The line an outcome says: signed out, a failed sign-in says the sign-in's words; a first
 * sign-in while sign-ups are closed says that no account was made. */
export function noticeOf(outcome: Outcome, signed: boolean, why: Why | null): Notice {
  const warn = WARN.includes(outcome);
  const key =
    outcome === "failed" && !signed
      ? "account.osm.signin_failed"
      : outcome === "signups_closed"
        ? "account.signup.closed"
        : `account.osm.outcome.${outcome}`;
  return { key, warn, why: warn ? why : null };
}

/** Where a return lands, once the session is known:
 * - nothing: no return; or back signed in to the camera whose sheet asked (`?cam=`);
 * - account: the account's page (its line, if any);
 * - signin: the sign-in window (its line, or the password form);
 * - pseudonym: a first sign-in's pseudonym. */
export type Landing =
  | { to: "nothing" }
  | { to: "account"; notice: Notice | null }
  | { to: "signin"; notice: Notice | null; password: boolean }
  | { to: "pseudonym" };
export function landingOf(
  back: { outcome: Outcome | null; why: Why | null; password: boolean },
  session: "unknown" | "visitor" | "signed",
  toCamera: boolean,
): Landing {
  const signed = session === "signed";
  if (!back.outcome && !back.password) return { to: "nothing" };
  if (!back.outcome)
    return signed
      ? { to: "account", notice: null }
      : { to: "signin", notice: null, password: true };
  if (back.outcome === "signup")
    return signed ? { to: "account", notice: null } : { to: "pseudonym" };
  if (toCamera && signed) return { to: "nothing" };
  // Through on OpenStreetMap and no session: the browser refused the cookie, or nobody answers.
  const lost = !signed && THROUGH.includes(back.outcome);
  const notice: Notice = lost
    ? {
        key: session === "visitor" ? "account.osm.not_kept" : "account.osm.signin_failed",
        warn: true,
        why: null,
      }
    : noticeOf(back.outcome, signed, back.why);
  return signed ? { to: "account", notice } : { to: "signin", notice, password: false };
}

/** « ↻ un autre »: another pseudonym than `base`, as the API makes one when its suggestion is
 * taken (`_2`, `_3`… appended, cut to 32). */
export function another(base: string, n: number): string {
  const root = base.replace(/_\d+$/, "");
  const tail = `_${n}`;
  return root.slice(0, 32 - tail.length) + tail;
}
