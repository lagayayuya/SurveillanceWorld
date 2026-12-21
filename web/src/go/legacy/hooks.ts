// What main.ts lends the old screens' adapters (go/legacy/*.ts): the openers and closers the
// map page had before the shell. Each adapter is one old screen in its punk skin, mounted by a
// route of the registry (go/views.ts, host "legacy"); a lot that redraws the screen deletes its
// adapter and the hooks only it used. This file goes with the last adapter.
import type { CameraMap } from "../fiche/hooks.ts";
import type { Ctx } from "../views.ts";

export type LegacyHooks = {
  /** The camera's sheet's map side (go/fiche/hooks.ts). */
  camera: CameraMap;
};

/** The context an adapter reads: the views' context and the hooks. */
export type LegacyCtx = Ctx & { legacy: LegacyHooks };
