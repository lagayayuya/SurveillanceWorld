// Legacy adapter — the leaderboard (?classement; punk: profile/leaderboard.ts, the account's
// screen once signed in, its sign-in otherwise) in #sheet, until the account's lot draws
// G-Classement as a full page and deletes this file.

import { takeNotice } from "../connexion/land.ts";
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, _params: unknown, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  // Signed out: the sign-in window (go/connexion/) in its place.
  if (legacy.account && !legacy.account.open(takeNotice()))
    queueMicrotask(() => void ctx.go({ compte: "connexion" }, { replace: true }));
  return {
    unmount() {
      legacy.release("account");
    },
  };
}
