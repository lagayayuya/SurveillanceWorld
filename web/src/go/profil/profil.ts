// A public profile (board G-Profil) at ?profil=<pseudonym>, in the shell's page host: since
// when, this month's rank and points, the cameras, the towns; the badges earned; the towns with
// their coats of arms (go/data.ts blason) and counts, each a link to its commune; the cameras
// (the account page's inventory and filter). GET /api/profile answers 404 for a private, an
// unknown or a closed account alike: one « introuvable » state. Anyone may open it.
import { t } from "../../i18n";
import { endFirstLoad } from "../../loading";
import medalParts from "../badges/medal.html?raw";
import "../badges/medal.css";
import { FAMILIES, medal, roman } from "../badges/medal.ts";
import "../compte/compte.css";
import { fillShapes, inventoryVals, summaryVals } from "../compte/compte.ts";
import { bigName, INV_LIMIT, type Inventory, month, n, type Which } from "../compte/model.ts";
import { mountPlan } from "../compte/planview.ts";
import { blason } from "../data.ts";
import { mount as mountView, parseParts, View } from "../dc.ts";
import { mountMissing } from "../pages/missing.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import template from "./profil.html?raw";
import "./profil.css";

type Place = { code: string; name: string; cameras: number };
export type Profile = {
  pseudonym: string;
  since: string | null;
  points: { total: number; month: number };
  rank: { month: number | null; all: number | null; period: string } | null;
  badges: Record<string, number>;
  cameras: number;
  towns: Place[];
  communes: Place[];
  inventory?: Inventory;
};

type State = {
  d: Profile | null;
  waiting: boolean;
  error: string | null;
  which: Which;
  invBusy: boolean;
  /** The coats of arms' addresses (null: none, the empty shield), by town code. */
  arms: Record<string, string | null>;
};
type Props = { ctx: Ctx; pseudonym: string; onGone: () => void };

class Profil extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      d: null,
      waiting: true,
      error: null,
      which: "all",
      invBusy: false,
      arms: {},
    };
  }

  live = true;
  private asked = 0;

  async load(which: Which = this.state.which): Promise<void> {
    const ask = ++this.asked;
    if (this.state.d) this.setState({ which, invBusy: true });
    else this.setState({ which, waiting: true, error: null });
    const q = new URLSearchParams({
      pseudonym: this.props.pseudonym,
      which,
      limit: String(INV_LIMIT),
    });
    try {
      const d = await this.props.ctx.call<Profile>("GET", `/api/profile?${q}`);
      if (!this.live || ask !== this.asked) return;
      this.setState({ d, waiting: false, invBusy: false });
      this.props.ctx.host.label(t("go.profil.label", { name: d.pseudonym }));
      void this.loadArms(d.towns);
    } catch (e) {
      if (!this.live || ask !== this.asked) return;
      const status = (e as { status?: number }).status;
      // A private, unknown or closed account alike (404, 422): the « introuvable » screen.
      if (status === 404 || status === 422) {
        this.props.onGone();
        return;
      }
      this.setState({
        waiting: false,
        invBusy: false,
        which: this.state.d?.inventory?.which ?? "all",
        error: this.state.d ? null : t(navigator.onLine ? "go.profil.error" : "go.profil.offline"),
      });
    }
  }

  private async loadArms(towns: Place[]): Promise<void> {
    const got = await Promise.all(towns.map(async (p) => [p.code, await blason(p.code)] as const));
    if (this.live) this.setState({ arms: Object.fromEntries(got) });
  }

  private nav(change: Record<string, string | null>) {
    return (e: { preventDefault(): void; ctrlKey?: boolean; metaKey?: boolean }) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      void this.props.ctx.go(change);
    };
  }

  renderVals() {
    const ctx = this.props.ctx;
    const s = this.state;
    const d = s.d;
    return {
      t: {
        loading: t("go.profil.loading"),
        retry: t("go.compte.retry"),
        summary: t("go.profil.summary"),
        badges: t("go.profil.badges"),
        townsTitle: t("go.profil.towns_title"),
        invTitle: t("go.profil.cameras_title"),
        filter: t("go.compte.inv.filter"),
      },
      busy: s.waiting,
      waiting: s.waiting && !d,
      error: s.error,
      retry: () => void this.load(),
      d: d ? this.figures(d) : null,
      inv: d
        ? inventoryVals(ctx, d.inventory, d.cameras, {
            which: s.which,
            busy: s.invBusy,
            pick: (w) => void this.load(w),
            nav: (c) => this.nav(c),
          })
        : null,
    };
  }

  private figures(d: Profile) {
    const badges = FAMILIES.filter((f) => (d.badges[f] ?? 0) > 0).map((f) => ({
      ...medal(f, d.badges[f], 46),
      name: t(`go.badges.family.${f}`),
      roman: roman(d.badges[f]),
    }));
    const places = d.towns.map((p) => {
      const src = this.state.arms[p.code] ?? null;
      return {
        name: p.name,
        cameras: n(p.cameras),
        after: t("go.profil.town_cameras", { n: p.cameras }),
        src,
        empty: !src,
        href: this.props.ctx.href({ insee: p.code }),
        open: this.nav({ insee: p.code }),
      };
    });
    return {
      since: d.since ? t("go.profil.since", { month: month(d.since, "long") }) : t("go.profil.tag"),
      title: d.pseudonym,
      pt: bigName(d.pseudonym),
      // The API gives no rank of an account that is not in the leaderboard.
      sum: summaryVals({
        rank: d.rank,
        points: d.points.total,
        cameras: d.cameras,
        places: d.towns.length,
        placesWord: "go.profil.towns",
      }),
      badges: badges.length ? badges : null,
      places: places.length ? places : null,
      placesCount: t("go.compte.inv.count", { n: n(places.length) }),
    };
  }

  componentWillUnmount(): void {
    this.live = false;
  }
}

const NO_CAMERA: never[] = [];
const NO_ROW: never[] = [];

const PARTS = parseParts(`${medalParts}\n${template}`);

export async function mount(host: HTMLElement, params: Params, ctx: Ctx): Promise<Mounted> {
  const pseudonym = params.profil ?? "";
  ctx.host.label(t("go.profil.label", { name: pseudonym }));
  endFirstLoad();
  let missing: Mounted | null = null;
  // The API's 404: the shared « introuvable » screen in the page's place (pages/missing.ts).
  const onGone = () => {
    plan?.unmount();
    plan = null;
    m.unmount();
    missing = mountMissing(host, ctx, "profil");
  };
  // The same plan as the account's (the board's middle column), without a place on it: her
  // communes and how many cameras each, as the profile says them.
  let plan: ReturnType<typeof mountPlan> | null = null;
  const m = mountView(host, Profil, { ctx, pseudonym, onGone }, template, {
    parts: PARTS,
    afterRender: (root) => {
      fillShapes(root);
      const box = root.querySelector<HTMLElement>("[data-go='profil.plan']");
      if (!box) return; // the first render, before the figures
      plan ??= mountPlan(box, ctx, { words: "go.profil.plan", own: false }, fillShapes);
      const d = m.view.state.d;
      if (d) plan.feed({ communes: d.communes, cameras: NO_CAMERA, near: NO_ROW });
    },
  });
  void m.view
    .load()
    .then(() =>
      requestAnimationFrame(() =>
        host.querySelector<HTMLElement>("[data-go='profil.title']")?.focus({ preventScroll: true }),
      ),
    );
  return {
    unmount() {
      plan?.unmount();
      (missing ?? m).unmount();
    },
  };
}
