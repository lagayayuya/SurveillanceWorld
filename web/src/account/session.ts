// The account's session in the client (lot « comptes », its contract of 2026-10-09): who
// the API says is signed in (GET /api/me), asked once at start, again after a login or a
// logout; the rest of the page reads it here and listens to its changes. Three answers:
// signed in (200), a visitor (401: no session, or an expired one), unknown (offline, the
// API down or absent: the screens then behave as before accounts, and what is sent waits in
// the queue, which says when it needs a login). The session itself is an HttpOnly cookie
// the page never sees; nothing about the account on the device but its pseudonym while a commune is
// kept there (below), gone with the session (the previous version's
// « Depuis votre visite », a month and two counts, is removed at sign-out: profile/context.ts)
// but, for the team, the mark that its visits are not counted (hit.ts keepUncounted).
import { keepUncounted, keptUncounted } from "../hit.ts";
import { hinted } from "../offline/hint.ts";
import { ApiError, call, isNetworkError } from "../participate/api.ts";

/** GET /api/me. `author` and `reviewer` are the fields the code read before accounts;
 * `pseudonym`, `role`, `since` and `leaderboard` come with them (an older API has none). */
export type Me = {
  author: string;
  pseudonym: string;
  reviewer: boolean;
  role?: "contributor" | "reviewer";
  /** "YYYY-MM": the month the account was made. */
  since: string;
  leaderboard: boolean;
  validation: "review" | "peer" | "live";
  /** Linked to an OpenStreetMap account (OSM lot 1; an older API says nothing: not linked). */
  osm?: boolean;
  /** Has a password (an account made with OpenStreetMap may have none; an older API says
   * nothing: every account had one). */
  password?: boolean;
  /** Publishing to OpenStreetMap in one's name is on, on the write server (OSM lot 2);
   * absent from an older API. */
  publish?: boolean;
  /** The team's or a test account: the site's counters leave its visits out. */
  uncounted?: boolean;
};

export type Session = { state: "unknown" } | { state: "visitor" } | { state: "signed"; me: Me };

let current: Session = { state: "unknown" };
let asking: Promise<Session> | null = null;
const listeners = new Set<(s: Session) => void>();

export const session = (): Session => current;
export const signedIn = (): boolean => current.state === "signed";
/** No session, said by the API (not merely unreachable). */
export const isVisitor = (): boolean => current.state === "visitor";
export const me = (): Me | null => (current.state === "signed" ? current.me : null);

/** The account's name: its pseudonym (an older API says `author`). */
export const pseudonym = (m: Me): string => m.pseudonym ?? m.author;

/** The account square's letters (board 25b: « ju_93 » → « JU »): its first two letters or
 * digits, in capitals. */
export function initials(name: string): string {
  const chars = [...name.normalize("NFC")].filter((c) => /[\p{L}\p{N}]/u.test(c));
  return chars.slice(0, 2).join("").toLocaleUpperCase("fr");
}

/** Told now and at every change; returns a function that stops it. */
export function onSession(listener: (s: Session) => void): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

/** Where a commune is kept (offline/), the pseudonym signed in stays with it, for the visits without
 * network: what is added then is that account's. Nothing else of it; gone with the session, the
 * account, or the last commune kept. */
const NAME = "lacarte.compte";
export function rememberAccount(): void {
  try {
    if (current.state === "signed" && hinted()) localStorage.setItem(NAME, pseudonym(current.me));
    else if (current.state !== "unknown" || !hinted()) localStorage.removeItem(NAME);
  } catch {
    // Blocked storage: nothing is kept either.
  }
}
/** Without an answer: the account last signed in here, as far as the device knows it. */
function remembered(): Session {
  try {
    const name = hinted() ? localStorage.getItem(NAME) : null;
    if (name)
      return {
        state: "signed",
        me: {
          author: name,
          pseudonym: name,
          reviewer: false,
          since: "",
          leaderboard: false,
          validation: "live",
        },
      };
  } catch {
    // As above.
  }
  return { state: "unknown" };
}

function set(s: Session, said = true): void {
  current = s;
  if (said && s.state !== "unknown") keepUncounted(s.state === "signed" ? s.me : null);
  if (said) rememberAccount();
  for (const listener of [...listeners]) listener(s);
}

/** The session once the API has answered the request in flight (the one asked at start),
 * or the one known. */
export const settled = (): Promise<Session> => asking ?? Promise.resolve(current);

/** Whether the visit is one the counters leave out (hit.ts), once who is signed in is known;
 * the API unreachable, as the device was last marked. */
export const uncounted = async (): Promise<boolean> => {
  const s = await settled();
  if (s.state === "unknown") return keptUncounted();
  return s.state === "signed" && s.me.uncounted === true;
};

/** The last request made: an older one says nothing any more. */
let turn = 0;
/** Whether the API answered it, whatever it said. */
let answered = true;

/** Ask the API who is signed in (one request at a time; concurrent callers share it, unless one
 * asks `anew`: a request begun without network may never end). */
export function loadSession(anew = false): Promise<Session> {
  if (asking && !anew) return asking;
  const mine = ++turn;
  let heard = true;
  asking = call<Me | null>("GET", "/api/me")
    .then(
      (m): Session =>
        m && typeof m === "object" && typeof (m.pseudonym ?? m.author) === "string"
          ? { state: "signed", me: m }
          : { state: "unknown" },
      (e): Session => {
        if (e instanceof ApiError && e.status === 401) return { state: "visitor" };
        // The network gone mid-visit changes nothing of who is known to be signed in.
        if (isNetworkError(e)) {
          heard = false;
          return current.state === "signed" ? current : remembered();
        }
        return { state: "unknown" };
      },
    )
    .then((s) => {
      if (mine !== turn) return settled();
      asking = null;
      answered = heard;
      set(s, s.state !== "signed" || s.me.since !== "");
      return s;
    });
  return asking;
}

/** The page's own: asked at once, and again each time the network comes back (offline/net.ts). From
 * the page's first lines: the network may be back before the rest of them has run. */
export function followSession(net: {
  onNet(l: (offline: boolean) => void): unknown;
  offline(): boolean;
  probe(): Promise<void>;
}): void {
  const ask = async (again: boolean) => {
    await loadSession(true);
    if (answered || !again || net.offline()) return;
    // One request lost, the server there all the same: nobody will say that it is back.
    await net.probe();
    if (!net.offline() && !answered) void ask(false);
  };
  net.onNet((off) => {
    if (!off) void ask(true);
  });
  void ask(true);
}

/** What a login gave: signed in, wrong identifiant or password (one answer for every
 * refusal, after the server's delay), offline, or anything else the API said. */
export type LoginResult = "ok" | "credentials" | "offline" | "error";

/** POST /api/session, then who is signed in. */
export async function login(pseudonymInput: string, password: string): Promise<LoginResult> {
  try {
    await call("POST", "/api/session", { pseudonym: pseudonymInput, password });
  } catch (e) {
    if (e instanceof ApiError) return e.status === 401 ? "credentials" : "error";
    return "offline";
  }
  const s = await loadSession();
  return s.state === "signed" ? "ok" : "error";
}

/** DELETE /api/session: the session ends here whatever the API answers (offline, the
 * cookie stays until it expires, but the page no longer acts signed in). */
export async function logout(): Promise<void> {
  try {
    await call("DELETE", "/api/session");
  } catch {
    // Offline or refused: the page forgets the account all the same.
  }
  set({ state: "visitor" });
}
