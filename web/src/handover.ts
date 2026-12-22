// The communes' colours handed over to the streets (layers.ts CITY_FADE). As the map comes closer
// they fade to a tint, then the streets draw over it, on a ground already almost theirs; the tint
// leaves once the whole view is there. By the zoom alone they went before the streets had come: up to
// 2.5 s of an almost empty map on a phone. Held whole until then, they went in 0.2 s, over the whole
// screen: from a dark green to white, or in dark from a vivid mint to black, a flash (2026-12-22).
// Back out they are laid before the streets, which shrink to a rectangle on an empty ground, are
// gone.
//
// The fade starts at a moment and not at a zoom: no view at rest has half a colour. What the legend
// and an open commune say (classes or streets) switches as the tint begins.
import type { Map as MlMap } from "maplibre-gl";
import {
  CITY_FADE,
  communesOpacity,
  FAR_LAYER,
  HANDOVER_MS,
  STAGE_PART,
  type Stage,
} from "./layers.ts";

/** Back out: the tint is there from this far before the colours, which then take this long, in ms. */
const BACK_FROM = CITY_FADE[1] + 0.6;
const BACK_MS = 250;
/** Two zoom levels and more from one frame to the next: another view, not a way to it. */
const JUMP = 2;
/** Under reduced motion no fade, and no flash either: as many steps to the tint. */
const STEPS = 3;

let stage: Stage = "whole";
const listeners = new Set<() => void>();

/** The communes' colours are the ones drawn; false: the streets. */
export const communesDrawn = (): boolean => stage === "whole";

/** Told at each switch, until the function given back is called. */
export function onHandover(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The stage as it stands, painted (again once the style is another: main.ts restyle), in `ms`. */
export function paintHandover(map: MlMap, ms = 0, part = STAGE_PART[stage]): void {
  for (const [id, prop, value] of communesOpacity(stage, part)) {
    if (!map.getLayer(id)) continue;
    // Under the communes, gone before they fade: its colour would show through theirs.
    const at = id === FAR_LAYER && value === 0 ? 0 : ms;
    map.setPaintProperty(id, `${prop}-transition`, { duration: at, delay: 0 });
    map.setPaintProperty(id, prop, value);
  }
}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `lacking`: some of the streets' tiles failed (tilewatch.ts): an empty map is not an answer. */
export function watchHandover(map: MlMap, lacking: () => boolean): void {
  // A map that opens on its streets waits for them under « Chargement », not under a colour.
  let first = true;
  let zoom = map.getZoom();
  let since = 0;
  let timer = 0;
  let outward = false;

  const go = (next: Stage, ms: number) => {
    const from = STAGE_PART[stage];
    const drawn = communesDrawn();
    stage = next;
    since = performance.now();
    clearTimeout(timer);
    const step = (n: number) => {
      paintHandover(map, 0, from + ((STAGE_PART[next] - from) * n) / STEPS);
      if (n < STEPS) timer = window.setTimeout(step, HANDOVER_MS / STEPS, n + 1);
    };
    if (ms && still() && Math.abs(STAGE_PART[next] - from) > STAGE_PART.tint) step(1);
    else paintHandover(map, still() ? 0 : ms);
    // The next stage waits for the end of this one: a frame then, the map at rest or not.
    if (next === "tint") window.setTimeout(() => map.triggerRepaint(), ms + 20);
    if (drawn !== communesDrawn()) for (const l of listeners) l();
  };

  /** The zoom alone: whole below, never above. Before the frame is drawn. */
  const cross = () => {
    if (!map.getLayer("communes")) return;
    const was = zoom;
    zoom = map.getZoom();
    outward = zoom < was;
    if (zoom < CITY_FADE[1]) {
      if (stage !== "whole") go("whole", first || was - zoom > JUMP ? 0 : BACK_MS);
      else if (first) paintHandover(map);
    } else if (first) go("gone", 0);
    else if (stage === "whole") go("tint", zoom - was > JUMP ? 0 : HANDOVER_MS);
    else if (stage === "gone" && outward && zoom < BACK_FROM) go("tint", BACK_MS);
    first = false;
  };

  /** The streets of the view there: the tint leaves. After the frame: the tiles this zoom needs are
   * asked for by then. */
  const arrived = () => {
    if (first) cross();
    if (stage !== "tint" || performance.now() - since < HANDOVER_MS) return;
    if (outward && map.isMoving()) return;
    if (!lacking() && map.isSourceLoaded("streets")) go("gone", HANDOVER_MS);
  };
  map.on("zoom", cross);
  map.on("render", arrived);
  // A zoom out that comes to rest above the change of figure: the tint laid for it leaves again.
  map.on("moveend", () => map.triggerRepaint());
}
