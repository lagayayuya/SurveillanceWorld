// What the contribution screens draw over the map at a point (the editor's pin, crosshair and
// tags, the classic pin and marker): inside the map's container, placed from the map's own
// projection alone, as MapLibre places its markers. Never from the container's
// getBoundingClientRect: on an iPhone's zoomed page Safari gives the rects short of the
// visual viewport's offset (WebKit bug 257375) while a `position: fixed` element is laid out
// without it, so the pin and the crosshair stood that far above the point the map draws, and
// sends (the author's iPhone reports of 2026-12: the camera saved lower than the place aimed
// at, its field drawn below its pin). In the container, the page's zoom moves the canvas and
// them together. Their CSS places them `position: absolute` at the container's top left.
import type { Map as MlMap } from "maplibre-gl";
import type { Box } from "../reachlabels.ts";

/** `els` drawn over `map` (appended to its container, above the canvas). */
export function overMap(map: MlMap, ...els: HTMLElement[]): void {
  map.getContainer().append(...els);
}

/** `el`'s origin on `at` (its transform; `then`: what follows the translation). Returns the
 * point, in the container's pixels. */
export function placeOnMap(
  map: MlMap,
  el: HTMLElement,
  at: [number, number],
  then = "",
): { x: number; y: number } {
  const p = map.project(at);
  el.style.transform = `translate(${p.x}px, ${p.y}px)${then ? ` ${then}` : ""}`;
  return { x: p.x, y: p.y };
}

/** What floats over `map` where it shows — the bar, the controls, the legend, « + ajouter » — in
 * its container's pixels (rects against the container's: any offset of the page is in both). */
export function floating(map: MlMap): Box[] {
  const origin = map.getContainer().getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>("[data-go-obstacle], #fabs > *")]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({
      left: r.left - origin.left,
      right: r.right - origin.left,
      top: r.top - origin.top,
      bottom: r.bottom - origin.top,
    }));
}

/** The map container's width (CSS px): what an overlay keeps inside. */
export const mapWidth = (map: MlMap): number => map.getContainer().clientWidth;
