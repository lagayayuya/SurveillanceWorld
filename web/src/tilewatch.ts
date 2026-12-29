// The map's tiles that do not come (no network, the site busy): asked for again by themselves, and
// said over the map with « réessayer » while they still miss (the shell's « map-lost »). Until
// 2026-12-22 the map stayed white without a word.
//
// The small files the map draws from (go/data.ts: the country from afar, the cameras without a street,
// those a filter keeps) go by the same clock and the same words (`need`).
//
// Without network (offline/net.ts) nothing is asked again before it is back: the map says at once
// what it cannot show, unless the device keeps the place (`without`, main.ts).
//
// Wraps the loader MapLibre calls (main.ts): a tile dropped because it is no longer needed is not
// a failure, nor is a tile fetched ahead (prefetch.ts), which nobody waits for.
import type { AddProtocolAction, Map as MlMap } from "maplibre-gl";
import { offline, onNet } from "./offline/net.ts";

type Loader = AddProtocolAction;

/** Before a first failure is asked for again, in ms: nothing is said of a mere hiccup. */
export const FIRST_RETRY_MS = 1200;
/** Then, as long as something misses, after this long, twice as long each time, a minute at most: ten
 * minutes without an answer asked 76 times for each file, of a server that may be the one in need. */
export const RETRY_MS = 8000;
const LONGEST_MS = 60_000;
const after = (tries: number): number =>
  tries ? Math.min(RETRY_MS * 2 ** (tries - 1), LONGEST_MS) : FIRST_RETRY_MS;

const TILE = /^(pmtiles:\/\/.+\.pmtiles)(?:\/(\d+)\/(\d+)\/(\d+))?$/;

/** What each failed address asks of the map: an archive whose description never came (all of it is
 * asked again), or some of its tiles. */
export function missing(
  urls: Iterable<string>,
): Map<string, "all" | { z: number; x: number; y: number }[]> {
  const out = new Map<string, "all" | { z: number; x: number; y: number }[]>();
  for (const url of urls) {
    const m = TILE.exec(url);
    if (!m) continue;
    const known = out.get(m[1]);
    if (m[2] === undefined) out.set(m[1], "all");
    else if (known !== "all")
      out.set(m[1], [...(known ?? []), { z: Number(m[2]), x: Number(m[3]), y: Number(m[4]) }]);
  }
  return out;
}

/** A file the map draws from. */
export type Needed = {
  /** Read and drawn; false, or a throw: it did not come. */
  ask(): Promise<boolean>;
  /** The map is where it serves, or near: asked again only then. */
  wanted(): boolean;
  /** What is on the screen lacks it: said only then (by default, where it is wanted). */
  shown?(): boolean;
};
/** Those that did not come, and those being asked. */
const lacking = new Map<string, Needed>();
const asking = new Set<string>();
/** Each watch's settle; `first`: a file has just failed for the first time. */
const clocks = new Set<(first?: boolean) => void>();
/** What is needed changed without the map moving (a filter): said, or no longer, at once. */
export function needsChanged(): void {
  for (const settle of clocks) settle();
}

/** Asks for the file `name`; resolves with its first answer, come or not. One that did not come is
 * asked again by the clock and « réessayer », never by the map's next movement; `now`: at once all
 * the same (a « réessayer » of its own). */
export async function need(name: string, file: Needed, now = false): Promise<void> {
  if (asking.has(name) || (lacking.has(name) && !now)) return;
  asking.add(name);
  const came = await (async () => file.ask())().catch(() => false);
  asking.delete(name);
  const first = !came && !lacking.has(name);
  if (came) lacking.delete(name);
  else lacking.set(name, file);
  for (const settle of clocks) settle(first);
}

export function tileWatch(load: Loader) {
  const failed = new Set<string>();
  let flying = 0;
  /** Times asked again since everything was there, or since the last sign of life. */
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let map: MlMap | null = null;
  let tell: (lost: boolean) => void = () => {};
  let without: (missing: boolean) => boolean = (missing) => missing;

  const files = () => [...lacking].filter(([, f]) => f.wanted());

  const settle = (first = false) => {
    // A file asked for the first time is waited for by nobody here; one asked again is.
    if (flying || [...asking].some((name) => lacking.has(name))) return;
    const wanted = files();
    if (offline()) {
      clearTimeout(timer);
      timer = undefined;
      tell(without(failed.size > 0 || wanted.length > 0));
      return;
    }
    if (!failed.size && !wanted.length) {
      tries = 0;
      clearTimeout(timer);
      timer = undefined;
      tell(false);
      return;
    }
    if (tries) tell(failed.size > 0 || wanted.some(([, f]) => (f.shown ?? f.wanted)()));
    if (!map) return;
    // It has not had its own quick second chance: not a minute to wait for it.
    if (first && tries > 1) {
      clearTimeout(timer);
      timer = setTimeout(again, FIRST_RETRY_MS);
    }
    timer ??= setTimeout(again, after(tries));
  };

  /** Everything that misses, asked again: the files, the tiles in view (MapLibre drops the others). */
  function again(): void {
    clearTimeout(timer);
    timer = undefined;
    const wanted = files();
    if (!map) return;
    // Nothing misses any more: the notice may still say so.
    if (!failed.size && !wanted.length) {
      settle();
      return;
    }
    tries++;
    for (const [name, file] of wanted) void need(name, file, true);
    const lost = missing(failed);
    const tiles = missing([...failed].filter((url) => !lost.has(url)));
    failed.clear();
    for (const [id, source] of Object.entries(map.getStyle().sources)) {
      const url = "url" in source ? source.url : undefined;
      const what = url ? lost.get(url) : undefined;
      if (!what) continue;
      // Its tiles in error first: told again with them so, MapLibre has them « loading » and never
      // asks for them, nor says any more that the map is ready.
      const those = tiles.get(url ?? "");
      if (those && those !== "all") map.refreshTiles(id, those);
      if (what === "all") (map.getSource(id) as { setUrl?(u: string): void })?.setUrl?.(url ?? "");
    }
    // Nothing in view was missing after all.
    setTimeout(settle, 300);
  }

  /** At once, and often again: « réessayer », the network back, the tab looked at again. */
  function retry(): void {
    tries = 0;
    again();
  }

  const loader: Loader = async (params, abortController) => {
    flying++;
    try {
      const r = await load(params, abortController);
      failed.delete(params.url);
      return r;
    } catch (e) {
      if (!abortController.signal.aborted) failed.add(params.url);
      throw e;
    } finally {
      flying--;
      settle();
    }
  };

  return {
    loader,
    retry,
    /** Some of the archive `name` failed and has not come since. */
    lacks: (name: string): boolean => {
      for (const url of failed) if (url.includes(`/${name}.pmtiles`)) return true;
      return false;
    },
    /** The archives whose description is to be asked again (offline/: it was the device's). */
    describe(urls: Iterable<string>): void {
      for (const url of urls) failed.add(url);
    },
    /** Watches `m`; `lost` hears whether some of it still misses; `bare`: without network, whether
     * the view lacks something, some of what was asked `missing` or not. */
    install(m: MlMap, lost: (on: boolean) => void, bare = without): void {
      map = m;
      tell = lost;
      without = bare;
      onNet((off) => (off ? settle() : retry()));
      clocks.add(settle);
      m.on("moveend", () => settle());
      // MapLibre draws no frame for a tile that failed, and says « load » in a frame alone: where the
      // last of the first view failed (without network, at the edge of what is kept), nothing that
      // waits for it began, such as the layer that masks the cameras gone.
      m.on("error", (e) => {
        console.error(e.error); // As it does itself where nobody listens.
        m.triggerRepaint();
      });
      addEventListener("online", retry);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") retry();
      });
      settle();
    },
  };
}
