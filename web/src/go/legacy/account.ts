// Legacy adapter — the account's screen (?compte; punk: account/index.ts, profile/*) in #sheet,
// its sign-in when signed out, until the account's lot draws G-Compte as a full page and
// deletes this file.
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, _params: unknown, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  legacy.account?.open();
  return {
    unmount() {
      legacy.release("account");
    },
  };
}
