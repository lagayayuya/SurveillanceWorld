// What main.ts lends the camera's sheet (go/fiche/fiche.ts) of the map page: the camera's focus
// on the map (its field, its reach tags, the rest dimmed), the framing, the basemap's streets,
// the participation's queue. Read through the legacy hooks (go/legacy/hooks.ts `camera`), which
// go with the last adapter.

import type { Queue } from "../../participate/queue";
import type { CameraFeature } from "../livelayers.ts";
import type { Arrival } from "../router.ts";

export type CameraMap = {
  /** Focus the camera on the map (the feature a tap or the list picked, else the tiles' or the
   * living layer's once loaded): its feature, null when the map has none in view. `still`: she
   * has just put it there, the view she did it in is kept while it shows it. `arrival`: framed or
   * not (go/router.ts). */
  focus(id: string, still?: boolean, arrival?: Arrival): Promise<CameraFeature | null>;
  /** The sheet of `id` is gone: its focus let go, unless the next screen focuses another. */
  blur(id: string): void;
  /** The camera is no longer on the map (its add taken back): its focus let go at once. */
  forget(id: string): void;
  /** How the map is turned to go to `id`: as it is when it was touched there, north up else. */
  angle(id: string): number;
  /** Frame the focused camera's field in the part of the map the panels leave free. */
  fit(): void;
  /** The focused camera's reaches by estimate and level (identifies, recognises, detects), in
   * metres; NaN where unknown. */
  reaches(): number[][];
  /** The focused camera's field covers every direction (no direction surveyed). */
  noDirection(): boolean;
  /** The focused camera's drawn field is too small, in estimate `est`, to say what it films: it
   * stands in a wall or looks at its own. */
  unread(est: number): boolean;
  /** The nearest named street of the basemap, null when none is near or loaded. */
  street(at: [number, number]): string | null;
  /** The commune's code under a point, from the admin tiles; null when not loaded. */
  communeAt(at: [number, number]): string | null;
  /** « Combien en manque-t-il ? » (the register, with the index only): its punk block. */
  gap(id: string, at: [number, number]): HTMLElement | null;
  /** The participation's queue (null when contributions are closed). */
  queue(): Queue | null;
  /** Opens « vos contributions ». */
  mine(): void;
};
