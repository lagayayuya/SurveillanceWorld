// The welcome (boards V-Accueil, V-Accueil-tel): a dialog over the map of France on a first
// visit (`?accueil`, opened by main.ts when this device has not seen it; any time at that
// address): the logo, the name, « Surveillez-les tous ! », the search field (its text opens the
// search, `?q=`), « ◎ autour de moi » (the map's own « me localiser »), one figure, the cameras
// the served build holds (/data/jeu/tables.json, go/data.ts; « non lu » without it), « la carte → »,
// « + ajouter une caméra » (the map's own add) and « créer un compte » (the sign-in), absent while
// contributions are closed or the API does not answer (the map withdraws its add then) — and the
// sign-up while signed in —, « kesako ? » (« le projet »).
// Under the bar on a wide screen, the whole screen on a phone. The shell's modal host: focus
// kept inside, Escape, ✕ and a click outside close it, back to the map. The visit is kept on
// the device (visit.ts). Test hooks: data-go="accueil.*".
import { settled } from "../../account/session.ts";
import { hitWhenShown } from "../../hit.ts";
import { t } from "../../i18n.ts";
import { isPhone, PHONE_QUERY } from "../../layout.ts";
import { mode, onTheme } from "../../theme.ts";
import { pressAdd } from "../addbutton.ts";
import { tables } from "../data.ts";
import { mount as dcMount, type Handler, View } from "../dc.ts";
import { int } from "../numbers.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import "./accueil.css";
import { LOGO_PARTS, logoVals } from "./logo.ts";
import template from "./template.html?raw";
import { remember } from "./visit.ts";

/** The welcome's figure: the cameras of the build, « non lu » when unknown. */
export function cameraCount(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? int(n) : t("go.accueil.unread");
}

type Props = { ctx: Ctx };
type State = { count: string; phone: boolean; mode: ReturnType<typeof mode>; answers: boolean };

class Accueil extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { count: "", phone: isPhone(), mode: mode(), answers: true };
  }
  renderVals() {
    const { ctx } = this.props;
    const go =
      (change: Record<string, string | null>): Handler =>
      (e) => {
        e.preventDefault();
        void ctx.go(change);
      };
    const signed = ctx.session().state === "signed";
    return {
      t: {
        dialog: t("go.accueil.dialog", { app: t("app.name") }),
        close: t("go.accueil.close"),
        sub: t("go.accueil.sub"),
        placeholder: t(this.state.phone ? "go.accueil.search_phone" : "go.accueil.search"),
        searchLabel: t("go.accueil.search"),
        searchGo: t("go.accueil.search_go"),
        near: t("go.accueil.near"),
        count: t("go.accueil.count"),
        map: t("go.accueil.map"),
        add: t("go.accueil.add"),
        signup: t("go.accueil.signup"),
        projet: t("go.accueil.projet"),
      },
      name: t("app.name"),
      logo: logoVals(
        this.state.mode,
        "accueil",
        this.state.phone ? 74 : 93,
        this.state.phone ? 96 : 120,
        t("app.name"),
      ),
      count: this.state.count,
      contributions: ctx.site.contributions && this.state.answers,
      signup: !signed,
      mapHref: ctx.href({}),
      signupHref: ctx.href({ compte: "connexion" }),
      projetHref: ctx.href({ projet: "" }),
      outside: (e: Parameters<Handler>[0]) => {
        if (e.target === e.currentTarget) void ctx.close();
      },
      close: () => void ctx.close(),
      toMap: (e: Parameters<Handler>[0]) => {
        e.preventDefault();
        void ctx.close();
      },
      // « me localiser », the map's own button (the shell's), once the welcome is gone.
      near: (e: Parameters<Handler>[0]) => {
        e.preventDefault();
        void ctx.close().then(() => shellButton("shell.locate")?.click());
      },
      // The map's own add (participate/index.ts), once the welcome is gone.
      add: (e: Parameters<Handler>[0]) => {
        e.preventDefault();
        void ctx.close().then(pressAdd);
      },
      toSignup: go({ compte: "connexion" }),
      toProjet: go({ projet: "" }),
    };
  }
}

const shellButton = (hook: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-go='${hook}']`);

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  remember();
  // The site's counter of welcomes (hit.ts), once the page is shown.
  hitWhenShown("welcome");
  ctx.host.label(t("go.accueil.dialog", { app: t("app.name") }));
  const m = dcMount(host, Accueil, { ctx }, template, { parts: LOGO_PARTS });
  let live = true;
  void tables().then((tb) => {
    if (live) m.view.setState({ count: cameraCount(tb?.cameras) });
  });
  // Who is signed in, once asked: no answer at all, nothing can be added nor signed up for.
  const heard = () => m.view.setState({ answers: ctx.session().state !== "unknown" });
  let unheard = () => {};
  void settled().then(() => {
    if (live) unheard = ctx.onSession(heard);
  });
  const phone = window.matchMedia(PHONE_QUERY);
  const onPhone = () => m.view.setState({ phone: isPhone() });
  phone.addEventListener("change", onPhone);
  onTheme(
    () => m.view.setState({ mode: mode() }),
    () => live,
  );
  const form = host.querySelector<HTMLFormElement>("[data-go='accueil.search']");
  const onSubmit = (e: Event) => {
    e.preventDefault();
    const q = (form?.elements.namedItem("q") as HTMLInputElement | null)?.value.trim() ?? "";
    void ctx.go(q ? { q } : { q: "" });
  };
  form?.addEventListener("submit", onSubmit);
  host.querySelector<HTMLElement>("[data-go='accueil.dialog']")?.focus({ preventScroll: true });
  return {
    unmount() {
      live = false;
      unheard();
      phone.removeEventListener("change", onPhone);
      form?.removeEventListener("submit", onSubmit);
      m.unmount();
    },
  };
}
