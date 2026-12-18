// Legacy adapter — the account's settings (?compte=reglages: the punk account's sheet,
// account/index.ts, profile/*, in #sheet: export, deletion, sign-out, the OpenStreetMap link
// and publishing), until the account's lot draws G-Reglages and deletes this file. The
// account's page itself is go/compte/.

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
