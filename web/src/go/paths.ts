// The site's addresses. A place, a camera and a page of text each have a path of their own
// (`/commune/villeurbanne-69266`, `/departement/rhone-69`, `/camera/n123`, `/projet`, `/sources`…),
// which the reader sees, shares, and an engine lists; everything else stays a query on « / ». Inside
// the page nothing changes: the router and the map read parameters (`?insee=69266`), and url.ts turns
// one form into the other where the browser's address is read and written. The old addresses
// (`?insee=`, `?dep=`, `?cam=`, `?page=`, `?projet`) open the same screens for ever.
//
// The code decides: the name before it is written for the reader, never read, and put right in the bar
// once it is known (the panels' files say it, go/data.ts). One rule with the pages' generator
// (pipeline/lacarte_pages/places.py); both are held to tests/fixtures/place-names.json.
// Pure: tests/go-paths.test.ts.
import { shortPlace } from "../arrondissements.ts";

/** The pages of text: their address, and the parameter that opens them. */
export const TEXTS: Readonly<Record<string, readonly [string, string]>> = {
  "/projet": ["projet", ""],
  "/vos-donnees": ["page", "confidentialite"],
  "/mentions-legales": ["page", "mentions-legales"],
  "/conditions": ["page", "conditions"],
  "/sources": ["page", "sources"],
};

const COMMUNE = /^\/commune\/(?:[^/]*-)?(\d{5}|2[AB]\d{3})\/?$/;
const DEPARTEMENT = /^\/departement\/(?:[^/]*-)?(\d{2,3}|2[AB])\/?$/;
const CAMERA = /^\/camera\/([^/]+?)\/?$/;

/** Every parameter that opens a screen: with one of them more, an address is no place's any more. */
const SCREENS =
  "cam insee dep page projet compte badge accueil horsligne garder q classement profil ajouter filtres".split(
    " ",
  );

/** « Saint-Étienne-du-Grès » is `saint-etienne-du-gres`. */
export const slug = (name: string): string =>
  name
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const names = new Map<string, string>();
/** The communes under LEAST cameras: the generator writes them no page (lacarte_pages/facts.py). */
const small = new Set<string>();
const LEAST = 5;
/** The names of places (code, name, its cameras), as they are read. */
export function learn(
  read: Iterable<readonly [code: string, name: string | null, cameras?: number | null]>,
): void {
  for (const [code, name, cameras] of read) {
    if (name) names.set(code, shortPlace(name));
    if (typeof cameras === "number" && cameras < LEAST) small.add(code);
  }
}
/** A commune without a page of its own, once its figures are read. */
export const isSmall = (code: string): boolean => small.has(code);
/** A place's name, once read. */
export const nameOf = (code: string): string | null => names.get(code) ?? null;
const named = (code: string): string => {
  const s = slug(names.get(code) ?? "");
  return s ? `${s}-${code}` : code;
};

const decoded = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** The screen's parameter a path stands for; null for a path that is none of ours. */
export function screenOf(path: string): readonly [string, string] | null {
  const commune = COMMUNE.exec(path)?.[1];
  if (commune) return ["insee", commune];
  const dep = DEPARTEMENT.exec(path)?.[1];
  if (dep) return ["dep", dep];
  const cam = CAMERA.exec(path)?.[1];
  const id = cam ? decoded(cam) : null;
  if (id) return ["cam", id];
  return TEXTS[path.replace(/(.)\/$/, "$1")] ?? null;
}

type Address = { pathname: string; search: string };

/** The address as the page reads it: a path of ours becomes « / » and its parameter. */
export function inside({ pathname, search }: Address): Address {
  const screen = screenOf(pathname);
  if (!screen) return { pathname, search };
  const [key, value] = screen;
  const given = search.replace(/^\?/, "");
  // Its parameter first, whatever the query says of it: the path decides.
  const rest = given
    .split("&")
    .filter((p) => p && p.split("=")[0] !== key)
    .join("&");
  const own = `${key}${value ? `=${encodeURIComponent(value)}` : ""}`;
  return { pathname: "/", search: `?${own}${rest ? `&${rest}` : ""}` };
}

/** The address as the bar shows it: one screen that has a path of its own takes it, what is left of
 * the query (the filters, a tab, the estimate) stays behind it. */
export function outside({ pathname, search }: Address): Address {
  const read = inside({ pathname, search });
  if (read.pathname !== "/") return read;
  const q = new URLSearchParams(read.search);
  const open = SCREENS.filter((k) => q.has(k));
  if (open.length !== 1) return read;
  const [key] = open;
  const value = q.get(key) ?? "";
  let path: string | null = null;
  if (key === "insee") path = `/commune/${named(value)}`;
  else if (key === "dep") path = `/departement/${named(value)}`;
  else if (key === "cam") path = `/camera/${encodeURIComponent(value)}`;
  else path = Object.keys(TEXTS).find((p) => TEXTS[p][0] === key && TEXTS[p][1] === value) ?? null;
  const back = path && screenOf(path);
  // A value that would not be read back as itself stays in the query.
  if (!path || !back || back[0] !== key || back[1] !== value) return read;
  const rest = read.search
    .slice(1)
    .split("&")
    .filter((p) => p.split("=")[0] !== key)
    .join("&");
  return { pathname: path, search: rest ? `?${rest}` : "" };
}

/** The one address of what is open, for a link given to someone and for the page's own: no filter,
 * no tab, no place of the map. « / » for what has none. */
export function reference(address: Address): string {
  const { pathname } = outside(address);
  return screenOf(pathname) ? pathname : "/";
}

/** An address written whole (path, query, place), turned to one form or the other. */
export function turn(url: string, form: (a: Address) => Address): string {
  const h = url.indexOf("#");
  const hash = h < 0 ? "" : url.slice(h);
  const before = h < 0 ? url : url.slice(0, h);
  const q = before.indexOf("?");
  const a = form({
    pathname: q < 0 ? before : before.slice(0, q),
    search: q < 0 ? "" : before.slice(q),
  });
  return `${a.pathname}${a.search}${hash}`;
}
