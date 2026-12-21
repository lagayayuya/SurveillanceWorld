// The account's page (boards G-Compte, G-Compte-droits, G-Compte-badge): who is signed in,
// this month's rank, points, cameras and communes, the tier with its pending share and the
// next right, the seven badges; « mes droits » and a badge as dialogs over the page (wide)
// or the page itself (phone), at ?compte=droits and ?compte=badges&badge=<family>, so that
// Back closes them. One mounted page for the three addresses (update(params)): the figures
// are asked once (GET /api/me/dashboard). Signed out, the address is the sign-in window's.
import { loadSession, type Me, settled } from "../../account/session";
import { t } from "../../i18n";
import { DETAIL_MIN } from "../../layers";
import { PHONE_QUERY } from "../../layout";
import { endFirstLoad } from "../../loading";
import { tracker } from "../../position";
import { metresBetween } from "../../tracker";
import medalParts from "../badges/medal.html?raw";
import "../badges/medal.css";
import { FAMILIES, type Medal, medal, roman } from "../badges/medal.ts";
import { takeNotice } from "../connexion/land.ts";
import type { Notice } from "../connexion/landing.ts";
import { mount as mountView, parseParts, View } from "../dc.ts";
import { RULES } from "../game/rules.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import template from "./compte.html?raw";
import "./compte.css";
import {
  capital,
  distance,
  NEAR_M,
  rarityBars,
  type TileCamera,
  type Todo,
  todoNear,
} from "./lists.ts";
import { mountReglages } from "./reglages.ts";

// --- the API's answer (pipeline/lacarte/api/game.py, GET /api/me/dashboard) ---------------

type Tier = {
  tier: string;
  points: number;
  rights: string[];
  next: { tier: string; points: number; rights: string[]; missing: number } | null;
};
type Family = { level: number; count: number; next: number | null };
export type Pending = {
  uuid: string;
  camera: string;
  name: string | null;
  points: number;
  published_on: string | null;
  counts_on: string | null;
  waits: string | null;
};
/** A camera of the inventory (game.py inventory): never an address nor a day. */
export type InvCamera = {
  camera: string;
  name: string | null;
  kind: string;
  rarity: string | null;
  commune: { code: string; name: string; town: string; town_name: string } | null;
  surveyed: { n: number; of: number };
  created: boolean;
};
export type Which = "all" | "created" | "modified";
export type Inventory = {
  counts: Record<Which, number>;
  which: Which;
  offset: number;
  limit: number;
  cameras: InvCamera[];
};
export type Dashboard = {
  pseudonym: string;
  since: string | null;
  points: { total: number; month: number; legacy: number; pending: number };
  rank: { month: number | null; all: number | null; period: string; listed: boolean };
  tier: Tier;
  cameras: number;
  communes: { code: string; name: string; cameras: number }[];
  pending: Pending[];
  badges: { earned: number; of: number; families: Record<string, Family>; shapes: string[] };
  inventory?: Inventory;
};

/** The inventory's page: the API's largest (game.py PAGE_MAX), the newest first. */
export const INV_LIMIT = 100;
const WHICH: Which[] = ["all", "created", "modified"];

// --- the words ------------------------------------------------------------------------------

export const month = (ym: string | null, style: "long" | "short"): string => {
  const m = /^(\d{4})-(\d{2})/.exec(ym ?? "");
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  return new Intl.DateTimeFormat("fr-FR", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(d);
};
const day = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
};
export const n = (x: number): string => new Intl.NumberFormat("fr-FR").format(x);

export const tierName = (tier: string): string => t(`go.tiers.${tier}`);
export const rightName = (right: string): string => t(`go.rights.${right}`);
export const familyName = (family: string): string => t(`go.badges.family.${family}`);

/** The tier's bar: the share of the way from this tier to the next one done, and the
 * pending points' share after it (hatched), both in % of the way; the top tier full. */
export function tierBar(
  total: number,
  pending: number,
  tier: Tier,
): { done: number; wait: number } {
  if (!tier.next) return { done: 100, wait: 0 };
  const span = Math.max(1, tier.next.points - tier.points);
  const done = Math.min(100, Math.max(0, ((total - tier.points) / span) * 100));
  const wait = Math.min(100 - done, Math.max(0, (pending / span) * 100));
  return { done: Math.round(done), wait: Math.round(wait) };
}

/** The pending row's line: the day published, what it waits for, the day it counts. */
export function waitLine(p: Pending): string {
  const from = day(p.published_on);
  const what =
    p.waits === "team"
      ? t("go.compte.droits.waits_team")
      : p.waits === "contest"
        ? t("go.compte.droits.waits_contest")
        : p.counts_on
          ? t("go.compte.droits.waits_until", { day: day(p.counts_on) })
          : t("go.compte.droits.waits_confirmation");
  return from ? `${from} · ${what}` : what;
}

/** The pseudonym drawn big (the boards' pixel title with its hatched shadow): its box. */
let titles = 0;
export function bigName(pseudonym: string) {
  titles += 1;
  const text = pseudonym.toUpperCase();
  const w = Math.round((text.length * 49.65 + 9.4) * 10) / 10;
  const pid = `go-pt${titles}`;
  return { text, w, h: 122.2, box: `0 0 ${w} 122.2`, pid, fill: `url(#${pid})` };
}

/** « mes caméras » / « ses caméras » (G-Compte, G-Profil): the filter (toutes / créées /
 * modifiées, the API's counts) and the page of the one chosen, each camera's sticker, « + »
 * when created, its rarity bars, a link to its sheet. */
export function inventoryVals(
  ctx: Ctx,
  inv: Inventory | undefined,
  cameras: number,
  o: {
    which: Which;
    busy: boolean;
    pick: (w: Which) => void;
    nav: (c: Record<string, string | null>) => (e: { preventDefault(): void }) => void;
  },
) {
  const counts = inv?.counts ?? { all: cameras, created: 0, modified: 0 };
  const items = (inv?.cameras ?? []).map((c) => {
    const name = c.name ?? t("go.compte.unnamed");
    const rarity = c.rarity ? t(`go.compte.rarity.${c.rarity}`) : "";
    const how = t(c.created ? "go.compte.inv.was_created" : "go.compte.inv.was_modified");
    return {
      kind: c.kind,
      name,
      created: c.created,
      bars: rarityBars(c.rarity),
      label: [name, how, rarity].filter(Boolean).join(", "),
      href: ctx.href({ cam: c.camera }),
      open: o.nav({ cam: c.camera }),
    };
  });
  return {
    count: t("go.compte.inv.count", { n: n(counts.all) }),
    busy: o.busy,
    filters: WHICH.map((w) => ({
      on: w === o.which ? "on" : "",
      pressed: String(w === o.which),
      text: t(`go.compte.inv.${w}`, { n: n(counts[w]) }),
      label: t(`go.compte.inv.${w}_label`, { n: n(counts[w]) }),
      pick: () => {
        if (w !== o.which || o.busy) o.pick(w);
      },
    })),
    items: items.length ? items : null,
    empty: items.length || o.busy ? null : t("go.compte.inv.none"),
    more:
      inv && inv.cameras.length < counts[o.which]
        ? t("go.compte.inv.more", { n: n(inv.cameras.length), of: n(counts[o.which]) })
        : null,
  };
}

// --- the view -------------------------------------------------------------------------------

type Dialog = { kind: "droits" } | { kind: "reglages" } | { kind: "badge"; family: string } | null;
type State = {
  d: Dashboard | null;
  error: string | null;
  waiting: boolean;
  dialog: Dialog;
  notice: Notice | null;
  phone: boolean;
  /** The inventory's filter, and its page while another filter's is asked. */
  which: Which;
  invBusy: boolean;
  /** « à faire tout près »: no position known (a tap asks it), waiting for it, refused or
   * lost, or the rows (maybe none). */
  near: { state: "ask" | "wait" | "denied" | "fail" | "far" | "rows"; rows: Todo[] };
};
type Props = { ctx: Ctx };

/** The mapped cameras of the map's loaded tiles (the detail archive, from DETAIL_MIN). */
function tileCameras(ctx: Ctx): TileCamera[] {
  const out: TileCamera[] = [];
  for (const f of ctx.map.querySourceFeatures("detail", { sourceLayer: "cameras" })) {
    if (f.geometry.type !== "Point") continue;
    out.push({ lngLat: f.geometry.coordinates as [number, number], props: f.properties ?? {} });
  }
  return out;
}

/** Whether the map has loaded the cameras around `at`: in view, at a zoom that draws them. */
function covers(ctx: Ctx, at: [number, number]): boolean {
  const m = ctx.map;
  return m.getZoom() >= DETAIL_MIN && m.getBounds().contains(at);
}

class Compte extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      d: null,
      error: null,
      waiting: true,
      dialog: null,
      notice: takeNotice(),
      phone: matchMedia(PHONE_QUERY).matches,
      which: "all",
      invBusy: false,
      near: { state: "ask", rows: [] },
    };
  }

  live = true;
  /** The last dashboard asked: an older answer arriving late is dropped. */
  private asked = 0;

  async load(which: Which = this.state.which): Promise<void> {
    const ask = ++this.asked;
    if (this.state.d) this.setState({ which, invBusy: true });
    else this.setState({ which, waiting: true, error: null });
    try {
      const q = `?which=${which}&limit=${INV_LIMIT}`;
      const d = await this.props.ctx.call<Dashboard>("GET", `/api/me/dashboard${q}`);
      if (!this.live || ask !== this.asked) return;
      this.setState({ d, waiting: false, invBusy: false });
      this.props.ctx.host.label(t("go.compte.label"));
    } catch (e) {
      if (!this.live || ask !== this.asked) return;
      const status = (e as { status?: number }).status;
      if (status === 401) {
        // The session ended meanwhile: known again, then the sign-in window.
        await loadSession();
        if (this.live) void this.props.ctx.go({ compte: "connexion" }, { replace: true });
        return;
      }
      this.setState({
        waiting: false,
        invBusy: false,
        which: this.state.d?.inventory?.which ?? "all",
        error: this.state.d ? null : t(navigator.onLine ? "go.compte.error" : "go.compte.offline"),
      });
    }
  }

  // --- « à faire tout près »: the position stays in this page (position.ts keeps it in memory
  // only); the rows come from the map's own tiles, never from the API ------------------------

  /** Where the rows were last computed: a new fix closer than this asks nothing again. */
  private nearAt: [number, number] | null = null;

  /** At mount: a position already known (« Me localiser » on) whose tiles the map holds
   * gives the rows at once; anything else waits for a tap (no prompt at mount). */
  nearAtMount(): void {
    const fix = tracker.fix;
    if (fix && covers(this.props.ctx, fix.lngLat)) this.nearCompute(fix.lngLat);
  }

  /** « me localiser »: the device's position (the browser asks, on this tap only). */
  nearAsk(): void {
    if (!tracker.fix && !tracker.on && !tracker.start()) {
      this.setState({ near: { state: "fail", rows: [] } });
      return;
    }
    this.setState({ near: { state: "wait", rows: [] } });
    this.nearFix();
  }

  /** The tracker changed (a fix, an error, off). The map is never moved from here: its
   * view's requests (the pending proposals', the living layer's) would carry the place. */
  nearFix(): void {
    const s = this.state.near.state;
    if (s !== "wait" && s !== "rows" && s !== "far") return;
    const fix = tracker.fix;
    if (!fix) {
      if (s === "wait" && !tracker.on)
        this.setState({ near: { state: tracker.error === 1 ? "denied" : "fail", rows: [] } });
      return;
    }
    if (s === "rows" && this.nearAt && metresBetween(this.nearAt, fix.lngLat) < 25) return;
    if (covers(this.props.ctx, fix.lngLat)) this.nearCompute(fix.lngLat);
    else this.setState({ near: { state: "far", rows: [] } });
  }

  private nearCompute(at: [number, number]): void {
    const ctx = this.props.ctx;
    this.nearAt = at;
    // The living layer (ctx.live, lot V) hides a camera removed since the build.
    const live = (ctx as { live?: { liveState(id: string): string | null } }).live;
    const rows = todoNear(at, tileCameras(ctx), (id) => live?.liveState(id) === "removed");
    this.setState({ near: { state: "rows", rows } });
  }

  open(dialog: Dialog): void {
    this.setState({ dialog });
  }

  private nav(change: Record<string, string | null>) {
    return (e: { preventDefault(): void; ctrlKey?: boolean; metaKey?: boolean }) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      void this.props.ctx.go(change);
    };
  }

  renderVals() {
    const s = this.state;
    const ctx = this.props.ctx;
    const d = s.d;
    const dlg = d ? s.dialog : null;
    const nav = (c: Record<string, string | null>) => this.nav(c);
    const words = {
      loading: t("go.compte.loading"),
      retry: t("go.compte.retry"),
      classement: t("go.compte.classement"),
      reglages: t("go.compte.reglages"),
      summary: t("go.compte.summary"),
      points: t("go.compte.points"),
      cameras: t("go.compte.cameras"),
      communes: t("go.compte.communes"),
      badges: t("go.compte.badges"),
      add: t("go.compte.add"),
      close: t("go.compte.close"),
      droits: { title: t("go.compte.droits.title") },
      reglagesTitle: t("go.reglages.title"),
      seeDroits: t("go.compte.see_droits"),
      seeBadge: t("go.compte.see_badge"),
      inv: { title: t("go.compte.inv.title"), filter: t("go.compte.inv.filter") },
      near: {
        title: t("go.compte.near.title"),
        info: t("go.compte.near.info"),
        infoText: t("go.compte.near.info_text"),
        group: t("go.compte.near.group"),
      },
    };
    return {
      t: words,
      rootCls: dlg ? " ovl" : "",
      busy: s.waiting,
      waiting: s.waiting && !d,
      noticeAlone: !d,
      error: s.error,
      retry: () => void this.load(),
      d: d ? this.figures(d) : null,
      dlgOpen: Boolean(dlg) && !s.phone,
      notice: s.notice
        ? {
            text: t(s.notice.key, s.notice.params),
            role: s.notice.warn ? "alert" : "status",
            cls: s.notice.warn ? " warn" : "",
          }
        : null,
      hrefClassement: ctx.href({ classement: "" }),
      toClassement: nav({ classement: "" }),
      hrefReglages: ctx.href({ compte: "reglages" }),
      toReglages: nav({ compte: "reglages" }),
      hrefDroits: ctx.href({ compte: "droits" }),
      toDroits: nav({ compte: "droits" }),
      hrefAdd: ctx.href({}),
      toAdd: (e: { preventDefault(): void }) => {
        e.preventDefault();
        void this.add();
      },
      inv: d ? this.inventory(d) : null,
      near: d ? this.nearVals() : null,
      droits: d && dlg?.kind === "droits" ? this.droits(d) : null,
      reglagesDlg: dlg?.kind === "reglages",
      badge: d && dlg?.kind === "badge" ? this.badge(d, dlg.family) : null,
      closeDlg: () => this.closeDialog(),
      backdrop: (e: { target: unknown; currentTarget: unknown }) => {
        if (e.target === e.currentTarget) this.closeDialog();
      },
    };
  }

  closeDialog(): void {
    void this.props.ctx.close({ compte: "" });
  }

  /** « + ajouter une caméra »: the map, then its own add (« ＋ Ajouter »). */
  private async add(): Promise<void> {
    // A step to the bare map (Back comes to the account again), shown before the tap: the
    // add is the map's own (participate/index.ts « ＋ Ajouter », #fab-add, as gap.ts taps it).
    await this.props.ctx.go({});
    (await addButton())?.click();
  }

  private figures(d: Dashboard) {
    const ctx = this.props.ctx;
    const tier = d.tier;
    const bar = tierBar(d.points.total, d.points.pending, tier);
    const next = tier.next;
    const nextRight = next ? rightName(next.rights[0] ?? "") : "";
    const pending = d.points.pending ? t("go.compte.pending", { n: n(d.points.pending) }) : "";
    const rank = d.rank.month;
    return {
      since: d.since ? t("go.compte.since", { month: month(d.since, "long") }) : t("go.compte.tag"),
      title: t("go.compte.title", { name: d.pseudonym }),
      pt: bigName(d.pseudonym),
      rank: rank === null ? "—" : n(rank),
      rankSup: rank === null ? "" : rank === 1 ? t("go.compte.first") : t("go.compte.nth"),
      month: t("go.compte.month", { month: month(d.rank.period, "short") }),
      points: n(d.points.month),
      cameras: n(d.cameras),
      communes: n(d.communes.length),
      tier: {
        name: tierName(tier.tier),
        points: n(d.points.total),
        pending,
        done: bar.done,
        wait: bar.wait,
        at: next ? t("go.compte.next_at", { points: String(next.points) }) : t("go.compte.top"),
        nextRight,
        nextLink: next ? t("go.compte.next_link", { right: nextRight }) : "",
      },
      badgesCount: t("go.compte.badges_count", { n: d.badges.earned, of: d.badges.of }),
      badges: FAMILIES.map((f) => {
        const lv = d.badges.families[f]?.level ?? 0;
        return {
          ...medal(f, lv, 46),
          name: familyName(f),
          roman: roman(lv),
          z: lv ? "" : "z",
          href: ctx.href({ compte: "badges", badge: f }),
          open: this.nav({ compte: "badges", badge: f }),
          // The link's name is its own words (WCAG 2.5.3): « voyeur, niveau I : voir la
          // progression », the hidden words around the shown ones.
          srLevel: lv ? t("go.compte.badge_level") : t("go.compte.badge_none"),
          none: lv ? null : "true",
        };
      }),
    };
  }

  /** « mes caméras »: the filter (toutes / créées / modifiées, the API's counts) and the
   * page of the one chosen, each camera's sticker, « + » when created, its rarity bars. */
  private inventory(d: Dashboard) {
    return inventoryVals(this.props.ctx, d.inventory, d.cameras, {
      which: this.state.which,
      busy: this.state.invBusy,
      pick: (w) => void this.load(w),
      nav: (c) => this.nav(c),
    });
  }

  /** « à faire tout près »: its rows, or the line that says why there are none. */
  private nearVals() {
    const ctx = this.props.ctx;
    const near = this.state.near;
    const rows = near.rows.map((r) => ({
      cls: `hv hl t${r.letter}`,
      kind: r.kind,
      name: capital(t(`go.badges.shape.${r.kind}`)),
      nb: r.what === "complete" ? t("go.compte.near.nb", { n: r.n, of: 6 }) : null,
      dist: distance(r.metres),
      what: t(`go.compte.near.${r.what}`),
      href: ctx.href({ cam: r.id }),
      open: this.nav({ cam: r.id }),
    }));
    const line =
      near.state === "rows"
        ? rows.length
          ? null
          : t("go.compte.near.none", { m: NEAR_M })
        : t(`go.compte.near.${near.state}`);
    return {
      count: near.state === "rows" ? t("go.compte.inv.count", { n: rows.length }) : "",
      rows: rows.length ? rows : null,
      line,
      ask: ["ask", "denied", "fail"].includes(near.state) ? t("go.compte.near.locate") : null,
      tap: () => this.nearAsk(),
    };
  }

  private droits(d: Dashboard) {
    const ctx = this.props.ctx;
    const tiers = RULES.tiers;
    const got = (i: number) => d.points.total >= tiers[i].points || i === 0;
    const cur = tiers.findIndex((x) => x.tier === d.tier.tier);
    return {
      tiers: tiers.map((x, i) => ({
        cls: [got(i) ? "got" : "", i === cur ? "cur" : ""].filter(Boolean).join(" "),
        cur: i === cur ? "true" : null,
        points: String(x.points), // the boards write the thresholds bare (« 1000 »)
        name: tierName(x.tier),
        rights: x.rights.map(rightName).join(", "),
      })),
      pendingTitle: t("go.compte.droits.pending", { n: n(d.points.pending) }),
      pending: d.pending.length
        ? d.pending.map((p) => ({
            name: p.name ?? t("go.compte.unnamed"),
            points: `+${n(p.points)}`,
            when: waitLine(p),
            href: ctx.href({ cam: p.camera }),
            open: this.nav({ cam: p.camera }),
          }))
        : null,
    };
  }

  private badge(d: Dashboard, family: string) {
    const rule = RULES.badges.find((b) => b.family === family);
    if (!rule) return null;
    const f = d.badges.families[family] ?? { level: 0, count: 0, next: rule.thresholds[0] };
    const name = familyName(family);
    const lv = f.level;
    const goal = f.next ?? rule.thresholds[rule.thresholds.length - 1];
    const cameraphile = family === "cameraphile";
    const met = new Set(d.badges.shapes);
    return {
      cls: cameraphile ? " cph" : "",
      label: t("go.badges.dialog_label", { name }),
      medals: [medal(family, lv, 96)],
      title: lv ? `${name} ${roman(lv)}` : name,
      counter: t(`go.badges.counter.${family}`),
      pct: Math.min(100, Math.round((f.count / Math.max(1, goal)) * 100)),
      value: f.next === null ? n(f.count) : `${n(f.count)} / ${n(f.next)}`,
      more:
        f.next === null
          ? null
          : {
              before: t("go.badges.more_before"),
              n: n(f.next - f.count),
              after: t("go.badges.more_after", { name, level: roman(lv + 1) }),
            },
      shapes: cameraphile
        ? RULES.cameraphile_shapes.map((k) => {
            const seen = met.has(k);
            return {
              kind: k,
              met: seen,
              z: seen ? "" : "z",
              no: seen ? "" : " no",
              name: seen ? t(`go.badges.shape.${k}`) : t("go.badges.unmet_name"),
              label: seen ? t(`go.badges.shape.${k}`) : t("go.badges.unmet"),
            };
          })
        : null,
      levels: rule.thresholds.map((at, i) => ({
        ...medal(family, lv > i ? i + 1 : 0, 48),
        got: lv > i ? "got" : "",
        roman: roman(i + 1),
        at: String(at),
      })),
    } satisfies Record<string, unknown> & { medals: Medal[] };
  }

  componentWillUnmount(): void {
    this.live = false;
  }
}

/** The map's « ＋ Ajouter »: not there yet when the page was opened from its address and
 * the map's participation is still loading, so waited for (up to 8 s) rather than missed. */
function addButton(): Promise<HTMLElement | null> {
  const find = () => document.getElementById("fab-add");
  const there = find();
  if (there) return Promise.resolve(there);
  return new Promise((done) => {
    const watch = new MutationObserver(() => {
      const fab = find();
      if (!fab) return;
      watch.disconnect();
      clearTimeout(late);
      done(fab);
    });
    const late = setTimeout(() => {
      watch.disconnect();
      done(null);
    }, 8000);
    watch.observe(document.body, { childList: true, subtree: true });
  });
}

/** The dialog an address asks for. */
function dialogOf(params: Params): Dialog {
  if (params.compte === "droits") return { kind: "droits" };
  // ?compte=osm (the older sheet's address) opens the same dialog.
  if (params.compte === "reglages" || params.compte === "osm") return { kind: "reglages" };
  if (params.compte === "badges" && FAMILIES.includes(params.badge ?? ""))
    return { kind: "badge", family: params.badge as string };
  return null;
}

const PARTS = parseParts(`${medalParts}\n${template}`);

export async function mount(host: HTMLElement, params: Params, ctx: Ctx): Promise<Mounted> {
  ctx.host.label(t("go.compte.label"));
  const s = ctx.session().state === "unknown" ? (await settled()).state : ctx.session().state;
  if (s !== "signed") {
    queueMicrotask(() => void ctx.go({ compte: "connexion" }, { replace: true }));
    return { unmount() {} };
  }
  endFirstLoad();
  // « réglages »: its own view in the dialog's body, mounted while the dialog is open.
  let settings: { box: Element; unmount(): void } | null = null;
  const reglages = (root: Element) => {
    const box = root.querySelector("[data-go='reglages.body']");
    if (settings && settings.box !== box) {
      settings.unmount();
      settings = null;
    }
    const me = ctx.session().state === "signed" ? (ctx.session() as { me: Me }).me : null;
    if (box && !settings && me) {
      const r = mountReglages(box, ctx, me, () => void m.view.load());
      settings = { box, unmount: () => r.unmount() };
    }
  };
  const m = mountView(host, Compte, { ctx }, template, {
    parts: PARTS,
    afterRender: (root) => {
      fillShapes(root);
      reglages(root);
    },
  });
  const view = m.view;
  view.open(dialogOf(params));
  void view.load().then(() => view.nearAtMount());
  const stopNear = tracker.listen(() => view.nearFix());
  // The dialogs' keyboard: Escape closes the dialog (not the page: the shell's own Escape
  // listens on the document, after this one); Tab stays inside it.
  const keys = (e: KeyboardEvent) => {
    if (!view.state.dialog) return;
    const box = host.querySelector<HTMLElement>("[role='dialog']");
    if (!box) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      view.closeDialog();
    } else if (e.key === "Tab") {
      const all = [
        ...box.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled]), summary",
        ),
      ];
      if (!all.length) return;
      const first = all[0];
      const last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !box.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !box.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  window.addEventListener("keydown", keys, true);
  const phone = matchMedia(PHONE_QUERY);
  const resized = () => view.setState({ phone: phone.matches });
  phone.addEventListener("change", resized);
  let opener: Element | null = null;
  const focusDialog = () =>
    requestAnimationFrame(() =>
      host.querySelector<HTMLElement>("#go-compte-dlg")?.focus({ preventScroll: true }),
    );
  if (view.state.dialog) focusDialog();
  return {
    update(p: Params) {
      const was = view.state.dialog;
      const next = dialogOf(p);
      if (!was && next) opener = document.activeElement;
      view.open(next);
      if (next) focusDialog();
      else if (was && opener instanceof HTMLElement && host.contains(opener))
        requestAnimationFrame(() => (opener as HTMLElement).focus({ preventScroll: true }));
    },
    unmount() {
      window.removeEventListener("keydown", keys, true);
      phone.removeEventListener("change", resized);
      stopNear();
      settings?.unmount();
      m.unmount();
    },
  };
}

/** The stickers (go/stickers.ts) in their boxes: the cameraphile's shapes, the inventory's
 * and « à faire tout près »'s cameras (data-kind, data-size). A box the render gave to
 * another camera gets its new sticker. */
export function fillShapes(root: Element): void {
  const boxes = root.querySelectorAll<HTMLElement>("[data-kind][data-dc-keep]");
  if (!boxes.length) return;
  void import("../stickers.ts").then(({ stickerSvg }) => {
    for (const b of boxes) {
      const kind = b.dataset.kind as Parameters<typeof stickerSvg>[0];
      const had = b.firstElementChild as HTMLElement | SVGElement | null;
      if (had?.dataset.go === `sticker.${kind}`) continue;
      b.replaceChildren(stickerSvg(kind, { size: Number(b.dataset.size ?? 44) }));
    }
  });
}
