// What main.ts lends the camera's sheet (go/fiche/fiche.ts) of the map page: the camera's focus
// on the map (its field, its reach tags, the rest dimmed), the framing, the basemap's streets,
// the participation's queue and, until the editor's lot draws its own, the old editor. Read
// through the legacy hooks (go/legacy/hooks.ts `camera`), which go with the last adapter.

import type { Queue } from "../../participate/queue";
import type { CameraFeature } from "../livelayers.ts";

export type CameraMap = {
  /** Focus the camera on the map (the feature a tap or the list picked, else the tiles' or the
   * living layer's once loaded): its feature, null when the map has none in view. */
  focus(id: string): Promise<CameraFeature | null>;
  /** The sheet of `id` is gone: its focus let go, unless the next screen focuses another. */
  blur(id: string): void;
  /** Frame the focused camera's field in the part of the map the panels leave free. */
  fit(): void;
  /** The focused camera's reaches by estimate and level (identifies, recognises, detects), in
   * metres; NaN where unknown. */
  reaches(): number[][];
  /** The focused camera's field covers every direction (no direction surveyed). */
  noDirection(): boolean;
  /** The nearest named street of the basemap, null when none is near or loaded. */
  street(at: [number, number]): string | null;
  /** The commune's code under a point, from the admin tiles; null when not loaded. */
  communeAt(at: [number, number]): string | null;
  /** « Combien en manque-t-il ? » (the register, with the index only): its punk block. */
  gap(id: string, at: [number, number]): HTMLElement | null;
  /** The participation's queue (null when contributions are closed). */
  queue(): Queue | null;
  /** Open the old editor on the focused camera (participate/modify.ts): false when it cannot. */
  edit(id: string): boolean;
  /** A placing (move, add) runs: the sheet stays as it is. */
  busy(): boolean;
};
