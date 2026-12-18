// Legacy adapter — a commune's or a département's sheet (?insee=, ?dep=; punk: area.ts,
// areapunk.ts, arealegend.ts) in #sheet, until the commune's lot draws G-Commune and
// G-Departement in the shell's panel and deletes this file.
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  const code = params.insee ?? params.dep;
  void legacy.openArea(code);
  return {
    unmount() {
      legacy.release(code);
    },
  };
}
