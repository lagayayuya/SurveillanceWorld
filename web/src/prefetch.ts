// The tiles around the view, fetched while the map rests (the author's point 7 of
// 2026-10-12: streets arriving late while walking the map). MapLibre loads only the tiles
// the view covers, so a pan waits for the network; once the map has rested REST_MS, the ring
// of tiles one tile beyond the view is fetched for each archive the map is reading at this zoom
// (one ring, whatever the number of its sources), a few at a time, no more started once the map
// moves, and kept in memory until MapLibre asks for them (then handed over at once, and
// forgotten: MapLibre's own tile cache keeps them).
// The image does not change; the cost is data: one ring per stop (web/bench/latency.mjs
// measures both). Nothing is fetched in the light map (lite.ts), nor, that map refused, when the
// browser asks to save data or the connection is slow. A tile MapLibre has already asked for is never fetched again.
// Every tile MapLibre takes is also kept in memory (SERVED_BYTES at most, the least recently
// asked dropped first) and given again when MapLibre asks for it again: it loads a tile once
// more for each zoom past its archive's own (the basemap and the cameras stop at z15, the
// streets at z16), and the browser's HTTP cache did not keep these byte ranges (lot P2,
// 2026-10-17: at Châtelet on a phone over 4G, the zoom to z16 downloaded again 656 KB of z15
// tiles, the zoom to z17 218 KB of z16 ones, web/bench/zoomblank.mjs `refetchKb`).
// While the map zooms in to the streets (heading.ts), the first of them, which the communes'
// colours wait for (handover.ts), are asked for on the way, not once it is there; and the tiles of
// the level before, all under the colours and dropped by MapLibre a fifth of a second later, wait a
// moment and leave them the network (Paris, z10.5 to z12.5 with a wheel: 30 requests dropped
// half-way, the streets asked for last; 2026-12-22). Closer, the streets on the screen stay until
// the finer ones come: nothing is asked for ahead. The archives' directories of the next two
// levels are read while the map rests: one trip less before the first tile.
import type { AddProtocolAction, Map as MlMap } from "maplibre-gl";
import { spanOf } from "./go/turned.ts";
import { type Frame, heading, recent, type View } from "./heading.ts";
import { lite, spares } from "./lite.ts";

type Result = Awaited<ReturnType<AddProtocolAction>>;
type Loader = AddProtocolAction;

/** How long the map rests before the ring is fetched, in ms: a pause between two gestures
 * costs no data. */
const REST_MS = 300;
/** Tiles fetched at once while the map rests. */
const PARALLEL = 4;
/** Prefetched tiles kept waiting for MapLibre at most (oldest dropped first). */
const KEPT = 160;
/** Tiles MapLibre asked for, remembered so as not to fetch them again (oldest dropped). */
const ASKED = 4000;
/** Bytes of the tiles kept once MapLibre has taken them, at most (about the tiles of five
 * street-level views of a dense city with their rings, decompressed). */
export const SERVED_BYTES = 24 * 2 ** 20;

/** The archive read ahead of a zoom, and the level: the one on the screen just after the colours
 * go (z11.5). */
const AHEAD = "streets";
const AHEAD_LEVEL = 12;
/** Its tiles asked for ahead at most (a wide screen shows 12). */
const AHEAD_TILES = 12;
/** A tile of the level under the colours, that a zoom in only passes, waits this long at most, in
 * ms. */
const PASSING_MS = 450;
/** The next levels' directories are read from here (the streets' first tiles are z11's). */
const DIRECTORIES_FROM = 11;

const TILE = /^(pmtiles:\/\/.+)\/(\d+)\/(\d+)\/(\d+)$/;

/** Whether to prefetch: not in a browser driven by tests (navigator.webdriver), unless the
 * device asks for it (localStorage lacarte.prefetch = "1", which web/bench/latency.mjs sets).
 * WebKit under Playwright reports a fetch a navigation or a closing page cuts as an error of
 * the page, and the prefetch has some in flight after nearly every rest: every WebKit bench
 * would fail on it; latency.mjs, a step of the gate, checks the prefetch itself. */
export function wanted(): boolean {
  try {
    if (localStorage.getItem("lacarte.prefetch") === "1") return true;
  } catch {
    // No storage: as any browser.
  }
  return !navigator.webdriver;
}

/** The tile column and row at zoom `z` of a longitude and a latitude (Web Mercator, XYZ). */
export function tileOf(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
  return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

/** The tiles one tile beyond the view (west, south, east, north) at zoom `z`, not the view's
 * own, nearest the view's sides first (the corners last). */
export function ring(
  [west, south, east, north]: [number, number, number, number],
  z: number,
): [number, number][] {
  const n = 2 ** z;
  const [x0, y0] = tileOf(west, north, z);
  const [x1, y1] = tileOf(east, south, z);
  const out: [number, number, number][] = [];
  for (let x = x0 - 1; x <= x1 + 1; x++)
    for (let y = y0 - 1; y <= y1 + 1; y++) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const corner = (x < x0 || x > x1) && (y < y0 || y > y1);
      out.push([x, y, corner ? 1 : 0]);
    }
  return out.sort((a, b) => a[2] - b[2]).map(([x, y]) => [x, y]);
}

/** The tiles a view shows at zoom `z`, the nearest its middle first. */
export function covering([west, south, east, north]: View, z: number): [number, number][] {
  const [x0, y0] = tileOf(west, north, z);
  const [x1, y1] = tileOf(east, south, z);
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const out: [number, number][] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
  const far = ([x, y]: [number, number]) => Math.hypot(x - mx, y - my);
  return out.sort((a, b) => far(a) - far(b));
}

/** Reads the directories of an archive that lead to one of its tiles, not the tile. */
type Directories = (archive: string, z: number, x: number, y: number) => Promise<unknown>;

/** Wraps the pmtiles protocol's loader: what it asks is served from the prefetched tiles
 * when there, else loaded as before. `install` starts the prefetching on `map`. */
export function prefetching(load: Loader, directories: Directories = async () => {}) {
  /** pmtiles://…/archive.pmtiles → the zooms MapLibre has read it at. */
  const reading = new Map<string, Set<number>>();
  const asked = new Set<string>();
  /** A prefetch: its answer, and what MapLibre's abort stops once it has taken it over. */
  type Prefetch = { p: Promise<Result>; controller: AbortController };
  const kept = new Map<string, Prefetch>();
  /** Tiles MapLibre is waiting for: asked of the network once, whatever the number of its sources
   * that read the same archive (« admin » and its three others, layers.ts); stopped when the last
   * one gives up. */
  type Flight = { p: Promise<Result>; controller: AbortController; users: number };
  const flying = new Map<string, Flight>();
  /** When the map was last seen zooming in. */
  let climbing = Number.NEGATIVE_INFINITY;
  const passing = (z: number) => z === AHEAD_LEVEL - 1 && performance.now() - climbing < 100;
  /** The tile asked of the network, once the zoom is known not to be only passing its level. */
  const fetched = async (z: number, ...[params, c]: Parameters<Loader>): Promise<Result> => {
    const until = performance.now() + PASSING_MS;
    while (passing(z) && !c.signal.aborted && performance.now() < until)
      await new Promise((ok) => setTimeout(ok, 30));
    return load(params, c);
  };
  /** The prefetching under way: a move stops it from starting more tiles. */
  let round: { stopped: boolean } | null = null;

  const remember = (url: string) => {
    asked.add(url);
    if (asked.size > ASKED) asked.delete(asked.values().next().value as string);
  };

  /** Tiles MapLibre took, by URL, the least recently asked first. MapLibre may hand the
   * bytes it gets to a worker (transferred, hence emptied): each side keeps its own copy. */
  const served = new Map<string, Result>();
  let servedBytes = 0;
  const bytesOf = (r: Result) => (r.data as Uint8Array).byteLength;
  const copy = (r: Result): Result => ({ ...r, data: (r.data as Uint8Array).slice() });
  const keep = (url: string, r: Result): Result => {
    const data = r?.data;
    if (!(data instanceof Uint8Array || data instanceof ArrayBuffer)) return r;
    const own = {
      ...r,
      data: data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0)),
    };
    const old = served.get(url);
    if (old) servedBytes -= bytesOf(old);
    served.delete(url);
    served.set(url, own);
    servedBytes += bytesOf(own);
    while (servedBytes > SERVED_BYTES && served.size) {
      const [first, r0] = served.entries().next().value as [string, Result];
      served.delete(first);
      servedBytes -= bytesOf(r0);
    }
    return r;
  };

  /** The request under way for `url`, or the one `start` makes, for one more of its readers. */
  const board = (
    url: string,
    signal: AbortSignal,
    start: (c: AbortController) => Promise<Result>,
  ): Promise<Result> => {
    let flight = flying.get(url);
    const first = !flight;
    if (!flight) {
      const controller = new AbortController();
      const own: Flight = {
        controller,
        users: 0,
        p: start(controller)
          .finally(() => {
            if (flying.get(url) === own) flying.delete(url);
          })
          .then((r) => keep(url, r)),
      };
      flight = own;
      flying.set(url, own);
    }
    const { p, controller } = flight;
    const shared = flight;
    shared.users++;
    return new Promise((ok, ko) => {
      signal.addEventListener(
        "abort",
        () => {
          if (--shared.users === 0) {
            if (flying.get(url) === shared) flying.delete(url);
            controller.abort();
          }
          ko(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
      p.then((r) => {
        const own = first ? undefined : served.get(url);
        ok(own ? copy(own) : r);
      }, ko);
    });
  };

  const loader: Loader = (params, abortController) => {
    const m = TILE.exec(params.url);
    if (m) {
      const url = params.url;
      const levels = reading.get(m[1]) ?? new Set();
      reading.set(m[1], levels.add(Number(m[2])));
      remember(url);
      const again = served.get(url);
      if (again) {
        served.delete(url);
        served.set(url, again);
        return Promise.resolve(copy(again));
      }
      return board(url, abortController.signal, (c) => {
        const ready = kept.get(url);
        if (!ready) return fetched(Number(m[2]), params, c);
        kept.delete(url);
        c.signal.addEventListener("abort", () => ready.controller.abort(), { once: true });
        // A prefetch that failed is loaded again, as MapLibre asked.
        return ready.p.catch(() => load(params, c));
      });
    }
    return load(params, abortController);
  };

  // A move stops the round from starting more tiles; those in flight (PARALLEL at most)
  // finish and wait for MapLibre: cut, they would cost as much again when asked (and WebKit
  // reports a fetch cut under Playwright's routing as a page error).
  function stop(): void {
    if (round) round.stopped = true;
    round = null;
  }

  const sparing = (): boolean => lite() || spares();

  /** One prefetch, kept until MapLibre asks for it. */
  const prefetchOne = (url: string): Prefetch => {
    const controller = new AbortController();
    const prefetch: Prefetch = {
      p: Promise.resolve(load({ url, type: "arrayBuffer" }, controller)),
      controller,
    };
    kept.set(url, prefetch);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value as string);
    // Failed: MapLibre will ask for it if it needs it.
    prefetch.p.catch(() => {
      if (kept.get(url) === prefetch) kept.delete(url);
    });
    return prefetch;
  };

  /** Each archive once, by the source that reads it furthest: the others read a level of it for
   * the view alone (an open département, the communes a zoom out will show). A ring of theirs too
   * was the same tiles three times, 3 MB at the first rest over a city (2026-12-23). */
  const archives = (map: MlMap): [string, string, number, number][] => {
    const all = new Map<string, [string, string, number, number]>();
    for (const [id, source] of Object.entries(map.getStyle().sources)) {
      const archive = "url" in source ? source.url : undefined;
      if (!archive?.startsWith("pmtiles://")) continue;
      const read = map.getSource(id) as { minzoom?: number; maxzoom?: number } | undefined;
      const [lo, hi] = [read?.minzoom ?? 0, read?.maxzoom ?? 22];
      const other = all.get(archive);
      if (!other || hi > other[3]) all.set(archive, [id, archive, lo, hi]);
    }
    return [...all.values()];
  };

  /** The zoom goes on: where to, and the first streets on the way. */
  let frames: Frame[] = [];
  /** Asked for already by this gesture. */
  let sent = false;
  function advance(map: MlMap): void {
    const t = performance.now();
    if (frames.length && t - (frames.at(-1) as Frame).t < 16) return;
    const { lng, lat } = map.getCenter();
    frames = recent(frames, { t, zoom: map.getZoom(), lng, lat });
    const canvas = map.getCanvas();
    const size = spanOf(canvas.clientWidth, canvas.clientHeight, map.getBearing());
    const h = heading(frames, size, map.getMaxZoom());
    climbing = h ? t : Number.NEGATIVE_INFINITY;
    if (!h || h.zoom < AHEAD_LEVEL || map.getZoom() >= AHEAD_LEVEL || sent) return;
    const archive = (map.getSource(AHEAD) as { url?: string } | undefined)?.url;
    if (!archive) return;
    sent = true;
    for (const [x, y] of covering(h.view, AHEAD_LEVEL).slice(0, AHEAD_TILES)) {
      const url = `${archive}/${AHEAD_LEVEL}/${x}/${y}`;
      if (!served.has(url) && !kept.has(url) && !flying.has(url)) prefetchOne(url);
    }
  }

  async function fill(map: MlMap): Promise<void> {
    stop();
    if (sparing()) return;
    const b = map.getBounds();
    const view: [number, number, number, number] = [
      b.getWest(),
      b.getSouth(),
      b.getEast(),
      b.getNorth(),
    ];
    const zoom = map.getZoom();
    const wanted: string[] = [];
    // Our archives (the streets, the cameras) before the basemap, the heaviest: a pan soon
    // after a rest finds the streets first.
    const sources = archives(map).sort(
      ([a], [b]) => Number(a === "protomaps") - Number(b === "protomaps"),
    );
    const { lng, lat } = map.getCenter();
    for (const [id, archive, lo, hi] of sources) {
      if (id === AHEAD || id === "protomaps")
        for (const z of [Math.floor(zoom) + 1, Math.floor(zoom) + 2])
          if (z >= Math.max(lo, DIRECTORIES_FROM) && z <= hi)
            void directories(archive, z, ...tileOf(lng, lat, z)).catch(() => {});
      if (zoom < lo) continue;
      const at = Math.min(hi, Math.floor(zoom));
      // Only an archive MapLibre is reading at this zoom (a source whose layers are all
      // hidden here is not asked for).
      if (!reading.get(archive)?.has(at)) continue;
      for (const [x, y] of ring(view, at)) {
        const url = `${archive}/${at}/${x}/${y}`;
        if (!asked.has(url) && !kept.has(url)) wanted.push(url);
      }
    }
    if (!wanted.length) return;
    const own = { stopped: false };
    round = own;
    let next = 0;
    const worker = async () => {
      while (next < wanted.length && !own.stopped) {
        await prefetchOne(wanted[next++]).p.catch(() => null);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (round === own) round = null;
  }

  function install(map: MlMap): void {
    let resting = 0;
    map.on("movestart", () => {
      clearTimeout(resting);
      stop();
      frames = [];
    });
    map.on("zoom", () => {
      if (!sparing()) advance(map);
    });
    map.on("moveend", () => {
      climbing = Number.NEGATIVE_INFINITY;
      sent = false;
    });
    map.on("idle", () => {
      clearTimeout(resting);
      resting = setTimeout(() => void fill(map), REST_MS);
    });
  }

  return { loader, install };
}
