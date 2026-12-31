// The legal pages (`?page=<slug>`: mentions légales, confidentialité, conditions, sources et
// licences) as full pages in the shell's page host. « Vos données » is board G-Donnees'. No board draws
// the three others: they take « le
// projet »'s vocabulary (V-Projet-carte: the breadcrumb and the page's title, its numbered
// sections' frames, its legal links) and the kit's tokens. Their texts are legal/pages.ts's
// (which part shows when: contributions open, the publisher given, publishing offered, the
// index built), the contact the build's address (legal/contact.ts). « Sources et licences »
// ends its coats of arms' section with their credits, read on demand (once that page is shown)
// from /data/blasons/attributions.json (go/data.ts), searched, shown a hundred at a time. Test hooks:
// data-go="pages.*".
import { siteConfig } from "../../config.ts";
import { t } from "../../i18n.ts";
import { SITE_INDEX } from "../../index-flag.ts";
import { CONTACT } from "../../legal/contact.ts";
import { pageHref, template } from "../../legal/index.ts";
import {
  isSlug,
  type Look,
  page,
  type Shown,
  SLUGS,
  type Slug,
  shownSections,
} from "../../legal/pages.ts";
import { type BlasonCredits, credits } from "../data.ts";
import { mount as dcMount, type Handler, View } from "../dc.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import { mountMissing } from "./missing.ts";
import "./pages.css";
import tpl from "./legal.html?raw";
import {
  type CreditRow,
  creditRich,
  creditRows,
  type LegalEnv,
  legalRich,
  searchCredits,
} from "./text.ts";

const CNIL = "https://www.cnil.fr/fr/plaintes";
const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
/** The third-party licence notices, a text file the build writes beside the page
 * (web/scripts/licences.mjs). */
const NOTICES = `${import.meta.env.BASE_URL}licences.txt`;
/** Credits shown at once, then as many more each time. */
const STEP = 100;

/** What the site is now: whether each condition holds. */
const shown = (armorial: boolean): Shown => {
  const c = siteConfig();
  return {
    open: c.contributions,
    publisher: c.publisher !== null,
    publish: c.publish,
    index: SITE_INDEX,
    armorial,
  };
};

const env = (): LegalEnv => ({
  contact: CONTACT,
  fallback: t("legal.contact.fallback"),
  publisher: siteConfig().publisher,
  out: {
    cnil: { href: CNIL, text: t("legal.link.cnil") },
    osm: { href: OSM_COPYRIGHT, text: t("legal.link.osm") },
    notices: { href: NOTICES, text: t("legal.link.notices") },
  },
  page: (slug) =>
    isSlug(slug) ? { href: pageHref(slug), text: t(`${page(slug).key}.nav`) } : null,
});

type Props = { ctx: Ctx; slug: Slug };
/** `lost`: the credits were asked and did not come. */
type State = { slug: Slug; rows: CreditRow[]; lost: boolean; count: number; q: string };

class Legal extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { slug: props.slug, rows: [], lost: false, count: STEP, q: "" };
  }
  renderVals() {
    const { ctx } = this.props;
    const { slug, rows, lost, count, q } = this.state;
    const found = searchCredits(rows, q);
    const p = page(slug);
    const e = env();
    const sections = shownSections(p, shown(rows.some((r) => r.credit.source === "armorial"))).map(
      (s) => ({
        look: s.look,
        id: `go-pages-${s.key.split(".").slice(1).join("-")}`,
        h: t(`${s.key}.h`),
        ps: s.paragraphs.map((x) => legalRich(template(x.key), e)),
        credits: s.key === "legal.sources.blasons",
      }),
    );
    const of = (look: Look | undefined) => sections.filter((s) => s.look === look);
    const words = {
      commons: t("go.pages.commons"),
      modified: t("go.pages.modified"),
      armorial: t("go.pages.armorial"),
      armorialModified: t("go.pages.armorial_modified"),
      departement: (name: string) => t("go.pages.departement", { name }),
    };
    return {
      t: {
        home: t("go.pages.home"),
        nav: t("legal.nav"),
        detail: t("go.pages.detail"),
        credits: t("go.pages.credits"),
        more: t("go.pages.more"),
        search: t("go.pages.search"),
        lost: t("go.pages.credits_lost"),
      },
      title: t(`${p.key}.title`),
      pages: SLUGS.map((s) => ({
        href: pageHref(s),
        text: t(`${page(s).key}.nav`),
        current: s === slug ? "page" : null,
      })),
      here: t(`${p.key}.nav`),
      brief: of("brief"),
      plain: of("plain"),
      detail: of("detail"),
      hasDetail: of("detail").length > 0,
      cards: of(undefined),
      hasCredits: rows.length > 0,
      lost,
      q,
      type: ((ev) => this.setState({ q: ev.value, count: STEP })) as Handler,
      found: t("go.pages.found", { n: found.length }),
      credits: found.slice(0, count).map((r) => creditRich(r, words)),
      more: found.length > count,
      showMore: () => this.setState({ count: count + STEP }),
      accueilHref: ctx.href({ accueil: "" }),
      toAccueil: ((ev) => {
        ev.preventDefault();
        void ctx.go({ accueil: "" });
      }) as Handler,
    };
  }
}

export function mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const slug = params.page;
  // An unknown page: not one of the four.
  if (!isSlug(slug)) return mountMissing(host, ctx, "page");
  const title = document.title;
  const m = dcMount(host, Legal, { ctx, slug }, tpl);
  let live = true;
  let asked = false;
  const show = (s: Slug) => {
    ctx.host.label(t(`${page(s).key}.title`));
    document.title = `${t(`${page(s).key}.title`)} · ${t("app.name")}`;
    host.scrollTop = 0;
    if (s === "sources" && !asked) {
      asked = true;
      void credits().then((c: BlasonCredits | null) => {
        if (live) m.view.setState({ rows: creditRows(c), lost: !c });
      });
    }
  };
  show(slug);
  // The focus on the title: a screen reader starts at the page, a keyboard from its top.
  host.querySelector<HTMLElement>("[data-go='pages.title']")?.focus({ preventScroll: true });
  return {
    update(p) {
      if (!isSlug(p.page)) return;
      m.view.setState({ slug: p.page, count: STEP, q: "" });
      show(p.page);
      host.querySelector<HTMLElement>("[data-go='pages.title']")?.focus({ preventScroll: true });
    },
    unmount() {
      live = false;
      document.title = title;
      m.unmount();
    },
  };
}
