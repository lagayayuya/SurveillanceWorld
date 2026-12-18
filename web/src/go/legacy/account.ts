// Legacy adapter — the older account sheet (?compte=osm: account/index.ts, profile/*, in
// #sheet) for what « réglages » (go/compte/reglages.ts) does not draw yet: the publication on
// OpenStreetMap (its consent) and the password's change. Deleted once those are drawn.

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
