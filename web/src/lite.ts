// « mode léger » (the switch of « ⋯ », go/shell.ts): the same map for fewer bytes and less work.
// One point drawn per point of the screen, no buildings, patterns nor shadows, the map's names in the
// device's own letters, no movement of the map but the hand's, nothing read ahead. Kept on the
// device (auto as long as nobody has touched the switch, then oui or non), never the site's business.
// « auto »: on where the browser says that data is to be saved or that the network is slow
// (navigator.connection); Safari and Firefox say neither, « auto » is then the whole map.
//
// This file says whether it is on, and what follows at once from it on a map (dressLite). Who draws or
// fetches asks lite(): layers.ts (buildings), icons.ts (patterns, shadows), prefetch.ts and
// go/france.ts (reading ahead), motion.ts (movements).
import type { Map as MlMap } from "maplibre-gl";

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
  const next = drawless || without || choice === "oui" || (choice === "auto" && slow);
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

/** Without network, where a commune is kept (offline/): what is kept is the light map's, whatever is
 * chosen, and the choice is not changed. */
let without = false;
export function liteWithout(net: boolean): void {
  without = net;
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

/** What the switch of « ⋯ » shows: what was chosen, or under « auto » what is on. */
export function liteShown(): boolean {
  const choice = liteChoice();
  return choice === "auto" ? on : choice === "oui";
}

/** Read again: at the page's start, when the network changes, when another tab has chosen. */
export function initLite(): void {
  settle();
  net()?.addEventListener?.("change", settle);
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) settle();
  });
}

/** What the light map changes on `map` at once, and gives back: the points drawn, the names' letters
 * (`glyphs`: the whole map's). The map's place, its filters and what is open stay. The basemap's
 * tiles are the whole map's: those of z14, enlarged, had no more than half of the service roads. */
export function dressLite(map: MlMap, glyphs: string): void {
  // Back to the screen's own ratio, followed when it changes (MapLibre reads it without this one).
  map.setPixelRatio((on ? 1 : null) as number);
  map.setGlyphs(on ? null : glyphs);
}
