// The map lies flat, north up: no gesture tilts or turns it (2026-12-26; the « 3D » of the boards'
// controls is gone, tilted it hid the fields behind the buildings and served nothing). The register's
// drone view, which draws volumes on this map, turns it itself and lets the hand do so meanwhile.
import type { Map as MlMap } from "maplibre-gl";

export type Turned = Pick<MlMap, "dragRotate" | "touchPitch" | "touchZoomRotate" | "keyboard">;

/** The right button, ctrl and a drag, two fingers, shift and the arrows: whether they turn and tilt
 * `map`. A pinch zooms all the same. */
export function handTurns(map: Turned, on: boolean): void {
  if (on) {
    map.dragRotate.enable();
    map.touchPitch.enable();
    map.touchZoomRotate.enableRotation();
    map.keyboard.enableRotation();
  } else {
    map.dragRotate.disable();
    map.touchPitch.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
  }
}
