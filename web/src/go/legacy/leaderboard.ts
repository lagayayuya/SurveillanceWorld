// Legacy adapter — the leaderboard (?classement; punk: profile/leaderboard.ts, the account's
// screen once signed in, its sign-in otherwise) in #sheet, until the account's lot draws
// G-Classement as a full page and deletes this file.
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
