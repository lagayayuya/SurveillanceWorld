// Legacy adapter — the camera's sheet (?cam=, punk: sheet.ts, chips.ts, the participation's
// « Modifier », « Toujours là ? », the add's pending sheet) in #sheet, until the camera's lot
// draws G-Fiche in the shell's panel and deletes this file.
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  const id = params.cam;
  void legacy.openCamera(id);
  return {
    unmount() {
      legacy.release(id);
    },
  };
}
