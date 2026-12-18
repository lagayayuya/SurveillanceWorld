// Legacy adapter — the filters' machine (?filtres; punk: machine.ts, #filters) opened under the
// top bar, until the panels' lot draws C-Filtres in the shell's side host and deletes this file.
// Its × and Escape close it: the route closes with it.
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, _params: unknown, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  let leaving = false;
  legacy.filters.onOpened = (opened) => {
    if (!opened && !leaving) void ctx.close();
  };
  legacy.filters.setOpened(true);
  return {
    unmount() {
      leaving = true;
      legacy.filters.onOpened = () => {};
      legacy.filters.setOpened(false);
    },
  };
}
