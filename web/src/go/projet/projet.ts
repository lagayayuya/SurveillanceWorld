// « le projet » (boards V-Projet-carte, V-Projet-carte-tel): a full page under the bar (`?projet`,
// the bar's « (?) » and the welcome's « kesako ? »): the logo and the name, four numbered sections
// (why the site, reading the map, taking part, the roadmap), three questions, the legal pages.
// Its texts are the boards' as they are (catalogue `go.projet.*`, text.ts); its figures come from
// the game's rules (the points of an add and of a detail, go/game/rules.json); the drawings are
// pictograms. On a phone, sections 02 to 04 and the questions fold (`[+]` at the title's right,
// a real button with aria-expanded), section 01 open. The contact link is the build's address
// (legal/contact.ts), the bare word without one. Test hooks: data-go="projet.*".
import { t } from "../../i18n.ts";
import { isPhone, PHONE_QUERY } from "../../layout.ts";
import { CONTACT } from "../../legal/contact.ts";
import { mode, onTheme } from "../../theme.ts";
import { LOGO_PARTS, logoVals } from "../accueil/logo.ts";
import { nameParts } from "../brand.ts";
import { mount as dcMount, type Handler, View } from "../dc.ts";
import { RULES } from "../game/rules.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import "./projet.css";
import template from "./template.html?raw";
import { joined, mailLink, marked, plus } from "./text.ts";

/** What folds on a phone: the four sections and the three questions; 01 open at first. */
const FOLDS = ["why", "map", "join", "road", "use", "data", "ai"] as const;
type Fold = (typeof FOLDS)[number];

type Props = { ctx: Ctx };
type State = { phone: boolean; mode: ReturnType<typeof mode>; open: Record<Fold, boolean> };

const k = (key: string) => t(`go.projet.${key}`);

class Projet extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    const open = Object.fromEntries(FOLDS.map((f) => [f, f === "why"])) as Record<Fold, boolean>;
    this.state = { phone: isPhone(), mode: mode(), open };
  }
  renderVals() {
    const { ctx } = this.props;
    const { phone, open } = this.state;
    const app = t("app.name");
    const go =
      (change: Record<string, string | null>): Handler =>
      (e) => {
        e.preventDefault();
        void ctx.go(change);
      };
    const why = (n: number) =>
      marked(t(`go.projet.why.${n}`, { app, mail: "{mail}" }), mailLink(CONTACT, k("why.mail")));
    const fold = Object.fromEntries(FOLDS.map((f) => [f, phone && !open[f] ? "f9" : ""]));
    const sign = Object.fromEntries(FOLDS.map((f) => [f, k(open[f] ? "fold" : "unfold")]));
    const legal = (page: string) => ctx.href({ page });
    return {
      t: {
        home: k("home"),
        page: k("page"),
        why: k("why"),
        map: k("map"),
        mapLead: k("map.lead"),
        france: k("map.france"),
        density: k("map.density"),
        densityText: k("map.density_text"),
        commune: k("map.commune"),
        filmed: k("map.filmed"),
        filmedText: k("map.filmed_text"),
        street: k("map.street"),
        identify: k("map.identify"),
        recognise: k("map.recognise"),
        detect: k("map.detect"),
        camera: k("map.camera"),
        cameraText: k("map.camera_text"),
        join: k("join"),
        joinLead: k("join.lead"),
        add: k("join.add"),
        addTitle: k("join.add_title"),
        addText: k("join.add_text"),
        complete: k("join.complete"),
        shape: k("join.shape"),
        height: k("join.height"),
        direction: k("join.direction"),
        completeTitle: k("join.complete_title"),
        completeText: k("join.complete_text"),
        progress: k("join.progress"),
        badgesTitle: k("join.badges_title"),
        badgesText: k("join.badges_text"),
        road: k("road"),
        online: k("road.online"),
        dev: k("road.dev"),
        today: k("road.today"),
        roadMap: k("road.map"),
        roadMapText: k("road.map_text"),
        contribute: k("road.contribute"),
        contributeText: k("road.contribute_text"),
        account: k("road.account"),
        accountText: k("road.account_text"),
        index: k("road.index"),
        indexText: k("road.index_text"),
        graph: k("road.graph"),
        graphText: k("road.graph_text"),
        use: k("use"),
        use1: k("use.1"),
        data: k("data"),
        data1: k("data.1"),
        data2: k("data.2"),
        code: k("data.code"),
        ai: k("ai"),
        ai1: k("ai.1"),
        mentions: k("foot.mentions"),
        terms: k("foot.terms"),
        privacy: k("foot.privacy"),
        odbl: k("foot.odbl"),
      },
      name: nameParts(app),
      logo: logoVals(this.state.mode, "projet", 43, 56, app),
      why: {
        left: joined([why(1), why(2), [...why(3), { br: true }, ...why(4)]]),
        right: joined([[...why(5), " ", { span: why(6), cls: "sm" }], why(7)]),
      },
      // An add is worth an empty line's points (its position), a detail a surveyed line's.
      points: { add: plus(RULES.points.empty), complete: plus(RULES.points.surveyed) },
      phone,
      wide: !phone,
      open,
      fold,
      sign,
      toggle: (e: Parameters<Handler>[0]) => {
        const f = e.currentTarget.getAttribute("data-k") as Fold | null;
        if (f && FOLDS.includes(f))
          this.setState((s) => ({ open: { ...s.open, [f]: !s.open[f] } }));
      },
      accueilHref: ctx.href({ accueil: "" }),
      toAccueil: go({ accueil: "" }),
      sourcesHref: legal("sources"),
      toSources: go({ page: "sources" }),
      legal: {
        mentions: legal("mentions-legales"),
        terms: legal("conditions"),
        privacy: legal("confidentialite"),
        sources: legal("sources"),
      },
      toLegal: (e: Parameters<Handler>[0]) => {
        e.preventDefault();
        const page = e.currentTarget.getAttribute("data-page");
        if (page) void ctx.go({ page });
      },
    };
  }
}

/** The stickers of the drawings (go/stickers.ts), in the spans the template keeps for them. */
function stickers(root: Element): void {
  for (const span of root.querySelectorAll<HTMLElement>("[data-sticker]"))
    if (!span.firstChild)
      span.append(stickerSvg("dome", { size: Number(span.dataset.sticker) || 52 }));
}

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  ctx.host.label(k("page"));
  const m = dcMount(host, Projet, { ctx }, template, {
    parts: LOGO_PARTS,
    afterRender: stickers,
  });
  let live = true;
  const phone = window.matchMedia(PHONE_QUERY);
  const onPhone = () => m.view.setState({ phone: isPhone() });
  phone.addEventListener("change", onPhone);
  onTheme(
    () => m.view.setState({ mode: mode() }),
    () => live,
  );
  const title = document.title;
  document.title = `${k("page")} · ${t("app.name")}`;
  host.scrollTop = 0;
  return {
    unmount() {
      live = false;
      document.title = title;
      phone.removeEventListener("change", onPhone);
      m.unmount();
    },
  };
}
