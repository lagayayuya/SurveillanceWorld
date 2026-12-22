// A change of mode with the map open (main.ts restyle). MapLibre changes a layer's one colour at
// once, but a colour read from the features (a commune's class, a park's kind) is written in its
// tiles, read again first: for half a second the light mode's communes and parks stood on the dark
// ground. The map as it was stays over it, whole, until the new one is ready, then gives way.
import type { Map as MlMap } from "maplibre-gl";

/** Held this long at most: a map that never rests (a tile that does not come). */
const HOLD_MAX = 1500;
const FADE_MS = 150;

let held: { drop(): void } | null = null;

/** Calls `change` under the map's last frame, which leaves once the map is drawn, or as soon as
 * the map moves (the frame would not follow). */
export function swapUnder(map: MlMap, change: () => void): void {
  held?.drop();
  const canvas = map.getCanvas();
  const frame = document.createElement("canvas");
  frame.width = canvas.width;
  frame.height = canvas.height;
  const pen = frame.getContext("2d");
  if (!pen || map.isMoving()) {
    change();
    return;
  }
  // The map's own canvas can be read in the task that drew it, not after.
  map.redraw();
  pen.drawImage(canvas, 0, 0);
  frame.className = "map-held";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:absolute;inset:0;width:${canvas.clientWidth}px;height:${canvas.clientHeight}px;pointer-events:none`;
  canvas.after(frame);
  change();
  const drop = (ms: number) => {
    window.clearTimeout(timer);
    map.off("idle", fade);
    map.off("movestart", now);
    map.off("resize", now);
    if (held === self) held = null;
    if (!ms) return frame.remove();
    frame.animate({ opacity: [1, 0] }, { duration: ms, fill: "forwards" }).onfinish = () =>
      frame.remove();
  };
  const fade = () =>
    drop(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : FADE_MS);
  const now = () => drop(0);
  const timer = window.setTimeout(fade, HOLD_MAX);
  const self = { drop: now };
  held = self;
  map.on("idle", fade);
  map.on("movestart", now);
  map.on("resize", now);
}
