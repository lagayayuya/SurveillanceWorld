// The site without network, on the page's side: what is kept on this device is read here. With a
// network, its tiles alone, where they are of the build of the map online; without one, all of it.
// The program that opens the page itself is sw/sw.js (program.ts); keeping and removing are keep.ts;
// the screens go/horsligne/.
//
// Who keeps nothing pays nothing: no cache is opened without the mark keep.ts leaves, or a program.
import type { AddProtocolAction } from "maplibre-gl";
import { Compression, PMTiles } from "pmtiles";
import { configFrom, type SiteConfig } from "../config.ts";
import { LENT } from "../go/data.ts";
import { liteWithout, spares } from "../lite.ts";
import { ARCHIVES, type Archive, around, type Frame, inside, ZOOMS } from "./cover.ts";
import { hint, hinted } from "./hint.ts";
import { agree, kept, leave, onKept, readShelf, refresh } from "./keep.ts";
import { offline, onNet, PROBE_MS, probe, suspect } from "./net.ts";
import {
  type Kept,
  LIVING,
  NOW,
  names,
  Pack,
  type Plan,
  pathOf,
  SHEETS,
  SHOWN,
  SITE,
  type Unpack,
} from "./pack.ts";
import { canInstall, takeOver } from "./program.ts";
import {
  gone,
  known,
  named,
  type Row,
  renamed,
  type Sheets,
  type Shown,
  without,
} from "./shown.ts";

export {
  keep,
  keepsWith,
  kept,
  onKept,
  remove,
  type Shelf,
  stopKeeping,
  type Wanted,
} from "./keep.ts";
export { offline, onNet, probe, retryNet, watchNet } from "./net.ts";
export { canInstall } from "./program.ts";

type Loader = AddProtocolAction;
let packs: Pack[] = [];
/** Where each of them has cameras (cover.ts around). */
let boxes: Frame[] = [];
let build: string | null = null;
/** The archives' own way (some browsers lack DecompressionStream). */
const reader = new PMTiles("/");
const unpack: Unpack = (data) => reader.decompress(data, Compression.Gzip);

const refit = () => {
  const had = new Map(packs.map((p) => [p.kept.cache, p]));
  packs = kept().kept.map((k) => had.get(k.cache) ?? new Pack(k, unpack));
  boxes = packs.map((p) => around(p.kept.plan.frame));
  relight();
};
const relight = () => liteWithout(offline() && packs.length > 0);

/** What this device keeps, read before the map is made. */
export async function startKept(): Promise<void> {
  onKept(refit);
  onNet(relight);
  if (!hinted()) {
    // The mark can be lost where what it marks is not (seen in WebKit, closed as soon as a commune
    // was kept, on a loaded machine): the program in charge of the page has it looked for.
    if (!canInstall() || !navigator.serviceWorker.controller) return;
    if (!(await names().catch(() => [])).length) return;
    hint(true);
  }
  await readShelf();
}

/** The packs whose tiles are read now: all without network, those of the build online with it. */
const serving = (): Pack[] =>
  offline() ? packs : packs.filter((p) => p.kept.plan.build === build);

/** The map's own description (tiles/meta.json): the server's; the last kept one where it does not
 * answer. Null: neither. */
export async function readMeta<T extends { build_id?: string }>(url: string): Promise<T | null> {
  const fromDevice = async (): Promise<T | null> => {
    for (const p of [...packs].reverse()) {
      const meta = await p.read<T>(url);
      if (meta) return meta;
    }
    return null;
  };
  const asked = (async () => {
    const r = await fetch(url);
    return r.ok ? ((await r.json()) as T) : null;
  })();
  asked.catch(() => {}); // Heard below, or no longer waited for.
  let meta: T | null | undefined;
  if (offline()) meta = await fromDevice();
  if (!meta && packs.length) {
    const mute = new Promise<undefined>((done) => setTimeout(done, PROBE_MS));
    meta = await Promise.race([asked.catch(() => undefined), mute]);
    if (meta === undefined) {
      // Known at once by the banner, the light map and the tiles.
      await probe();
      meta = await fromDevice();
    }
  }
  meta ??= await asked.catch(() => null);
  build = meta?.build_id ?? null;
  return meta;
}

const TILE = /^pmtiles:\/\/(.+?([^/]+)\.pmtiles)(?:\/(\d+)\/(\d+)\/(\d+))?$/;
const isKept = (name: string): name is Archive => (ARCHIVES as string[]).includes(name);
/** The archives the map was told of from the device: their zooms are those kept. */
const described = new Set<string>();

/** The map's tiles: what is kept first, then the network, and nothing asked of it when it is gone. */
export function keptFirst(load: Loader): Loader {
  return async (params, abort) => {
    const m = TILE.exec(params.url);
    if (!m) return load(params, abort);
    const [, url, name, z, x, y] = m;
    const read = async () => {
      if (!isKept(name)) return null;
      for (const p of serving()) {
        const data = await p.tile(name, Number(z), Number(x), Number(y)).catch(() => null);
        if (data) return { data };
      }
      return null;
    };
    if (z === undefined) {
      const json = offline() && isKept(name) ? packs[0]?.kept.plan.archives[name].json : undefined;
      if (json) {
        described.add(params.url);
        return { data: { ...json, tiles: [`pmtiles://${url}/{z}/{x}/{y}`] } } as never;
      }
    } else {
      const here = await read();
      if (here) return here as never;
    }
    if (offline()) throw new TypeError("hors ligne");
    try {
      return await load(params, abort);
    } catch (e) {
      if (!abort.signal.aborted) suspect();
      throw e;
    }
  };
}
/** Those the map must be told again, the network back. */
export function redescribe(): string[] {
  const all = [...described];
  described.clear();
  return all;
}

/** A small file of the site (go/data.ts) as this device keeps it, the last copy made first. */
async function keptFile(url: string): Promise<Response | null> {
  const path = pathOf(url.replace(globalThis.location.origin, ""));
  for (const p of [...packs].reverse()) {
    const file = await p.file(path).catch(() => null);
    if (file) {
      const type = file.headers.get("Content-Type") ?? "";
      return new Response(file.body, { headers: { "Content-Type": type, [LENT]: "1" } });
    }
  }
  return null;
}

/** An answer read to its end; a network that says nothing for PROBE_MS, at its start or on its way,
 * is given up on. */
async function moving(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(), PROBE_MS);
  };
  try {
    wait();
    const r = await fetch(input, { ...init, signal: stop.signal });
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const reader = r.body?.getReader();
    while (reader) {
      wait();
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }
    return new Response(parts.length ? new Blob(parts) : null, r);
  } catch (e) {
    throw e instanceof TypeError ? e : new TypeError(String(e));
  } finally {
    clearTimeout(timer);
  }
}

/** The site's small files (go/data.ts). They are made again at each deploy, the map's build the same:
 * with a network they are the server's, and the device's stand in for one that does not come. */
export const keptFetch: typeof fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (offline()) {
    const file = await keptFile(url);
    if (file) return file;
    throw new TypeError("hors ligne");
  }
  let r: Response | null = null;
  let failed: unknown;
  try {
    // Where something is kept, not the browser's own copy either: it goes by the build's id.
    r = await (packs.length ? moving(input, { cache: "no-cache", ...init }) : fetch(input, init));
  } catch (e) {
    if (e instanceof TypeError) suspect();
    failed = e;
  }
  // A server in need, or a page in place of a file, is no better than none.
  const wrong = !r || r.status >= 500 || (r.ok && !typed(url, r));
  const file = wrong ? await keptFile(url) : null;
  if (file) return file;
  if (r) return r;
  throw failed;
};
const typed = (url: string, r: Response): boolean =>
  !pathOf(url).endsWith(".json") || /json/.test(r.headers.get("Content-Type") ?? "");

/** Where a picture of the site is taken from: its address when it `comes`, or the device. */
const pictures = new Map<string, Promise<string | null>>();
export async function keptPicture(
  url: string,
  comes: () => Promise<boolean>,
): Promise<string | null> {
  if (!packs.length) return (await comes()) ? url : null;
  if (!offline()) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mute = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), PROBE_MS);
    });
    const here = await Promise.race([comes(), mute]);
    clearTimeout(timer);
    if (here) return url;
    if (here === null) suspect();
  }
  let read = pictures.get(url);
  if (!read) {
    read = keptFile(url).then(async (f) => (f ? URL.createObjectURL(await f.blob()) : null));
    pictures.set(url, read);
    // Not kept, or not yet: looked for again the next time.
    void read.then((u) => u ?? pictures.delete(url));
  }
  // Without a network, one the browser may still have.
  return (await read) ?? (offline() && (await comes()) ? url : null);
}

// --- the API's answers, without network ---------------------------------------------------------

const sheets = new WeakMap<Pack, Promise<Sheets | null>>();
const sheetsOf = (p: Pack): Promise<Sheets | null> => {
  let read = sheets.get(p);
  if (!read) {
    read = p.read<Sheets>(SHEETS).catch(() => null);
    sheets.set(p, read);
  }
  return read;
};
/** What the last visit with network, whichever tab it was, says of the copies (shown.ts): the cameras
 * that the site no longer shows, and the names that are others. */
type Since = { off: Set<string>; names: Map<string, string> };
let since: Since & { of: string } = { of: "", off: new Set(), names: new Map() };
async function lately(): Promise<Since> {
  const now = await Promise.all(packs.map((p) => p.read<Shown>(NOW).catch(() => null)));
  const of = packs.map((p, i) => `${p.kept.cache} ${known(now[i])}`).join();
  if (of !== since.of) {
    const next: Since = { off: new Set(), names: new Map() };
    for (const [i, p] of packs.entries())
      if (now[i]) {
        const first = await p.read<Shown>(SHOWN).catch(() => null);
        const mine = Object.keys((await sheetsOf(p))?.cameras ?? {});
        for (const id of gone(first, now[i], mine)) next.off.add(id);
        for (const [id, name] of renamed(first, now[i])) next.names.set(id, name);
      }
    since = { of, ...next };
  }
  return since;
}
/** What a copy says of its commune, less what the site no longer shows, by the names it says. */
async function saidOf(p: Pack): Promise<Sheets | null> {
  const all = await sheetsOf(p);
  if (!all) return null;
  const { off, names } = await lately();
  return named(without(all, off), names);
}
/** A camera of the map's tiles masked, its point and its field, as GET /api/live says one that was
 * taken off; where it was is not known of one beside the commune. */
const masked = (
  id: string,
  sheet: unknown,
  at: [number, number],
): GeoJSON.Feature<GeoJSON.Point> => {
  const said = sheet as { kind?: string; lines?: { position?: { value?: unknown } } } | undefined;
  const place = said?.lines?.position?.value;
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: Array.isArray(place) ? place : at },
    properties: {
      c: id,
      k: said?.kind ?? "unknown",
      added: false,
      moved: false,
      reshaped: false,
      removed: true,
      name: null,
    },
  };
};
const STEPS = ["common", "uncommon", "rare", "very_rare", "unique"];
const PAGE = 8;

/** What the API would say of a kept commune to anyone, as it said it the day it was kept; undefined
 * for any other request (participate/api.ts: it fails, as it would without a network). */
export async function keptAnswer(path: string): Promise<unknown> {
  const { pathname, searchParams: q } = new URL(path, "http://x");
  if (pathname === "/api/camera") {
    const id = q.get("camera") ?? "";
    for (const p of packs) {
      const sheet = (await saidOf(p))?.cameras[id];
      if (sheet) return { ...(sheet as object), kept: p.kept.done.day };
    }
  }
  if (pathname === "/api/area/cameras") {
    const p = packs.find((k) => k.kept.plan.insee === q.get("insee"));
    const list = p && (await saidOf(p))?.list;
    if (list) return listed(list, q.get("kind"), q.get("sort") ?? "recent", Number(q.get("page")));
  }
  if (pathname === "/api/search" && packs.length) return found(q.get("q") ?? "");
  if (pathname === "/api/config") return (await packs.at(-1)?.read(SITE)) ?? undefined;
  if (pathname === "/api/live") {
    const [w, s, e, n] = (q.get("bbox") ?? "").split(",").map(Number);
    const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
    const { off, names } = await lately();
    for (const id of off) {
      const [sheet] = (await Promise.all(packs.map(sheetsOf))).flatMap((x) => x?.cameras[id] ?? []);
      features.push(masked(id, sheet, [(w + e) / 2, (s + n) / 2]));
    }
    for (const p of packs)
      for (const f of (await p.read<GeoJSON.FeatureCollection<GeoJSON.Point>>(LIVING))?.features ??
        []) {
        const [lng, lat] = f.geometry.coordinates;
        const id = f.properties?.c;
        if (!inside([w, s, e, n], lng, lat) || off.has(id)) continue;
        const name = names.get(id);
        features.push(name ? { ...f, properties: { ...f.properties, name } } : f);
      }
    if (packs.length) return { type: "FeatureCollection", features };
  }
  return undefined;
}

const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** The search among what is kept: the communes, and their cameras by name. */
async function found(q: string): Promise<unknown> {
  const typed = folded(q);
  const says = (name: string) => typed.length > 1 && ` ${folded(name)}`.includes(` ${typed}`);
  const communes = packs
    .filter((p) => says(p.kept.plan.name))
    .map(({ kept: { plan } }) => ({
      insee: plan.insee,
      name: plan.name,
      dep: plan.dep,
      dep_name: null,
      population: null,
      cameras: null,
    }));
  const cameras: unknown[] = [];
  for (const p of packs)
    for (const r of (await saidOf(p))?.list.rows ?? [])
      if (says(r.name)) cameras.push({ ...r, commune: p.kept.plan.name });
  const group = (rows: unknown[]) => ({ total: rows.length, rows: rows.slice(0, 20) });
  return {
    q,
    departements: group([]),
    communes: group(communes),
    cameras: group(cameras),
    places: group([]),
  };
}

export function listed(
  list: Sheets["list"],
  kind: string | null,
  sort: string,
  page: number,
): unknown {
  const rows = kind ? list.rows.filter((r) => r.kind === kind) : [...list.rows];
  if (sort === "rare") {
    const rank = (r: Row) => STEPS.indexOf(r.rarity?.step ?? "");
    rows.sort((a, b) => rank(b) - rank(a));
  } else if (sort === "empty") rows.sort((a, b) => a.surveyed.n - b.surveyed.n);
  return {
    ...list,
    kind,
    sort,
    page,
    per_page: PAGE,
    matched: rows.length,
    rows: rows.slice(page * PAGE, (page + 1) * PAGE),
  };
}

/** Whether a camera's dot has its place on the map (go/streetless.ts: one file has all of France's):
 * without a network, where the copies are brought up to date, and nowhere else. */
export const pointKept = ([lng, lat]: [number, number]): boolean =>
  !offline() || boxes.some((box) => inside(box, lng, lat));

/** The kept commune a place is in, and the one that « nothing is kept here » points to. */
export const keptAt = (lng: number, lat: number): Kept | null =>
  packs.find((p) => inside(p.kept.plan.frame, lng, lat))?.kept ?? null;
export function keptNear(lng: number, lat: number): Kept | null {
  const away = ({ kept: { plan } }: Pack) =>
    Math.hypot(
      (plan.frame[0] + plan.frame[2]) / 2 - lng,
      (plan.frame[1] + plan.frame[3]) / 2 - lat,
    );
  return [...packs].sort((a, b) => away(a) - away(b))[0]?.kept ?? null;
}

/** The first zoom the map kept can be drawn at, and the one it opens at. */
const [KEPT_ZOOM] = ZOOMS.basemap;
const OPEN_ZOOM = 13;

type View = { zoom: number; center: [number, number] };
/** Where the map opens without network when its address says nothing: the last commune kept. */
export function startView(): View | null {
  const plan = offline() ? packs.at(-1)?.kept.plan : undefined;
  if (!plan) return null;
  const [w, s, e, n] = plan.frame;
  return { zoom: OPEN_ZOOM, center: [(w + e) / 2, (s + n) / 2] };
}

/** Without network, the commune to go to from a view the device keeps nothing of; null: it keeps
 * this one, or keeps nothing at all. */
export function elsewhere({ zoom, center: [lng, lat] }: View): Plan | null {
  if (!offline()) return null;
  if (zoom >= KEPT_ZOOM && keptAt(lng, lat)) return null;
  return keptNear(lng, lat)?.plan ?? null;
}
/** Whether the view lacks something worth saying, some tile `missing` or not: what is beyond a kept
 * commune's edge, or finer than what is kept of it, is not. */
export function bare(view: View, missing: boolean): boolean {
  if (!packs.length) return missing;
  return (missing || described.size > 0) && elsewhere(view) !== null;
}

/** The site's settings as they were the day the commune was kept; null: ask the site. */
export async function siteWithout(): Promise<SiteConfig | null> {
  const said = offline() ? await keptAnswer("/api/config") : undefined;
  return said === undefined ? null : configFrom(said);
}
/** For participate/api.ts. */
export const api = { offline, kept: keptAnswer, probe, suspect };

// --- the page's life ----------------------------------------------------------------------------

/** How long what is still shown is not asked again under one page. */
const AGREE_MS = 60_000;
/** Once the map is up: what of the copies is still shown, at once and on any network; the program's
 * new version, and what is kept made whole or new again, at the first network that is neither slow
 * nor to be spared. */
export function tendKept(): void {
  // Nothing kept, and a program all the same: one stopped or taken away as its browser closed
  // (Safari brings its registration back, empty).
  if (!hinted() && canInstall() && navigator.serviceWorker.controller) void leave();
  let agreed = 0;
  const agrees = () => {
    if (offline() || !hinted() || Date.now() - agreed < AGREE_MS) return;
    agreed = Date.now();
    void agree();
  };
  agrees();
  let asked = false;
  const tend = () => {
    if (asked || offline() || !hinted()) return;
    asked = true;
    void takeOver();
    void refresh(!spares()).finally(() => {
      asked = false;
    });
  };
  // After the map's own files: nobody waits for it.
  setTimeout(tend, 3000);
  onNet((off) => {
    if (off) return;
    agreed = 0;
    agrees();
    setTimeout(tend, 3000);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !hinted()) return;
    // Another tab may have kept or removed one; and a tab come back to is a visit.
    void readShelf().then(agrees);
  });
}
