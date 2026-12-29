// A commune kept on this device, in a cache of its own: the plan (what it holds and where), its
// tiles in pieces as they were downloaded, its small files, its cameras' sheets, and the mark that
// all is there, written last. Without the mark it is being made, or was left halfway: it serves
// nothing. Read by the page alone (index.ts); made by keep.ts.
import { type Archive, covers, type Frame } from "./cover.ts";

export const PREFIX = "horsligne-";
const PLAN = "/plan";
const DONE = "/fini";
export const SHEETS = "/cameras";
export const LIVING = "/vivant";
export const SITE = "/site";
/** The cameras shown when it was made, and at the last visit with network (shown.ts). */
export const SHOWN = "/montrees";
export const NOW = "/montrees-depuis";
const piece = (i: number) => `/tuiles/${i}`;

/** Where a tile is: its piece, its first byte there, its length. */
type Place = [piece: number, at: number, length: number];
export type Plan = {
  v: 1;
  insee: string;
  name: string;
  dep: string;
  frame: Frame;
  build: string;
  /** The bytes of its tiles. */
  bytes: number;
  archives: Record<
    Archive,
    {
      url: string;
      /** The archive it was read from: another print or size, another archive. */
      etag: string | null;
      size: number;
      json: { minzoom: number; maxzoom: number; bounds: Frame };
      tiles: Record<string, Place>;
    }
  >;
  /** What to ask for: a range of an archive, and the parts of it that are kept, end to end. */
  pieces: { archive: Archive; from: number; length: number; parts: [at: number, n: number][] }[];
};
export type Done = { day: string; bytes: number };
export type Kept = { cache: string; plan: Plan; done: Done };

/** A cache holds what it is given as it is: texts are compressed first, where the browser can (six
 * times less room for a city's sheets). */
const SMALL = "x-serre";
const through = (body: Blob, by: GenericTransformStream): Promise<Blob> =>
  new Response(body.stream().pipeThrough(by as ReadableWritablePair)).blob();

/** Puts `body` in the cache; the bytes it takes there. */
export async function put(cache: Cache, path: string, body: Blob, type: string): Promise<number> {
  const headers: Record<string, string> = { "Content-Type": type };
  const text = /json/.test(type) && typeof CompressionStream === "function";
  const kept = text ? await through(body, new CompressionStream("gzip")) : body;
  if (text) headers[SMALL] = "gzip";
  await cache.put(path, new Response(kept, { headers }));
  return kept.size;
}

/** What was put there, as it was given. */
export async function take(cache: Cache, path: string): Promise<Response | null> {
  const r = await cache.match(path);
  if (!r?.headers.has(SMALL)) return r ?? null;
  const body = await through(await r.blob(), new DecompressionStream("gzip"));
  return new Response(body, { headers: { "Content-Type": r.headers.get("Content-Type") ?? "" } });
}

export const json = async <T>(cache: Cache, path: string): Promise<T | null> =>
  ((await (await take(cache, path))?.json()) as T) ?? null;
const JSON_TYPE = "application/json";
export const written = (cache: Cache, path: string, x: unknown): Promise<number> =>
  put(cache, path, new Blob([JSON.stringify(x)]), JSON_TYPE);
export const pathOf = (url: string): string => url.split("?")[0];

export const cacheOf = (insee: string): string =>
  `${PREFIX}${insee}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
export const names = async (): Promise<string[]> =>
  (await caches.keys()).filter((name) => name.startsWith(PREFIX));
export const inseeOf = (name: string): string => name.split("-")[1];

/** Takes a cache out of the device, each thing in it first: Chromium gives the room back of a cache
 * only once no page holds it any more, of what was in it at once. */
export async function erase(name: string): Promise<void> {
  const cache = await caches.open(name);
  // The mark first: cut short, what is left is not a copy that serves.
  await cache.delete(DONE);
  for (const q of await cache.keys()) await cache.delete(q);
  await caches.delete(name);
}

export type Shelves = {
  /** Every commune whose copy is whole, the last made. */
  whole: Kept[];
  /** The copies left halfway. */
  half: { cache: string; plan: Plan }[];
  /** What serves no more: an older copy whose place was taken, a cache without a plan. */
  stale: string[];
};
export async function shelves(): Promise<Shelves> {
  const whole = new Map<string, Kept>();
  const half: Shelves["half"] = [];
  const stale: string[] = [];
  for (const name of await names()) {
    const cache = await caches.open(name);
    const plan = await json<Plan>(cache, PLAN);
    const done = await json<Done>(cache, DONE);
    if (plan?.v !== 1) stale.push(name);
    else if (!done) half.push({ cache: name, plan });
    else {
      const before = whole.get(plan.insee);
      if (before) stale.push(before.cache);
      whole.set(plan.insee, { cache: name, plan, done });
    }
  }
  return { whole: [...whole.values()], half, stale };
}

export const writePlan = (cache: Cache, plan: Plan): Promise<number> => written(cache, PLAN, plan);
export const writeDone = (cache: Cache, done: Done): Promise<number> => written(cache, DONE, done);
export const hasPiece = async (cache: Cache, i: number): Promise<boolean> =>
  Boolean(await cache.match(piece(i)));
export const writePiece = async (cache: Cache, i: number, body: Blob): Promise<void> =>
  cache.put(piece(i), new Response(body));

const GZIP = 0x1f8b;
/** A tile as MapLibre reads it: the archives hold them gzipped. */
export type Unpack = (data: ArrayBuffer) => Promise<ArrayBuffer>;

export class Pack {
  private cache: Promise<Cache>;
  private pieces = new Map<number, Promise<Blob | null>>();
  readonly kept: Kept;
  private unpack: Unpack;
  constructor(kept: Kept, unpack: Unpack) {
    this.kept = kept;
    this.unpack = unpack;
    this.cache = caches.open(kept.cache);
  }

  /** A tile kept here: its bytes, none where the archive has nothing (a street-less field, the
   * sea); null when it is not one of those kept, or its cache is gone since. */
  async tile(archive: Archive, z: number, x: number, y: number): Promise<ArrayBuffer | null> {
    const { plan } = this.kept;
    const place = plan.archives[archive]?.tiles[`${z}/${x}/${y}`];
    if (!place) return covers(archive, plan.frame, z, x, y) ? new ArrayBuffer(0) : null;
    const [i, at, length] = place;
    let read = this.pieces.get(i);
    if (!read) {
      read = this.cache.then(async (c) => (await (await c.match(piece(i)))?.blob()) ?? null);
      this.pieces.set(i, read);
      // The last ones only: a blob is a handle on the disk, but some browsers hold its bytes.
      if (this.pieces.size > 24) this.pieces.delete(this.pieces.keys().next().value as number);
    }
    const data = await (await read)?.slice(at, at + length).arrayBuffer();
    if (data?.byteLength !== length) {
      this.pieces.delete(i);
      return null;
    }
    return new DataView(data).getUint16(0) === GZIP ? this.unpack(data) : data;
  }

  async file(path: string): Promise<Response | null> {
    return take(await this.cache, pathOf(path));
  }
  async read<T>(path: string): Promise<T | null> {
    return json<T>(await this.cache, path);
  }
}
