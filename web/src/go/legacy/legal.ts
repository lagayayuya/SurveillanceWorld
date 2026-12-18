// Legacy adapter — the legal pages (?page=<slug>; punk: legal/index.ts, its dialog over the
// map), until the home's lot draws them as full pages and deletes this file. Its own « → »
// and Escape close it: the route closes with it.
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  const legal = legacy.legal;
  if (!legal) return { unmount() {} };
  const slug = params.page;
  if (!legal.isSlug(slug)) {
    void ctx.close();
    return { unmount() {} };
  }
  legal.openLegal(slug);
  let leaving = false;
  const watch = new MutationObserver(() => {
    if (!leaving && !legal.legalOpen()) {
      watch.disconnect();
      void ctx.close();
    }
  });
  watch.observe(document.body, { childList: true });
  return {
    update(p) {
      if (legal.isSlug(p.page)) legal.openLegal(p.page);
    },
    unmount() {
      leaving = true;
      watch.disconnect();
      legal.closeLegal();
    },
  };
}
