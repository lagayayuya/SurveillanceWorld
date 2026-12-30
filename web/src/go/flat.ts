// The map lies flat, always, and turns: two fingers, the right button or ctrl and a drag, shift and
// the arrows (2026-12-29; flat and north up from the 26th to then). Never tilted: that hid the fields
// behind the buildings and served nothing. The register's drone view, which draws volumes on this
// map, tilts it itself and lets the hand do so meanwhile.
import type { Map as MlMap } from "maplibre-gl";

export type Tilted = Pick<MlMap, "touchPitch" | "setMaxPitch" | "isMoving" | "once">;

/** What the drone view may lean to (MapLibre's own limit). */
const TILT_MAX = 60;
const tilting = new WeakSet<object>();

/** Whether anything tilts `map`. The ceiling holds the right button and the arrows; two fingers slid
 * side by side move the map, as one does. Taken back while the map comes down flat, the ceiling waits
 * for it to be there. */
export function handTilts(map: Tilted, on: boolean): void {
  if (on) {
    tilting.add(map);
    map.setMaxPitch(TILT_MAX);
    map.touchPitch.enable();
    return;
  }
  tilting.delete(map);
  map.touchPitch.disable();
  const flat = () => {
    if (!tilting.has(map)) map.setMaxPitch(0);
  };
  if (map.isMoving()) map.once("moveend", flat);
  else flat();
}

type Vector = { angleWith(other: Vector): number };
type Twist = { _isBelowThreshold?: (v: Vector) => boolean; _startVector?: Vector };

/** How far two fingers turn before the map does, in degrees. MapLibre's own threshold is a length
 * (25 px on the circle they draw): fingers 300 px apart turned it from 10°. Twenty pinches of a
 * trembling hand that leans by up to 24° left the map turned three times with it, never with this one
 * (WebKit, bench/parcours/p19-turn.mjs). Past it the map turns from there on, and an angle under 7°
 * goes back to north by itself. */
export const TWIST = 18;

export function steadyPinch(map: Pick<MlMap, "touchZoomRotate">): void {
  const twist = (map.touchZoomRotate as unknown as { _touchRotate?: Twist })._touchRotate;
  const own = twist?._isBelowThreshold;
  if (!twist || !own) return;
  twist._isBelowThreshold = function (this: Twist, v) {
    // Its own read first, at every move: it keeps the smallest gap between the fingers.
    const below = own.call(this, v);
    const from = this._startVector;
    return below || (!!from && Math.abs((v.angleWith(from) * 180) / Math.PI) < TWIST);
  };
}
