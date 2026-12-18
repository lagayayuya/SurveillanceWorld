// Legacy adapter — the welcome panel and its questions (?projet, the bar's « ? »; punk:
// welcome.ts), until the home's lot draws V-Projet as a full page and deletes this file. Its
// own close and Escape close it: the route closes with it.
import type { Ctx, Mounted } from "../views.ts";
import type { LegacyCtx } from "./hooks.ts";

export function mount(_host: HTMLElement, _params: unknown, ctx: Ctx): Mounted {
  const { legacy } = ctx as LegacyCtx;
  const welcome = legacy.welcome;
  if (!welcome) return { unmount() {} };
  welcome.open(false);
  let leaving = false;
  const watch = new MutationObserver(() => {
    if (!leaving && !welcome.isOpen) {
      watch.disconnect();
      void ctx.close();
    }
  });
  watch.observe(document.body, { childList: true });
  return {
    unmount() {
      leaving = true;
      watch.disconnect();
      welcome.close();
    },
  };
}
