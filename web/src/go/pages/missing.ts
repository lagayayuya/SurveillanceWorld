// « introuvable »: what an address names does not exist (no board: « le projet »'s vocabulary,
// as the legal pages). One screen, one sentence per kind: an unknown legal page (`?page=`), a
// camera or a commune absent from the map, a profile private or unknown; « la carte → » back
// to the bare map. A view mounts it in its own host when its subject is not found
// (mountMissing); the legal route does for an unknown slug. And « pas de réponse » (`offline`): a
// screen whose code did not come (no network, or a version of the site replaced since the page
// was opened): its « réessayer » asks for the lost files again and, once the site answers, loads
// the address again, since a browser keeps the failed import for as long as the page lives. Test
// hooks: data-go="missing.*".
import { t } from "../../i18n.ts";
import { mount as dcMount, type Handler, View } from "../dc.ts";
import type { Ctx, Mounted } from "../views.ts";
import "./pages.css";
import tpl from "./missing.html?raw";

export type MissingKind = "page" | "camera" | "commune" | "overseas" | "profil" | "offline";

type Props = { ctx: Ctx; kind: MissingKind; panel: boolean };

const titleOf = (kind: MissingKind): string =>
  t(kind === "offline" ? "go.pages.missing.offline_title" : "go.pages.missing.title");

// The files a screen asked for that did not come (the links its import adds to the page).
const lost = new Set<string>();
document.addEventListener(
  "error",
  (e) => {
    if (e.target instanceof HTMLLinkElement) lost.add(e.target.href);
  },
  true,
);

/** The site answers again, the lost files read past the browser's memory of their failure (the
 * iPhone's keeps it through a load of the page). False: still no network, and the page stays —
 * loaded again without one, it would be the browser's own error page. */
async function answers(): Promise<boolean> {
  try {
    await fetch("/", { cache: "no-store" });
    await Promise.all([...lost].map((url) => fetch(url, { cache: "reload" })));
    return true;
  } catch {
    return false;
  }
}

type State = { trying: boolean; still: boolean };

class Missing extends View<Props, State> {
  state: State = { trying: false, still: false };

  async retry(): Promise<void> {
    if (this.state.trying) return;
    this.setState({ trying: true, still: false });
    if (await answers()) window.location.reload();
    else this.setState({ trying: false, still: true });
  }

  renderVals() {
    const { ctx, kind, panel } = this.props;
    const to =
      (change: Record<string, string | null>): Handler =>
      (e) => {
        e.preventDefault();
        void ctx.go(change);
      };
    return {
      t: {
        home: t("go.pages.home"),
        title: titleOf(kind),
        text: t(`go.pages.missing.${kind}`),
        map: t("go.pages.missing.map"),
        retry: t("go.compte.retry"),
      },
      // A panel has its own, over its body (mountMissing).
      crumbs: !panel,
      retry: kind === "offline" ? () => void this.retry() : null,
      trying: String(this.state.trying),
      still: this.state.still ? t("go.pages.missing.offline_still") : "",
      accueilHref: ctx.href({ accueil: "" }),
      toAccueil: to({ accueil: "" }),
      mapHref: ctx.href({}),
      toMap: to({}),
    };
  }
}

/** « introuvable » for `kind` in `host` (a page host, or a panel's body). */
export function mountMissing(host: HTMLElement, ctx: Ctx, kind: MissingKind): Mounted {
  ctx.host.label(titleOf(kind));
  const title = document.title;
  document.title = `${titleOf(kind)} · ${t("app.name")}`;
  const panel = host.closest("[data-go='shell.panel']") !== null;
  if (panel)
    ctx.host.crumbs([
      { label: t("go.fiche.crumb_map"), onPick: () => void ctx.go({}) },
      { label: titleOf(kind) },
    ]);
  const m = dcMount(host, Missing, { ctx, kind, panel }, tpl);
  host.querySelector<HTMLElement>("[data-go='missing.title']")?.focus({ preventScroll: true });
  return {
    unmount() {
      document.title = title;
      m.unmount();
    },
  };
}
