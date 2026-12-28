// « mode léger » (the « hors ligne » page, go/horsligne/): the same map for fewer bytes and less work.
// One point drawn per point of the screen, the basemap's tiles up to z14 enlarged past it, no
// buildings, patterns nor shadows, the map's names in the device's own letters, no movement of the
// map but the hand's, nothing read ahead. Chosen on the device (auto, oui, non), never the site's
// business. « auto »: on where the browser says that data is to be saved or that the network is
// slow (navigator.connection); Safari and Firefox say neither, « auto » is then the whole map.
//
// This file says whether it is on, and what follows at once from it on a map (dressLite). Who draws or
// fetches asks lite(): layers.ts (buildings), icons.ts (patterns, shadows), prefetch.ts and
// go/france.ts (reading ahead), motion.ts (movements).
import type { AddProtocolAction, Map as MlMap, VectorTileSource } from "maplibre-gl";

export type LiteChoice = "auto" | "oui" | "non";
const KEY = "lacarte.leger";

type Net = Partial<EventTarget> & { saveData?: boolean; effectiveType?: string };
const net = (): Net | undefined =>
  (globalThis.navigator as { connection?: Net } | undefined)?.connection;

/** What the browser says of the network asks for the light map. « 3g » is 700 kbit/s at most: over
 * half a minute for a commune's whole map. */
export const spares = (n: Net | undefined = net()): boolean =>
  Boolean(n?.saveData) || /^(slow-2g|2g|3g)$/.test(n?.effectiveType ?? "");

export function liteChoice(): LiteChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "auto" || v === "oui" || v === "non" ? v : page;
  } catch {
    return page;
  }
}
/** The choice where nothing can be kept: this page's. */
let page: LiteChoice = "auto";

/** Under « auto » a network found slow keeps the light map until the page is loaded again: from one
 * second to the next it goes from « 3g » to « 4g » and back, and the map would with it. */
let slow = false;
let on = false;
const told = new Set<(lite: boolean) => void>();

export const lite = (): boolean => on;
/** Told at each change, until the function given back is called. */
export function onLite(l: (lite: boolean) => void): () => void {
  told.add(l);
  return () => told.delete(l);
}

function settle(): void {
  const choice = liteChoice();
  slow ||= spares();
  const next = drawless || choice === "oui" || (choice === "auto" && slow);
  if (next === on) return;
  on = next;
  mark();
  for (const l of told) l(on);
}
const mark = () => globalThis.document?.documentElement.toggleAttribute("data-lite", on);

/** The browser cannot draw the map (blindmap.ts): what it would draw is not asked for, whatever is
 * chosen. */
let drawless = false;
export const blind = (): boolean => drawless;
export function liteForGood(): void {
  drawless = true;
  settle();
}

export function chooseLite(choice: LiteChoice): void {
  page = choice;
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Private browsing or blocked storage: the choice holds for this page only.
  }
  slow = false;
  settle();
}

/** Read again: at the page's start, when the network changes, when another tab has chosen. */
export function initLite(): void {
  settle();
  net()?.addEventListener?.("change", settle);
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) settle();
  });
}

/** The basemap's last zoom in the light map: past it, its tiles are enlarged. */
export const LITE_BASEMAP_MAX = 14;
const BASEMAP = /\/basemap\.pmtiles$/;

/** Wraps the tiles' loader: the light map is told of a basemap that stops at z14. */
export const shallow =
  (load: AddProtocolAction): AddProtocolAction =>
  async (params, abort) => {
    const r = await load(params, abort);
    const tiles = r.data as { maxzoom?: number } | null;
    if (!on || params.type !== "json" || !BASEMAP.test(params.url) || !tiles?.maxzoom) return r;
    return { ...r, data: { ...tiles, maxzoom: Math.min(tiles.maxzoom, LITE_BASEMAP_MAX) } };
  };

type Dress = {
  /** The style's glyphs, for the whole map. */
  glyphs: string;
  /** The basemap's source, and its archive's address. */
  source: string;
  url: string;
};

/** What the light map changes on `map` at once, and gives back: the points drawn, the names'
 * letters, the basemap's last zoom. The map's place, its filters and what is open stay. */
export function dressLite(map: MlMap, { glyphs, source, url }: Dress): void {
  // Back to the screen's own ratio, followed when it changes (MapLibre reads it without this one).
  map.setPixelRatio((on ? 1 : null) as number);
  map.setGlyphs(on ? null : glyphs);
  // The archive's description read again, through shallow().
  (map.getSource(source) as VectorTileSource | undefined)?.setUrl(url);
}
