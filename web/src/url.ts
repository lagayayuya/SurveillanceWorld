import { inside, outside, turn } from "./go/paths.ts";
import { SITE_INDEX } from "./index-flag.ts";

// View state beyond the map position (which MapLibre keeps in the hash): the reach estimate
// and the filters live in the query string, so that a link reproduces what is shown.
// While the register is open over the map (registre/hote.ts), the page's address is the
// register's (/registre/…, its own query and section): the map then reads and writes its own
// address aside, and gets it back when the register closes.
// A place, a camera and a page of text have a path of their own in the bar (go/paths.ts): it is
// turned into « / » and its parameters where the address is read here, and back where it is written.
// Everything between speaks of parameters alone.

/** The map's address while the register holds the page's, else null. */
let aside: URL | null = null;
/** The map's address as last written on the page: where a step back onto the register finds it. */
let last = "";

/** The page's own address, as the map reads it. */
function shown(): { search: string; hash: string; pathname: string } {
  const { pathname, search, hash } = window.location;
  return { ...inside({ pathname, search }), hash };
}
const written = ({ pathname, search, hash } = shown()): string => `${pathname}${search}${hash}`;
last = written();

// Safari refuses more than 100 writes of the address in 10 s, by an exception. The map's moves
// write at most one every WRITE_MS, the last always; a refused one is written later. The map and
// its screens read the address here meanwhile, and what follows a write always goes on.
const WRITE_MS = 400;
const AGAIN_MS = 1000;
/** What the page's address is still to be, for as long as it stays the one it was then (a step
 * back leaves it behind). */
let due: { url: string; over: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The map's last write. */
let wrote = Number.NEGATIVE_INFINITY;

function put(address: string, state: unknown, push = false): void {
  clearTimeout(timer);
  const url = turn(address, outside);
  try {
    if (push) window.history.pushState(state, "", url);
    else window.history.replaceState(state, "", url);
    due = null;
  } catch {
    due = { url, over: window.location.href };
    timer = setTimeout(settle, AGAIN_MS);
  }
}

/** What is still to be written, now. */
function settle(): void {
  here();
  if (!due) return;
  wrote = performance.now();
  put(due.url, window.history.state);
}

/** Where the map reads its state: its address aside, or the page's (what it is still to be). */
function here(): { search: string; hash: string; pathname: string } {
  if (due && due.over !== window.location.href) due = null;
  if (aside) return aside;
  if (!due) return shown();
  const { pathname, search, hash } = new URL(due.url, window.location.href);
  return { ...inside({ pathname, search }), hash };
}

/** The register opens over the map: the map keeps `address` (a path, its query and hash) as its
 * own from now on, and stops writing the page's. */
export function setAside(address: string): void {
  settle();
  due = null;
  aside = new URL(address, window.location.origin);
}

/** The register has closed: the map's address, to show again, and the map writes the page's. */
export function takeBack(): string {
  const a = aside;
  aside = null;
  last = a ? `${a.pathname}${a.search}${a.hash}` : "/";
  return last;
}

/** The register holds the page's address. */
export const isAside = (): boolean => aside !== null;

/** The map's address as last shown on the page (a step back onto the register keeps it aside). */
export const lastMapAddress = (): string => last;

/** The map's own address (the page's, or the one kept aside while the register is open). */
export function mapAddress(): string {
  const a = here();
  return `${a.pathname}${a.search}${a.hash}`;
}

// The register's paths: the page opened at one shows the map behind it, at its last address
// (?carte=, an older link's) or at its start.
// A commune's page shows the commune on the map (as « ← Carte » did, plan B1.3); its drone view
// frames the commune itself (registre/vues/carte.ts), so the map is not asked for the area: no
// area index to fetch (tiles/areas.json, 920 kB), no framing of its own seconds later, no area's
// sheet under the view (register v2.4).
export function mapAtStart(pathname: string, search: string): string {
  const carte = new URLSearchParams(search).get("carte");
  if (carte && /^[?#]/.test(carte) && !/[\s<>"]/.test(carte)) return `/${carte}`;
  const insee = /^\/registre\/commune\/(\d[\dAB]\d{3})(\/|$)/.exec(pathname)?.[1];
  return insee && !/^\/registre\/commune\/[^/]+\/carte\/?$/.test(pathname)
    ? `/?insee=${insee}`
    : "/";
}
// Without the index (index-flag.ts) a register path is unknown: the map at « / », the address
// replaced (public/carte-chargement.js has done it already on the map's page).
if (/^\/registre(\/|$)/.test(window.location.pathname)) {
  if (SITE_INDEX) setAside(mapAtStart(window.location.pathname, window.location.search));
  else window.history.replaceState(null, "", "/");
  last = "/";
}

export function readParam(name: string): string | null {
  return new URLSearchParams(here().search).get(name);
}

/** A query as the map's links write it: a name without its « = » when it has no value, commas as
 * they are. */
export const plain = (q: URLSearchParams): string =>
  q
    .toString()
    .replace(/=(?=&|$)/g, "")
    .replace(/%2C/gi, ",");

/** Set (or remove, with null) query parameters, keeping the hash and without a reload. */
export function writeParams(params: Record<string, string | null>): void {
  const q = new URLSearchParams(here().search);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === "") q.delete(k);
    else q.set(k, v);
  }
  // As the router writes it: « ?filtres », « qui=pro,pri ».
  const search = plain(q);
  if (aside) {
    aside.search = search;
    return;
  }
  const { pathname, hash } = here();
  last = `${pathname}${search ? `?${search}` : ""}${hash}`;
  put(last, window.history.state);
}

/** The state of the page's current step replaced. */
export function writeState(state: unknown): void {
  settle();
  put(due?.url ?? written(), state);
}

/** The place's name has just been read (go/data.ts): the bar says it, the step stays the same. */
export function putRight(): void {
  if (aside || !/^\/(commune|departement)\//.test(window.location.pathname)) return;
  const now = written();
  if (
    turn(now, outside) !==
    `${window.location.pathname}${window.location.search}${window.location.hash}`
  )
    put(due?.url ?? now, window.history.state);
}

/** The map's address set as a whole (the router, go/router.ts): a step pushed or the current one
 * replaced, with its history state. */
export function writeAddress(url: string, state: unknown, push: boolean): void {
  // The step left keeps the map's last place.
  if (push) settle();
  put(url, { ...(state as object | null), arrival }, push);
  last = url;
}

/** Which arrival on the map this step of the history belongs to: the page's opening, or a link
 * followed since (onArrival). */
let arrival = 0;
let known = false;
/** The page was here before (loaded again, come back to from another site, a tab restored): the step
 * has a state of ours, that a link opened has not. */
export const resumed = (): boolean => known;

/** A link to this screen elsewhere on the map changes the end of the address alone: the browser
 * loads nothing, it adds a step (without a state) and says so (`hashchange`). `go` shows that place,
 * and the one before when the reader steps back over the link. Every other step (a screen opened,
 * closed, Back) stays in its arrival and leaves the map where it is. */
export function onArrival(go: () => void): void {
  const mark = () => writeState({ ...window.history.state, arrival });
  known = window.history.state?.arrival !== undefined;
  arrival = window.history.state?.arrival ?? 0;
  mark();
  window.addEventListener("hashchange", () => {
    if (aside || /^\/registre(\/|$)/.test(window.location.pathname)) return;
    const step = window.history.state;
    const at = step ? (step.arrival ?? arrival) : Date.now();
    if (at === arrival) return;
    arrival = at;
    mark();
    last = written();
    go();
  });
}

/** Map position from the hash, in MapLibre's form #zoom/lat/lng. */
export function readHash(): { zoom: number; center: [number, number] } | null {
  const parts = here().hash.slice(1).split("/").map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((v) => Number.isNaN(v))) return null;
  return { zoom: parts[0], center: [parts[2], parts[1]] };
}

export const hashOf = (zoom: number, lat: number, lng: number): string =>
  `#${zoom.toFixed(2)}/${lat.toFixed(5)}/${lng.toFixed(5)}`;

/** Write the map position into the hash, keeping the query string, without a history entry. */
export function writeHash(zoom: number, lat: number, lng: number): void {
  const hash = hashOf(zoom, lat, lng);
  if (aside) {
    aside.hash = hash;
    return;
  }
  const { pathname, search } = here();
  last = `${pathname}${search}${hash}`;
  const rest = wrote + WRITE_MS - performance.now();
  if (rest > 0 && !due) {
    clearTimeout(timer);
    timer = setTimeout(settle, rest);
  }
  due = { url: last, over: window.location.href };
  if (rest <= 0) settle();
}
