// Keeping a commune on this device, and what is kept: asked for by a person (the commune's panel,
// the « hors ligne » page), never otherwise. The copy is made beside the one in service, in a cache
// of its own (pack.ts), a few requests at once; it can be stopped, taken up again where it was after
// the tab was closed, and is only used once whole. Kept for more than 30 days, or made from another
// build of the map than the one now online, it is made again at the first good network without
// asking; the old one serves until then.
//
// The cameras are asked for without the session (`credentials: "omit"`): what is kept is what
// anyone reads.
import { Compression, findTile, type PMTiles, zxyToTileId } from "pmtiles";
import { parentCommune } from "../arrondissements.ts";
import { ARCHIVES, type Archive, around, cover, type Frame, ZOOMS } from "./cover.ts";
import { hint, hinted } from "./hint.ts";
import { offline, suspect } from "./net.ts";
import {
  cacheOf,
  erase,
  hasPiece,
  inseeOf,
  json,
  type Kept,
  LIVING,
  NOW,
  names,
  type Plan,
  put,
  SHEETS,
  SHOWN,
  SITE,
  shelves,
  writeDone,
  writePiece,
  writePlan,
  written,
} from "./pack.ts";
import {
  installProgram,
  programServed,
  programThere,
  removeProgram,
  SHELL_BYTES,
  shellKept,
} from "./program.ts";
import { completed, known, type Shown } from "./shown.ts";

/** The most asked in one request, and the longest useless stretch read over rather than ask twice. */
const PIECE_BYTES = 512 * 1024;
const GAP_BYTES = 8 * 1024;
const AT_ONCE = 4;
export const OLD_DAYS = 30;

export type Why = "network" | "room" | "off" | "failed";
export type Job = { insee: string; name: string; read: number; of: number };
export type Shelf = {
  kept: Kept[];
  job: Job | null;
  /** The last one that could not be kept, and why; gone at the next try. */
  failed: { insee: string; name: string; why: Why } | null;
};

/** What the page knows of a commune before it is kept. */
export type Wanted = { insee: string; name: string; dep: string; frame: Frame; bytes: number };

let shelf: Shelf = { kept: [], job: null, failed: null };
const told = new Set<(s: Shelf) => void>();
export const kept = (): Shelf => shelf;
export function onKept(l: (s: Shelf) => void): () => void {
  told.add(l);
  return () => told.delete(l);
}
function say(next: Partial<Shelf>): void {
  shelf = { ...shelf, ...next };
  for (const l of [...told]) l(shelf);
}

export type Host = {
  /** The archive as the map reads it (main.ts's protocol); `anew`: opened again. */
  archive: (name: Archive, anew?: boolean) => PMTiles;
  url: (name: Archive) => string;
  build: () => string;
};
let host: Host | null = null;
export function keepsWith(h: Host): void {
  host = h;
}

class Stop extends Error {
  why: Why | "busy";
  constructor(why: Why | "busy") {
    super(why);
    this.why = why;
  }
}
/** The map changed on the server while it was read: begun again. */
class Changed extends Error {}

// --- the plan -----------------------------------------------------------------------------------

type Found = { key: string; offset: number; length: number };

/** Where the tiles of `frame` are in an archive: its directories read, none of its tiles. */
async function find(
  archive: PMTiles,
  tiles: Iterable<[number, number, number]>,
  signal: AbortSignal,
) {
  const header = await archive.getHeader();
  const found: Found[] = [];
  for (const [z, x, y] of tiles) {
    signal.throwIfAborted();
    const id = zxyToTileId(z, x, y);
    let [offset, length] = [header.rootDirectoryOffset, header.rootDirectoryLength];
    for (let depth = 0; depth < 4; depth++) {
      const directory = await archive.cache.getDirectory(archive.source, offset, length, header);
      const entry = findTile(directory, id);
      if (!entry) break;
      if (entry.runLength > 0) {
        const at = header.tileDataOffset + entry.offset;
        found.push({ key: `${z}/${x}/${y}`, offset: at, length: entry.length });
        break;
      }
      [offset, length] = [header.leafDirectoryOffset + entry.offset, entry.length];
    }
  }
  return { header, found };
}

/** The ranges to ask for: neighbours together, what is between them read and dropped. A tile that
 * several places share is stored once. */
export function piecesOf(archive: Archive, found: Found[], first: number) {
  const pieces: Plan["pieces"] = [];
  const tiles: Plan["archives"][Archive]["tiles"] = {};
  const at = new Map<number, [number, number, number]>();
  for (const f of [...found].sort((a, b) => a.offset - b.offset)) {
    let place = at.get(f.offset);
    if (!place) {
      let last = pieces.at(-1);
      const end = last ? last.from + last.length : 0;
      if (!last || f.offset - end > GAP_BYTES || f.offset + f.length - last.from > PIECE_BYTES) {
        last = { archive, from: f.offset, length: 0, parts: [] };
        pieces.push(last);
      }
      const start = f.offset - last.from;
      const held = last.parts.reduce((n, [, length]) => n + length, 0);
      const part = last.parts.at(-1);
      if (part && part[0] + part[1] === start) part[1] += f.length;
      else last.parts.push([start, f.length]);
      last.length = start + f.length;
      place = [first + pieces.length - 1, held, f.length];
      at.set(f.offset, place);
    }
    tiles[f.key] = place;
  }
  return { pieces, tiles };
}

async function planOf(w: Wanted, h: Host, signal: AbortSignal): Promise<Plan> {
  const build = h.build();
  const archives = {} as Plan["archives"];
  const pieces: Plan["pieces"] = [];
  for (const name of ARCHIVES) {
    const archive = h.archive(name);
    const { header, found } = await find(archive, cover(name, w.frame), signal);
    const cut = piecesOf(name, found, pieces.length);
    pieces.push(...cut.pieces);
    const [zmin, zmax] = ZOOMS[name];
    archives[name] = {
      url: h.url(name),
      etag: header.etag ?? null,
      size: 0,
      json: {
        minzoom: Math.max(zmin, header.minZoom),
        maxzoom: Math.min(zmax, header.maxZoom),
        bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      },
      tiles: cut.tiles,
    };
    // What the archives hold is gzipped (pack.ts reads it so); another kind would be kept unread.
    if (header.tileCompression !== Compression.Gzip && header.tileCompression !== Compression.None)
      throw new Stop("failed");
  }
  const bytes = pieces.reduce((n, p) => n + p.parts.reduce((m, [, length]) => m + length, 0), 0);
  const { insee, name, dep, frame } = w;
  return { v: 1, insee, name, dep, frame, build, bytes, archives, pieces };
}

// --- the downloads -----------------------------------------------------------------------------

/** The small files a commune's screens read (go/data.ts), and those a site may not have. */
const FILES = ["/tiles/meta.json", "/data/jeu/tables.json"];
const MAYBE = ["/data/jeu/places/border.json", "/data/jeu/places/streetless.json"];
const BLASONS = "/data/blasons";

class Absent extends Error {}
/** A server in need (too many requests, « busy », a restart): asked again as a lost request is. */
class Busy extends TypeError {}
/** A whole, plain answer of this site; nothing of an error, a part, a redirect. */
async function whole(url: string, signal: AbortSignal, init: RequestInit = {}): Promise<Response> {
  const r = await fetch(url, { ...init, signal });
  if (r.status === 429 || r.status >= 500) throw new Busy(`${r.status}`);
  if (r.status === 404) throw new Absent();
  if (r.status !== 200 || r.redirected || r.type !== "basic") throw new Stop("failed");
  return r;
}

/** Tried again a little later: one lost request does not lose the commune. */
const LATER_MS = [1000, 4000];
/** Half a megabyte on the slowest network that still moves. */
const PATIENCE_MS = 90_000;

async function patient<T>(signal: AbortSignal, ask: (s: AbortSignal) => Promise<T>): Promise<T> {
  for (let turn = 0; ; turn++) {
    const one = new AbortController();
    const cut = () => one.abort();
    signal.addEventListener("abort", cut);
    const timer = setTimeout(cut, PATIENCE_MS);
    try {
      signal.throwIfAborted();
      return await ask(one.signal);
    } catch (e) {
      const mute = one.signal.aborted && !signal.aborted;
      if (signal.aborted || !(e instanceof TypeError || mute)) throw e;
      if (turn >= LATER_MS.length || offline())
        throw new Stop(e instanceof Busy && !offline() ? "busy" : "network");
      await new Promise((done) => setTimeout(done, LATER_MS[turn]));
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cut);
    }
  }
}

async function readPiece(plan: Plan, i: number, signal: AbortSignal): Promise<Blob> {
  const p = plan.pieces[i];
  const archive = plan.archives[p.archive];
  const r = await fetch(archive.url, {
    // Never through the browser's own cache: it would keep the same bytes twice.
    cache: "no-store",
    headers: { Range: `bytes=${p.from}-${p.from + p.length - 1}` },
    signal,
  });
  if (r.status === 429 || r.status >= 500) throw new Busy(`${r.status}`);
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get("content-range") ?? "");
  if (r.status !== 206 || !range || Number(range[1]) !== p.from) throw new Changed();
  const etag = r.headers.get("etag");
  archive.size ||= Number(range[3]);
  if (Number(range[3]) !== archive.size || (etag && archive.etag && etag !== archive.etag))
    throw new Changed();
  const body = await r.arrayBuffer();
  if (body.byteLength !== p.length) throw new TypeError("cut");
  return new Blob(p.parts.map(([at, n]) => body.slice(at, at + n)));
}

/** Everything the plan names, but what is there already; `read` hears the bytes in. */
async function fill(cache: Cache, plan: Plan, signal: AbortSignal, read: (n: number) => void) {
  const size = (i: number) => plan.pieces[i].parts.reduce((n, [, length]) => n + length, 0);
  let extra = 0;
  let next = 0;
  let over = false;
  const reader = async () => {
    while (next < plan.pieces.length && !over) {
      const i = next++;
      if (!(await hasPiece(cache, i)))
        await writePiece(cache, i, await patient(signal, (one) => readPiece(plan, i, one)));
      read(size(i));
    }
  };
  const file = async (path: string): Promise<Blob> => {
    const [r, body] = await patient(signal, async (one) => {
      const got = await whole(path, one, { cache: "no-cache" });
      return [got, await got.blob()] as const;
    });
    if (path.endsWith(".json")) JSON.parse(await body.text());
    extra += await put(cache, path, body, typeOf(r));
    return body;
  };
  const maybe = (path: string) =>
    file(path).catch((e) => {
      // Some servers give a page for a file they have not (« 200 », not JSON).
      if (!(e instanceof Absent || e instanceof SyntaxError)) throw e;
      return null;
    });
  const small = async () => {
    for (const path of FILES) await file(path);
    await file(`/data/jeu/places/${plan.dep}.json`);
    for (const path of MAYBE) await maybe(path);
    for (const est of ["", "-prudent"])
      await maybe(`/data/jeu/places/${plan.dep}-lanes${est}.json`);
    const all = await maybe(`${BLASONS}/index.json`);
    const there = all && (JSON.parse(await all.text()) as { c?: string[] }).c;
    const code = parentCommune(plan.insee);
    if (there?.includes(code)) await maybe(`${BLASONS}/c/${code}.png`);
  };
  const sheets = async () => {
    const asked = [
      // First: a camera that leaves while the rest comes is then known to have been there.
      [SHOWN, shownAt(plan)],
      [SHEETS, `/api/area/kept?insee=${plan.insee}`],
      [LIVING, `/api/live?bbox=${around(plan.frame)}`],
      [SITE, "/api/config"],
    ];
    for (const [path, url] of asked) {
      const [r, text] = await patient(signal, async (one) => {
        const got = await whole(url, one, { credentials: "omit", cache: "no-store" });
        return [got, await got.text()] as const;
      });
      const body = JSON.parse(text) as { build_id?: string };
      if (path === SHEETS && body.build_id && body.build_id !== plan.build) throw new Changed();
      extra += await put(cache, path, new Blob([text]), typeOf(r));
    }
  };
  // Everyone has stopped before what is there is judged, or erased.
  const jobs = [small(), sheets(), ...Array.from({ length: AT_ONCE }, reader)].map((p) =>
    p.catch((e) => {
      over = true;
      throw e;
    }),
  );
  for (const r of await Promise.allSettled(jobs)) if (r.status === "rejected") throw r.reason;
  return extra;
}
const shownAt = ({ insee, frame }: Plan, was: Shown | null = null): string =>
  `/api/area/shown?insee=${insee}&bbox=${around(frame)}${was ? `&known=${known(was)}` : ""}`;
const typeOf = (r: Response): string => r.headers.get("content-type") ?? "";

/** The build now on the server, asked past every cache. */
async function buildNow(signal?: AbortSignal): Promise<string> {
  const r = await fetch("/tiles/meta.json", { cache: "no-store", signal });
  if (!r.ok) throw new Stop("failed");
  return String(((await r.json()) as { build_id?: string }).build_id);
}

const today = (): string => new Date().toLocaleDateString("sv");
const noRoom = (e: unknown): boolean =>
  e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22);

/** The shell did not come: for want of room, or of a network? No browser says which of a program that
 * would not go in, but each refuses to write as much here (the error that `noRoom` knows). */
async function roomForShell(cache: Cache): Promise<void> {
  const path = "/essai";
  await cache.put(path, new Response(new Uint8Array(SHELL_BYTES)));
  await cache.delete(path);
}

const LOCK = "lacarte.garder";
/** How long a person's press waits for a tidying to end: a few hundredths of a second. Past it,
 * another tab is making a copy. */
const TURN_MS = 5000;
/** In a browser without locks: this tab's own. */
let taken = false;
/** What is kept is made, and tidied, by one at a time on this device, whatever the tabs open: a copy
 * begun has a mark and nothing else yet, and a visit's tidying took it for nothing kept. The browser
 * takes it back from a tab that closes. False: it was taken, `f` was not run. */
async function alone(f: () => Promise<void>, patience = 0): Promise<boolean> {
  if (!navigator.locks) {
    for (const until = Date.now() + patience; taken; await new Promise((ok) => setTimeout(ok, 50)))
      if (Date.now() >= until) return false;
    taken = true;
    try {
      await f();
    } finally {
      taken = false;
    }
    return true;
  }
  const late = new AbortController();
  const timer = patience ? setTimeout(() => late.abort(), patience) : undefined;
  let had = false;
  try {
    await navigator.locks.request(
      LOCK,
      patience ? { signal: late.signal } : { ifAvailable: true },
      async (lock) => {
        clearTimeout(timer);
        if (!lock) return;
        had = true;
        await f();
      },
    );
  } catch (e) {
    if (had || !late.signal.aborted) throw e;
  }
  return had;
}

let stopping: AbortController | null = null;

type Half = { cache: string; plan: Plan };
/** Makes the copy in a new cache, or goes on with the one left halfway. `asked`: by a person, who is
 * told why when it fails; made again by itself, the old copy stays and nothing is said. */
async function make(w: Wanted, half: Half | null, asked: boolean): Promise<void> {
  const h = host;
  if (!h) return;
  const stop = new AbortController();
  stopping = stop;
  const { signal } = stop;
  const job: Job = { insee: w.insee, name: w.name, read: 0, of: w.bytes };
  // The mark before it is told: the account's name is kept with it (session.ts).
  hint(true);
  say({ job, failed: null });
  let name = half?.cache ?? cacheOf(w.insee);
  try {
    const served = await programServed();
    if (served !== "program") throw new Stop(served === null ? "network" : "off");
    const room = await navigator.storage?.estimate?.().catch(() => null);
    const needs = w.bytes * 1.1 + ((await shellKept()) ? 0 : SHELL_BYTES);
    if (room?.quota && room.quota - (room.usage ?? 0) < needs) throw new Stop("room");
    for (let turn = 0; ; turn++) {
      try {
        if ((await buildNow(signal)) !== h.build()) throw new Stop("failed");
        const plan = half?.plan.build === h.build() ? half.plan : await planOf(w, h, signal);
        const cache = await caches.open(name);
        const told = await writePlan(cache, plan);
        const extra = await fill(cache, plan, signal, (n) => {
          job.read += n;
          if (stopping === stop) say({ job: { ...job, of: Math.max(w.bytes, plan.bytes) } });
        });
        if ((await buildNow(signal)) !== plan.build) throw new Changed();
        // The program with it, or what is kept would not open.
        const program = await installProgram(signal);
        if (program === "cut" && !signal.aborted) await roomForShell(cache);
        if (program === "idle") throw new Stop("failed");
        if (program !== "in") throw new Stop(program === "cut" ? "network" : "off");
        signal.throwIfAborted();
        // The archives' sizes, read on the way.
        await writePlan(cache, plan);
        // The mark again: another tab, or the browser, may have taken it since.
        hint(true);
        await writeDone(cache, { day: today(), bytes: plan.bytes + told + extra });
        break;
      } catch (e) {
        if (!(e instanceof Changed) || turn) throw e;
        await erase(name);
        half = null;
        // Their headers and directories read again, past the browser's own copy.
        for (const a of ARCHIVES)
          (h.archive(a, true).source as { mustReload?: boolean }).mustReload = true;
        job.read = 0;
        name = cacheOf(w.insee);
      }
    }
    for (const other of await names())
      if (inseeOf(other) === w.insee && other !== name) await erase(other);
    await readShelf();
    if (asked) void navigator.storage?.persist?.().catch(() => {});
  } catch (e) {
    const why = noRoom(e)
      ? "room"
      : e instanceof Stop
        ? e.why
        : e instanceof TypeError || signal.aborted
          ? "network"
          : "failed";
    // Without network, or the server busy, it is taken up again where it was; otherwise nothing is
    // left of it.
    if ((why !== "network" && why !== "busy") || signal.aborted) await erase(name);
    const said = why === "busy" ? "failed" : why;
    if (asked && !signal.aborted) say({ failed: { insee: w.insee, name: w.name, why: said } });
  } finally {
    if (stopping === stop) stopping = null;
    say({ job: null });
    await tidy();
  }
}

/** Keeps a commune, one at a time. What a closed tab or a lost network left of it is gone on with. */
export async function keep(w: Wanted): Promise<void> {
  if (shelf.job) return;
  say({ job: { insee: w.insee, name: w.name, read: 0, of: w.bytes }, failed: null });
  const mine = await alone(async () => {
    const { half } = await shelves();
    await make(w, half.find((h) => h.plan.insee === w.insee) ?? null, true);
  }, TURN_MS);
  if (!mine) say({ failed: { insee: w.insee, name: w.name, why: "failed" } });
  say({ job: null });
}

/** Stops the copy being made, and leaves nothing of it. */
export function stopKeeping(): void {
  stopping?.abort();
}

/** Takes a commune out of this device: its whole cache. */
export async function remove(insee: string): Promise<void> {
  if (shelf.job?.insee === insee) stopKeeping();
  for (const name of await names()) if (inseeOf(name) === insee) await erase(name);
  await readShelf();
  await alone(tidy, TURN_MS);
}

/** A program left with no mark that anything is kept (index.ts tendKept) goes too. */
export const leave = (): Promise<boolean> =>
  alone(async () => {
    if (!hinted()) await removeProgram();
  });

/** With nothing kept any more, the program and the shell leave too: at once with the network, else
 * at the next visit that has it (the page open needs it until then). Under `alone`: with a copy
 * being made, there is something. */
async function tidy(): Promise<void> {
  if (shelf.kept.length || (await names()).length) return;
  if (offline()) return;
  hint(false);
  // Told again: the account's name stays on the device no longer than a commune does (session.ts).
  say({});
  await removeProgram();
}

export async function readShelf(): Promise<Kept[]> {
  try {
    const { whole } = await shelves();
    say({ kept: whole });
  } catch {
    say({ kept: [] });
  }
  return shelf.kept;
}

/** At each visit with network, whatever the network: which cameras of what is kept the site still
 * shows (shown.ts). A few hundred bytes when nothing changed; no answer, nothing changes. */
export async function agree(): Promise<void> {
  for (const { cache: name, plan } of shelf.kept) {
    try {
      if (!(await names()).includes(name)) continue;
      const cache = await caches.open(name);
      const was = (await json<Shown>(cache, NOW)) ?? (await json<Shown>(cache, SHOWN));
      const r = await fetch(shownAt(plan, was), { credentials: "omit", cache: "no-store" });
      const now = r.ok ? completed(await r.json(), was) : null;
      if (now && (!was || known(now) !== known(was))) await written(cache, NOW, now);
    } catch (e) {
      if (e instanceof TypeError) return suspect();
    }
  }
}

const days = (day: string): number => (Date.now() - Date.parse(day)) / 86_400_000;
const asWanted = ({ insee, name, dep, frame, bytes }: Plan): Wanted => ({
  insee,
  name,
  dep,
  frame,
  bytes,
});

/** At a visit with network: what the stopping version left, what was cut short, what is old.
 * Nothing of it while a copy is being made, here or in another tab: its end tidies too. */
export async function refresh(good: boolean): Promise<void> {
  const served = await programServed();
  if (served === "stop") {
    // Stopped by the site (deploy/offline.sh): nothing stays, whatever the program could erase.
    await alone(async () => {
      for (const name of await names()) await erase(name);
      await readShelf();
      await tidy();
    });
    return;
  }
  // Neither the program nor its stop is no word of the site's: what is kept stays.
  if (served !== "program") return;
  let all: Kept[] = [];
  let half: Half[] = [];
  await alone(async () => {
    const found = await shelves();
    for (const name of found.stale) await erase(name);
    ({ whole: all, half } = found);
    if (!all.length && !half.length) await tidy();
  });
  // Either gone, what is kept would not open: put back.
  if (all.length && !((await shellKept()) && (await programThere()))) await installProgram();
  if (!good) return;
  for (const h of half)
    await alone(async () => {
      // Another tab may have finished it meanwhile.
      const still = (await shelves()).half.find((now) => now.cache === h.cache);
      if (still) await make(asWanted(h.plan), still, false);
    });
  for (const k of all) {
    if (k.plan.build === host?.build() && days(k.done.day) <= OLD_DAYS) continue;
    if (half.some((h) => h.plan.insee === k.plan.insee)) continue;
    await alone(() => make(asWanted(k.plan), null, false));
  }
}
