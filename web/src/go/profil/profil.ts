// A public profile (board G-Profil) at ?profil=<pseudonym>, in the shell's page host: since
// when, this month's rank and points, the cameras, the towns; the badges earned; the towns with
// their coats of arms (go/data.ts blason) and counts, each a link to its commune; the cameras
// (the account page's inventory and filter), and on the account page's plan: where they stand when
// the account chose « public » having been told so, else how many in each town. GET /api/profile
// answers 404 for a private, an unknown or a closed account alike: one « introuvable » state.
// Anyone may open it. Its owner may make it private at any time: nothing of it is kept, neither
// while the tab is away nor for Back, and it is asked again.

import { pseudonym, settled } from "../../account/session";
import { t } from "../../i18n";
import { PHONE_QUERY } from "../../layout";
import { endFirstLoad } from "../../loading";
import { noNet } from "../../offline/net.ts";
import medalParts from "../badges/medal.html?raw";
import "../badges/medal.css";
import { FAMILIES, medal, roman } from "../badges/medal.ts";
import "../compte/bar.css";
import "../compte/compte.css";
import { shield } from "../blason.ts";
import { fillShapes, inventoryVals, invFailed, summaryVals } from "../compte/compte.ts";
import { keeper } from "../compte/kept.ts";
import {
  bigName,
  INV_LIMIT,
  type InvCamera,
  type Inventory,
  month,
  n,
  type Which,
} from "../compte/model.ts";
import { mountPlan, type PlanKept } from "../compte/planview.ts";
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
  /** Its cameras say where they stand (`inventory.cameras[].at`): its account chose « public »
   * having been told. Else the plan says how many per town; the list opens each at its place
   * either way. */
  places?: true;
};

type State = {
  d: Profile | null;
  waiting: boolean;
  error: string | null;
  which: Which;
  invBusy: boolean;
  invFailed: string | null;
  /** The coats of arms' addresses (null: none, the empty shield), by town code. */
  arms: Record<string, string | null | undefined>;
  phone: boolean;
  /** One's own profile, private. */
  own: boolean;
};
/** What Back is given: how it was looked at, nothing of what the profile says. */
type Shown = Pick<State, "which"> & { plan: PlanKept | null };
type Props = { ctx: Ctx; pseudonym: string; back: Shown | null; onGone: () => void };

class Profil extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      d: null,
      waiting: true,
      error: null,
      which: props.back?.which ?? "all",
      invBusy: false,
      invFailed: null,
      arms: {},
      phone: matchMedia(PHONE_QUERY).matches,
      own: false,
    };
  }

  live = true;
  private asked = 0;

  /** Nothing of the profile stays, on the screen or in memory; an answer on its way is dropped. */
  forget(): void {
    this.asked++;
    this.setState({
      d: null,
      waiting: true,
      error: null,
      own: false,
      arms: {},
      invBusy: false,
      invFailed: null,
    });
  }

  async load(which: Which = this.state.which): Promise<void> {
    const ask = ++this.asked;
    if (this.state.d) this.setState({ which, invBusy: true, invFailed: null });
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
        // One's own, private: the API answers it as anybody's (never whose it is); the page
        // knows who is signed in, and says so to her alone.
        const s = await settled();
        if (!this.live || ask !== this.asked) return;
        const own = s.state === "signed" ? pseudonym(s.me).toLowerCase() : null;
        if (own === this.props.pseudonym.toLowerCase())
          this.setState({ waiting: false, invBusy: false, d: null, own: true });
        else this.props.onGone();
        return;
      }
      this.setState({
        waiting: false,
        invBusy: false,
        which: this.state.d?.inventory?.which ?? "all",
        invFailed: this.state.d ? invFailed() : null,
        error: this.state.d ? null : t(noNet() ? "go.profil.offline" : "go.profil.error"),
      });
    }
  }

  private async loadArms(towns: Place[]): Promise<void> {
    // Each town's on its own: one that does not answer holds no other back.
    await Promise.all(
      towns.map(async (p) => {
        const src = await blason(p.code);
        if (this.live) this.setState({ arms: { ...this.state.arms, [p.code]: src } });
      }),
    );
  }

  private nav(change: Record<string, string | null>) {
    return (e: { preventDefault(): void }) => {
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
      own: s.own
        ? {
            text: t("go.profil.private"),
            link: t("go.profil.private_link"),
            href: ctx.href({ compte: "reglages" }),
            open: this.nav({ compte: "reglages" }),
          }
        : null,
      retry: () => void this.load(),
      // On a phone the plan is read where it is seen: after the figures, before the lists.
      planFirst: s.phone,
      planBeside: !s.phone,
      d: d ? this.figures(d) : null,
      inv: d
        ? inventoryVals(ctx, d.inventory, d.cameras, {
            which: s.which,
            busy: s.invBusy,
            failed: s.invFailed,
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
      const src = this.state.arms[p.code];
      return {
        name: p.name,
        cameras: n(p.cameras),
        after: t("go.profil.town_cameras", { n: p.cameras }),
        ...shield(src, p.name),
        href: this.props.ctx.href({ insee: p.code }),
        open: this.nav({ insee: p.code }),
      };
    });
    return {
      since: d.since ? t("go.profil.since", { month: month(d.since, "long") }) : t("go.profil.tag"),
      title: d.pseudonym,
      pt: bigName(d.pseudonym, this.state.phone ? 0.658 : 0.818), // the boards' sizes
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

const NO_CAMERA: InvCamera[] = [];
const NO_ROW: never[] = [];

const PARTS = parseParts(`${medalParts}\n${template}`);

export async function mount(host: HTMLElement, params: Params, ctx: Ctx): Promise<Mounted> {
  const pseudonym = params.profil ?? "";
  ctx.host.label(t("go.profil.label", { name: pseudonym }));
  endFirstLoad();
  let missing: Mounted | null = null;
  // The API's 404: the shared « introuvable » screen in the page's place (pages/missing.ts).
  const onGone = () => {
    document.removeEventListener("visibilitychange", seen);
    plan?.unmount();
    plan = null;
    m.unmount();
    missing = mountMissing(host, ctx, "profil");
  };
  // The same plan as the account's (the board's middle column): her towns, her cameras as the
  // list below gives them; nothing to do around them.
  let plan: ReturnType<typeof mountPlan> | null = null;
  const kept = keeper<Shown>(host, `profil ${pseudonym}`);
  let place = kept.back?.plan ?? null;
  // Where it was read, to be put back once it is drawn again: its scroll, and for a return by
  // Back the control used.
  let restore: "back" | "tab" | null = kept.back ? "back" : null;
  // What had the keyboard when the tab was left.
  let left: ReturnType<typeof kept.hold> = null;
  const head = (hook: string) => host.querySelector<HTMLElement>(`[data-go='${hook}']`);
  const toHead = () => (head("profil.cameras-title") ?? head("profil.title"))?.focus();
  // A pin waited for at the tab's return, and the wait for the others to stand.
  let pinned = false;
  let lost = 0;
  /** Pins stand and the one waited for is not among them (its cameras apart now, or no place
   * said any more, a sign alone): the list's head. A moment first: the map gathers them again
   * as it takes its view. */
  const missed = (root: Element) => {
    if (!pinned || !root.querySelector(".pin")) return;
    clearTimeout(lost);
    lost = window.setTimeout(() => {
      pinned = false;
      if (kept.giveUp()) toHead();
    }, 600);
  };
  const giveBack = () => {
    if (!left) return;
    const { hook, cam } = left;
    const gone = cam !== null && !m.view.state.d?.inventory?.cameras.some((c) => c.camera === cam);
    // The plan's pins are drawn later: waited for.
    const later = hook.startsWith("compte.plan") && !gone;
    pinned = false;
    if (kept.refocus(later)) return;
    // No longer there: the list's head.
    if (!later) return toHead();
    pinned = true;
    if (plan) missed(plan.box);
  };
  const drawn = (root: Element) => {
    fillShapes(root);
    kept.again();
    missed(root);
  };
  // Whose places the plan mounted shows.
  let placed = false;
  const feed = () => {
    const d = m.view.state.d;
    if (!d) return;
    const cameras = (placed && d.inventory?.cameras) || NO_CAMERA;
    plan?.feed({ towns: d.towns, cameras, near: NO_ROW });
  };
  const m = mountView(host, Profil, { ctx, pseudonym, back: kept.back, onGone }, template, {
    parts: PARTS,
    afterRender: (root) => {
      fillShapes(root);
      const how = restore;
      if (how && root.querySelector("[data-go='profil.summary']")) {
        restore = null;
        requestAnimationFrame(() => {
          kept.scroll();
          if (how === "back") kept.refocus(true);
          else giveBack();
        });
      }
      const box = root.querySelector<HTMLElement>("[data-go='profil.plan']");
      if (!box) return; // the first render, before the figures
      const own = m.view.state.d?.places === true;
      if (plan && (plan.box !== box || placed !== own)) {
        // A phone turned: the plan's other place, the same town. Or its account has chosen
        // since: the other plan.
        place = plan.kept();
        plan.unmount();
        plan = null;
      }
      placed = own;
      const words = own ? "go.profil.places" : "go.profil.plan";
      plan ??= mountPlan(box, ctx, { words, own }, drawn, place);
      feed();
    },
  });
  // The tab left: nothing of the profile stays on it; come back to, it is asked again.
  const seen = () => {
    if (!document.hidden) {
      if (!m.view.state.d) void m.view.load();
      return;
    }
    pinned = false;
    clearTimeout(lost);
    if (m.view.state.d) {
      restore = "tab";
      left = kept.hold();
    }
    place = plan ? plan.kept() : place;
    plan?.unmount();
    plan = null;
    m.view.forget();
  };
  document.addEventListener("visibilitychange", seen);
  void m.view.load().then(() => {
    if (kept.back) return;
    requestAnimationFrame(() =>
      host.querySelector<HTMLElement>("[data-go='profil.title']")?.focus({ preventScroll: true }),
    );
  });
  const phone = matchMedia(PHONE_QUERY);
  const resized = () => m.view.setState({ phone: phone.matches });
  phone.addEventListener("change", resized);
  return {
    unmount() {
      phone.removeEventListener("change", resized);
      document.removeEventListener("visibilitychange", seen);
      clearTimeout(lost);
      kept.leave({ which: m.view.state.which, plan: plan ? plan.kept() : place });
      plan?.unmount();
      (missing ?? m).unmount();
    },
  };
}
