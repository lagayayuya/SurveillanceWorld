// The site's counters (migrations 021, 036 and 041): POST /api/hit, one anonymous event at a time.
// `map` once per load of the map page once it is shown, with what loaded it (`phone` or
// `computer`, the layout's own test) and one word for where it comes from; `welcome` each
// time the welcome panel shows; a camera's sheet, a département's panel, « + ajouter »,
// « envoyer » without an account: once per page load each. The server adds one to each counter named and keeps nothing
// else; the page sends nothing more (no cookie: `credentials: "omit"`). A browser driven by
// a script (navigator.webdriver: the benches, a crawler that says so) sends nothing, nor
// does the team or a test account (skipHitsIf). Whether that is so is the API's to say, and
// a visit may be shorter than its answer: a device the team has signed in on keeps a mark
// (keepUncounted) and waits for the answer; every other sends at once, and keeps nothing.
// Fire and forget: `keepalive`, no answer awaited, every error swallowed — a count lost is
// better than a page held up.
// Written without the page (no DOM at module scope, the environment passed in), so that
// web/tests/hit.test.ts runs it in Node.
import { PHONE_QUERY } from "./layout.ts";

export type HitEvent = "map" | "welcome" | "sheet" | "add" | "send" | "dep";

// Where a visit comes from: rules/stats.yaml's two lists (tests/test_stats.py checks that
// they agree). A host of SOURCES (its subdomains with it) is said by its name, one of
// SEARCH_ENGINES as `search`, any other as `other`: its name never leaves the device.
export const SOURCES = [
  "mastodon.social",
  "piaille.fr",
  "bsky.app",
  "reddit.com",
  "facebook.com",
  "linkedin.com",
  "openstreetmap.org",
  "github.com",
];
/** AI assistants, one word for all: by the page before, or by the mark in their links. */
export const ASSISTANTS = [
  "chatgpt.com",
  "claude.ai",
  "perplexity.ai",
  "gemini.google.com",
  "copilot.microsoft.com",
  "chat.mistral.ai",
];
export const SEARCH_ENGINES = [
  "google.*",
  "bing.com",
  "duckduckgo.com",
  "qwant.com",
  "ecosia.org",
  "search.brave.com",
  "startpage.com",
  "lilo.org",
  "search.yahoo.com",
];

/** `google.*`: google and a country's or `.com` ending, with or without `www` (not the other
 * services under it: a link in a mail is no search). */
function searches(host: string, engine: string): boolean {
  if (!engine.endsWith(".*")) return host === engine || host.endsWith(`.${engine}`);
  const name = engine.slice(0, -2);
  return new RegExp(`^(www\\.)?${name}\\.((com?\\.)?[a-z]{2}|com)$`).test(host);
}

const isOf = (host: string, sites: string[]) =>
  sites.find((d) => host === d || host.endsWith(`.${d}`));

/** One word for the address the visit comes from: `assistant` (its page, or its mark in
 * `search`, the address's own query), `direct` (none), `search`, a listed site, `other`; null within
 * the site itself. */
export function sourceOf(referrer: string, origin: string, search = ""): string | null {
  if (isOf((new URLSearchParams(search).get("utm_source") ?? "").toLowerCase(), ASSISTANTS))
    return "assistant";
  if (!referrer) return "direct";
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return "other";
  }
  if (url.origin === origin) return null;
  const host = url.hostname.toLowerCase();
  if (isOf(host, ASSISTANTS)) return "assistant";
  const site = isOf(host, SOURCES);
  if (site) return site;
  return SEARCH_ENGINES.some((e) => searches(host, e)) ? "search" : "other";
}

/** What the beacons read of the browser (the real one by default). */
export type HitEnv = {
  /** navigator.webdriver: a browser driven by a script. */
  webdriver: boolean;
  /** document.prerendering (Chromium's prerender): not shown yet, maybe never. */
  prerendering: boolean;
  /** document.visibilityState. */
  visible: () => boolean;
  /** document.addEventListener (visibilitychange, prerenderingchange). */
  listen: (type: string, fn: () => void) => void;
  unlisten: (type: string, fn: () => void) => void;
  /** The request itself. */
  send: (url: string, init: RequestInit) => Promise<unknown>;
  /** The phone's layout (layout.ts). */
  phone: () => boolean;
  /** document.referrer: read here, never sent. */
  referrer: string;
  /** location.origin. */
  origin: string;
  /** location.search, for an assistant's mark: read here, never sent. */
  search: string;
};

function browserEnv(): HitEnv {
  const doc = document as Document & { prerendering?: boolean };
  return {
    webdriver: navigator.webdriver === true,
    prerendering: doc.prerendering === true,
    visible: () => doc.visibilityState === "visible",
    listen: (type, fn) => doc.addEventListener(type, fn),
    unlisten: (type, fn) => doc.removeEventListener(type, fn),
    send: (url, init) => fetch(url, init),
    phone: () => window.matchMedia(PHONE_QUERY).matches,
    referrer: doc.referrer,
    origin: location.origin,
    search: location.search,
  };
}

/** The mark a device of the team keeps while its session is open: nothing of whom. */
const MARK = "lacarte.uncounted";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function keptUncounted(store?: Store): boolean {
  try {
    return (store ?? localStorage).getItem(MARK) === "1";
  } catch {
    return false; // storage refused: no session is kept on it either
  }
}

/** What the API last said (account/session.ts): who is signed in, or a visitor (null). */
export function keepUncounted(signed: { uncounted?: boolean } | null, store?: Store): void {
  try {
    const s = store ?? localStorage;
    if (signed?.uncounted) s.setItem(MARK, "1");
    else s.removeItem(MARK);
  } catch {
    // As above.
  }
}

let skip: (() => Promise<boolean>) | null = null;
let marked: () => boolean = keptUncounted;

/** On a device that keeps the mark, each hit asks first: nothing is sent when `ask` answers
 * true (the team's and test accounts' visits); an `ask` that fails counts the visit. */
export function skipHitsIf(
  ask: (() => Promise<boolean>) | null,
  device: () => boolean = keptUncounted,
): void {
  skip = ask;
  marked = device;
}

/** POST /api/hit {event}, now; nothing under webdriver; never throws. */
export function hit(event: HitEvent, env?: HitEnv, dep?: string): void {
  try {
    const e = env ?? browserEnv();
    if (e.webdriver) return;
    const body =
      event === "map"
        ? {
            event,
            device: e.phone() ? "phone" : "computer",
            source: sourceOf(e.referrer, e.origin, e.search) ?? undefined,
          }
        : { event, dep };
    const post = () => {
      e.send("/api/hit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,
        credentials: "omit",
      }).catch(() => {});
    };
    if (!skip || !marked()) post();
    else
      skip()
        .then((s) => !s && post(), post)
        .catch(() => {});
  } catch {
    // No fetch, a refused request: nothing to say, nothing to retry.
  }
}

const said = new Set<string>();

/** A hit the first time only of this page load (kept in memory, nothing on the device). */
export function hitOnce(event: "sheet" | "add" | "send" | "dep", dep?: string, env?: HitEnv): void {
  const key = dep ? `${event}:${dep}` : event;
  if (said.has(key)) return;
  said.add(key);
  hit(event, env, dep);
}

let itself: string | null = null;

/** The page is about to open camera `id`'s sheet by itself (after an add is sent). */
export function opensItself(id: string): void {
  itself = id;
}

/** A camera's sheet shows: opened, unless the page opened it itself. */
export function sheetOpened(id: string, env?: HitEnv): void {
  if (id === itself) itself = null;
  else hitOnce("sheet", undefined, env);
}

/** A hit, once, when the page is shown (the map's once per load, the welcome's once per
 * showing): now if it is visible, else at its first
 * `visibilitychange` to visible (a tab opened in the background); a prerendered page waits
 * for its activation (`prerenderingchange`, MDN « Document: prerendering property »), and
 * one never shown sends nothing. */
export function hitWhenShown(event: HitEvent, env?: HitEnv): void {
  try {
    const e = env ?? browserEnv();
    if (e.webdriver) return;
    let done = false;
    const now = () => {
      if (done || !e.visible()) return false;
      done = true;
      hit(event, e);
      return true;
    };
    const whenVisible = () => {
      if (now()) return;
      const onChange = () => {
        if (now()) e.unlisten("visibilitychange", onChange);
      };
      e.listen("visibilitychange", onChange);
    };
    if (e.prerendering) {
      const onActive = () => {
        e.unlisten("prerenderingchange", onActive);
        whenVisible();
      };
      e.listen("prerenderingchange", onActive);
    } else whenVisible();
  } catch {
    // As hit(): never in the page's way.
  }
}
