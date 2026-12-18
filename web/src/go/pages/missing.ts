// « introuvable »: what an address names does not exist (no board: « le projet »'s vocabulary,
// as the legal pages). One screen, one sentence per kind: an unknown legal page (`?page=`), a
// camera or a commune absent from the map, a profile private or unknown; « la carte → » back
// to the bare map. A view mounts it in its own host when its subject is not found
// (mountMissing); the legal route does for an unknown slug. Test hooks: data-go="missing.*".
import { t } from "../../i18n.ts";
import { mount as dcMount, type Handler, View } from "../dc.ts";
import type { Ctx, Mounted } from "../views.ts";
import "./pages.css";
import tpl from "./missing.html?raw";

export type MissingKind = "page" | "camera" | "commune" | "profil";

type Props = { ctx: Ctx; kind: MissingKind };

class Missing extends View<Props> {
  renderVals() {
    const { ctx, kind } = this.props;
    const to =
      (change: Record<string, string | null>): Handler =>
      (e) => {
        e.preventDefault();
        void ctx.go(change);
      };
    return {
      t: {
        home: t("go.pages.home"),
        title: t("go.pages.missing.title"),
        text: t(`go.pages.missing.${kind}`),
        map: t("go.pages.missing.map"),
      },
      accueilHref: ctx.href({ accueil: "" }),
      toAccueil: to({ accueil: "" }),
      mapHref: ctx.href({}),
      toMap: to({}),
    };
  }
}

/** « introuvable » for `kind` in `host` (a page host, or a panel's body). */
export function mountMissing(host: HTMLElement, ctx: Ctx, kind: MissingKind): Mounted {
  ctx.host.label(t("go.pages.missing.title"));
  const title = document.title;
  document.title = `${t("go.pages.missing.title")} · ${t("app.name")}`;
  const m = dcMount(host, Missing, { ctx, kind }, tpl);
  host.querySelector<HTMLElement>("[data-go='missing.title']")?.focus({ preventScroll: true });
  return {
    unmount() {
      document.title = title;
      m.unmount();
    },
  };
}
