// Legacy adapter — signing in (?compte=connexion) and the password form (?compte=motdepasse,
// which account.land() opens as the page starts; punk: account/index.ts, account/osm.ts) in
// #sheet, until the panels' lot draws C-Connexion and C-Pseudo in the shell's modal and
// deletes this file.
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  if (params.compte === "connexion") legacy.account?.open();
  return {
    unmount() {
      legacy.release("account");
    },
  };
}
