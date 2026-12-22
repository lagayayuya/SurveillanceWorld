// The map's tiles that do not come (no network, the site busy): asked for again by themselves, and
// said over the map with « réessayer » while they still miss (the shell's « map-lost »). Until
// 2026-12-22 the map stayed white without a word.
//
// Wraps the loader MapLibre calls (main.ts): a tile dropped because it is no longer needed is not
// a failure, nor is a tile fetched ahead (prefetch.ts), which nobody waits for.
import type { AddProtocolAction, Map as MlMap } from "maplibre-gl";

type Loader = AddProtocolAction;

/** Before a first failure is asked for again, in ms: nothing is said of a mere hiccup. */
export const FIRST_RETRY_MS = 1200;
/** Then as long as something misses. */
export const RETRY_MS = 8000;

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

export function tileWatch(load: Loader) {
  const failed = new Set<string>();
  let flying = 0;
  /** Asked again since the last time everything was there. */
  let retried = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let map: MlMap | null = null;
  let tell: (lost: boolean) => void = () => {};

  const settle = () => {
    if (flying) return;
    if (!failed.size) {
      retried = false;
      clearTimeout(timer);
      timer = undefined;
      tell(false);
      return;
    }
    if (retried) tell(true);
    if (map) timer ??= setTimeout(retry, retried ? RETRY_MS : FIRST_RETRY_MS);
  };

  /** Everything that misses, asked again: the tiles in view (MapLibre drops the others). */
  function retry(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!map || !failed.size) return;
    retried = true;
    const again = missing(failed);
    failed.clear();
    for (const [id, source] of Object.entries(map.getStyle().sources)) {
      const url = "url" in source ? source.url : undefined;
      const what = url ? again.get(url) : undefined;
      if (!what) continue;
      if (what === "all") (map.getSource(id) as { setUrl?(u: string): void })?.setUrl?.(url ?? "");
      else map.refreshTiles(id, what);
    }
    // Nothing in view was missing after all.
    setTimeout(settle, 300);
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
    /** Watches `m`; `lost` hears whether some of it still misses. */
    install(m: MlMap, lost: (on: boolean) => void): void {
      map = m;
      tell = lost;
      addEventListener("online", retry);
      settle();
    },
  };
}
