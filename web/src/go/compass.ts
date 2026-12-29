// The map's compass (board 2.30): under « − » on a wide screen, alone at the top right of a phone's
// map. There only while the map is turned; pressed, the north comes back up.
import type { Map as MlMap } from "maplibre-gl";

/** As long as a touched camera takes to come to the middle (main.ts REVEAL_MS). */
const BACK_MS = 300;
/** Turned by less than this (degrees), nobody sees it. */
const HAIR = 0.05;

export function compass(
  map: Pick<MlMap, "getBearing" | "easeTo" | "on" | "getCanvas">,
  button: HTMLElement,
): void {
  const needle = button.querySelector("svg") as SVGElement;
  const draw = () => {
    const bearing = map.getBearing();
    needle.style.transform = `rotate(${-bearing}deg)`;
    const north = Math.abs(bearing) < HAIR;
    if (north === button.hidden) return;
    // Gone from under the keyboard: the map takes it, whose arrows go on from there.
    if (north && document.activeElement === button) map.getCanvas().focus({ preventScroll: true });
    button.hidden = north;
  };
  // Under reduced motion MapLibre makes the turn a jump.
  button.addEventListener("click", () => map.easeTo({ bearing: 0, duration: BACK_MS }));
  map.on("rotate", draw);
  map.on("moveend", draw);
  draw();
}
