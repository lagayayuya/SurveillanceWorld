// Legacy adapter — the account's screen (?compte; punk: account/index.ts, profile/*) in #sheet,
// its sign-in when signed out, until the account's lot draws G-Compte as a full page and
// deletes this file.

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
