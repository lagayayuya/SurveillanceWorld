// The account's page (boards G-Compte, G-Compte-droits, G-Compte-badge): who is signed in,
// this month's rank, points, cameras and communes, the tier with its pending share and the
// next right, the seven badges; « mes droits » and a badge as dialogs over the page (wide)
// or the page itself (phone), at ?compte=droits and ?compte=badges&badge=<family>, so that
// Back closes them. One mounted page for the three addresses (update(params)): the figures
// are asked once (GET /api/me/dashboard). Signed out, the address is the sign-in window's.

import { loadSession, type Me, session, settled } from "../../account/session";
import { loadConfig } from "../../config";
import { has, t } from "../../i18n";
import { DETAIL_MIN } from "../../layers";
import { PHONE_QUERY } from "../../layout";
import { endFirstLoad } from "../../loading";
import { noNet } from "../../offline/net.ts";
import { today } from "../../participate/queue.ts";
import { tracker } from "../../position";
import { metresBetween } from "../../tracker";
import medalParts from "../badges/medal.html?raw";
import "../badges/medal.css";
import { pressAdd } from "../addbutton.ts";
import { FAMILIES, type Medal, medal, roman } from "../badges/medal.ts";
import { takeNotice } from "../connexion/land.ts";
import { leaves, type Notice } from "../connexion/landing.ts";
import { mount as mountView, parseParts, View } from "../dc.ts";
import { freshEdit, longestWord } from "../fiche/model.ts";
import { RULES } from "../game/rules.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { figureClass } from "../numbers.ts";
import type { Params } from "../router.ts";
import { onScreen } from "../turned.ts";
import type { Ctx, Mounted } from "../views.ts";
import template from "./compte.html?raw";
import "./bar.css";
import "./compte.css";
import { type Keeper, keeper } from "./kept.ts";
import {
  capital,
  distance,
  NEAR_M,
  nearby,
  rarityBars,
  type TileCamera,
  type Todo,
  todoNear,
} from "./lists.ts";
import {
  bigName,
  type Dashboard,
  day,
  dayAdded,
  INV_LIMIT,
  type Inventory,
  month,
  n,
  nextKey,
  type Pending,
  tierBar,
  WHICH,
  type Which,
} from "./model.ts";
import { mountPlan, type PlanKept } from "./planview.ts";
import { mountReglages } from "./reglages.ts";

// --- the words ------------------------------------------------------------------------------

export const tierName = (tier: string): string => t(`go.tiers.${tier}`);
export const rightName = (right: string): string => t(`go.rights.${right}`);
export const familyName = (family: string): string => t(`go.badges.family.${family}`);

/** What a pending row changed: « forme », « ajout », « toujours là ? »… (« Méduse Sage » alone
 * three times told nothing), as the camera's sheet names its lines. */
export function changedWord(p: Pending): string {
  const lines = Object.keys(p.lines ?? {});
  const key = p.kind === "add" ? "add" : (lines[0] ?? p.line ?? p.kind);
  return key && has(`go.compte.what.${key}`) ? t(`go.compte.what.${key}`) : "";
}

/** The pending row's line: what changed, the day published, what it waits for, the day it
 * counts. */
export function waitLine(p: Pending): string {
  const from = [changedWord(p), day(p.published_on)].filter(Boolean).join(" · ");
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

/** The longest word a tile holds at 10 px, the smallest its name is written; longer (a name written
 * by hand, never drawn), its camera takes two tiles. */
const TILE_WORD = 15;

/** Why the filter chosen shows the same list: no network, or no answer. */
export const invFailed = (): string => t(noNet() ? "go.compte.inv.offline" : "go.compte.inv.error");

/** « mes caméras » / « ses caméras » (G-Compte, G-Profil): the filter (toutes / créées /
 * modifiées, the API's counts) and the page of the one chosen, each camera's sticker, « + »
 * when created, its rarity bars, the day it was added (the account's page), a link to its sheet. */
export function inventoryVals(
  ctx: Ctx,
  inv: Inventory | undefined,
  cameras: number,
  o: {
    which: Which;
    busy: boolean;
    /** The filter chosen did not come: why. */
    failed: string | null;
    pick: (w: Which) => void;
    nav: (c: Record<string, string | null>) => (e: { preventDefault(): void }) => void;
  },
) {
  const counts = inv?.counts ?? { all: cameras, created: 0, modified: 0 };
  const items = (inv?.cameras ?? []).map((c) => {
    const name = c.name ?? t("go.compte.unnamed");
    const long = longestWord(name);
    const rarity = c.rarity ? t(`go.compte.rarity.${c.rarity}`) : "";
    const how = t(c.created ? "go.compte.inv.was_created" : "go.compte.inv.was_modified");
    const added = c.added ? dayAdded(c.added) : null;
    return {
      kind: c.kind,
      name,
      nameStyle: `--long:${long}`,
      cls: long > TILE_WORD ? "w2" : "",
      created: c.created,
      bars: rarityBars(c.rarity),
      added,
      // The words shown first, together (WCAG 2.5.3).
      label: [added ? `${name} ${added}` : name, how, rarity].filter(Boolean).join(", "),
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
    failed: o.failed,
    empty: items.length || o.busy ? null : t("go.compte.inv.none"),
    more:
      inv && inv.cameras.length < counts[o.which]
        ? t("go.compte.inv.more", { n: n(inv.cameras.length), of: n(counts[o.which]) })
        : null,
  };
}

/** « mon bilan » / « son bilan »: this month's rank (only of an account that is in the
 * leaderboard: an unlisted one's « as if listed » stood twice in the table), the points, the
 * cameras, then the communes or the towns, each with its word in the number it takes. */
export function summaryVals(o: {
  /** null: not in the leaderboard. */
  rank: { month: number | null; period: string } | null;
  /** null: said elsewhere (the account's, in the tier's line). */
  points: number | null;
  cameras: number;
  places: number;
  placesWord: string;
}) {
  const figure = (value: number, word: string, cls = "") => {
    const text = n(value);
    return {
      cls: `${cls}${figureClass(text)}`,
      value: text,
      sup: null as string | null,
      word: t(word, { n: value }),
    };
  };
  const rank = o.rank?.month ?? null;
  const cells = [
    ...(o.points === null ? [] : [figure(o.points, "go.compte.points")]),
    figure(o.cameras, "go.compte.cameras", "g"),
    figure(o.places, o.placesWord),
  ];
  if (o.rank)
    cells.unshift({
      cls: figureClass(`${rank === null ? "" : n(rank)}e`),
      value: rank === null ? "—" : n(rank),
      sup: rank === null ? null : t(rank === 1 ? "go.compte.first" : "go.compte.nth"),
      word: t("go.compte.month", { month: month(o.rank.period, "short") }),
    });
  return { cls: cells.length === 4 ? "" : ` n${cells.length}`, cells };
}

// --- the view -------------------------------------------------------------------------------

/** How long a line that goes away by itself is shown. */
const NOTICE_MS = 7000;

type Dialog = { kind: "droits" } | { kind: "reglages" } | { kind: "badge"; family: string } | null;
type State = {
  d: Dashboard | null;
  error: string | null;
  waiting: boolean;
  dialog: Dialog;
  notice: Notice | null;
  /** The same line in the region a screen reader follows, filled once the page stands. */
  said: string;
  /** It is on its way out. */
  leaving: boolean;
  phone: boolean;
  /** The inventory's filter, and its page while another filter's is asked. */
  which: Which;
  invBusy: boolean;
  /** Another filter's page did not come: said under the filter. */
  invFailed: string | null;
  /** « à faire tout près »: no position known (a tap asks it), waiting for it, refused or
   * lost, or the rows (maybe none). */
  near: { state: "ask" | "wait" | "denied" | "fail" | "far" | "rows"; rows: Todo[] };
};
/** What the page shows, given back to it by Back (kept.ts). */
type Shown = Pick<State, "d" | "which" | "near"> & {
  nearAt: [number, number] | null;
  /** The plan's town, and where in it. */
  plan: PlanKept | null;
};
type Props = { ctx: Ctx; back: Shown | null };

/** The mapped cameras of the map's loaded tiles (the detail archive, from DETAIL_MIN). */
function tileCameras(ctx: Ctx): TileCamera[] {
  const out: TileCamera[] = [];
  for (const f of ctx.map.querySourceFeatures("detail", { sourceLayer: "cameras" })) {
    if (f.geometry.type !== "Point") continue;
    out.push({ lngLat: f.geometry.coordinates as [number, number], props: f.properties ?? {} });
  }
  return out;
}

/** The zoom that draws the cameras. */
const NEAR_ZOOM = DETAIL_MIN;
/** Whether the map has loaded the cameras around `at`: in view, at a zoom that draws them. */
function covers(ctx: Ctx, at: [number, number]): boolean {
  const m = ctx.map;
  return m.getZoom() >= DETAIL_MIN && onScreen(m, at);
}

class Compte extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    const back = props.back;
    this.nearAt = back?.nearAt ?? null;
    this.state = {
      d: back?.d ?? null,
      error: null,
      waiting: true,
      dialog: null,
      notice: takeNotice(),
      said: "",
      leaving: false,
      phone: matchMedia(PHONE_QUERY).matches,
      which: back?.which ?? "all",
      invBusy: false,
      invFailed: null,
      near: back?.near ?? { state: "ask", rows: [] },
    };
  }

  live = true;
  /** The last dashboard asked: an older answer arriving late is dropped. */
  private asked = 0;

  /** `quiet`: what is shown is asked again without a word (a return by Back). */
  async load(which: Which = this.state.which, quiet = false): Promise<void> {
    const ask = ++this.asked;
    if (this.state.d) this.setState({ which, invBusy: !quiet, invFailed: null });
    else this.setState({ which, waiting: true, error: null });
    try {
      if (session().state === "unknown") await loadSession();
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
        invFailed: this.state.d && !quiet ? invFailed() : null,
        error: this.state.d ? null : t(noNet() ? "go.compte.offline" : "go.compte.error"),
      });
    }
  }

  // --- « à faire tout près »: the position stays in this page (position.ts keeps it in memory
  // only); the rows come from the map's own tiles, never from the API ------------------------

  /** Where the rows were last computed: a new fix closer than this asks nothing again. */
  nearAt: [number, number] | null;

  /** At mount: a position already known (« Me localiser » on) whose tiles the map holds
   * gives the rows at once; anything else waits for a tap (no prompt at mount). */
  nearAtMount(): void {
    const fix = tracker.fix;
    if (fix && covers(this.props.ctx, fix.lngLat)) this.nearCompute(fix.lngLat);
  }

  /** What the tap gave is in view, its next button with it (mount). */
  nearShow: (() => void) | null = null;
  private tapped = false;

  /** « me localiser »: the device's position (the browser asks, on this tap only). */
  nearAsk(): void {
    if (this.state.near.state === "wait") return;
    this.tapped = true;
    if (!tracker.fix && !tracker.on && !tracker.start()) {
      this.setState({ near: { state: "fail", rows: [] } });
      return;
    }
    this.setState({ near: { state: "wait", rows: [] } });
    this.nearFix();
  }

  /** The tracker changed (a fix, an error, off). The map is never moved by a fix: its view's
   * requests (the pending proposals', the living layer's) would carry the place. Only a tap
   * that says so moves it (nearMap). */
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

  /** « ouvrir la carte autour de moi »: the map about where the device stands, on this tap
   * only; Back finds the list. The map goes there before the account is left: it is the place
   * Back gives the account with (go/router.ts), and the list needs the cameras around her. */
  private async nearMap(): Promise<void> {
    const at = tracker.fix?.lngLat;
    if (!at) return this.nearAsk();
    const { map, go } = this.props.ctx;
    const there = { center: nearby(at), zoom: NEAR_ZOOM, bearing: 0 };
    map.jumpTo(there);
    await go({});
    // In the middle of what the account no longer covers.
    map.jumpTo(there);
  }

  /** The cameras changed or seen here not long ago, everywhere: asked whole, so that the place she
   * stands at is told to nobody. Out of reach, the tiles' own dates stand. */
  private recent: Promise<Set<string>> | null = null;
  private readRecent(): Promise<Set<string>> {
    this.recent ??= this.props.ctx
      .call<{ cameras: string[] }>("GET", "/api/cameras/recent")
      .then((r) => new Set(r.cameras))
      .catch(() => {
        this.recent = null;
        return new Set<string>();
      });
    return this.recent;
  }

  private async nearCompute(at: [number, number]): Promise<void> {
    const ctx = this.props.ctx;
    this.nearAt = at;
    const recent = await this.readRecent();
    // Another fix, or the page left, meanwhile.
    if (!this.live || this.nearAt !== at) return;
    // The living layer (ctx.live, lot V) hides a camera removed since the build.
    const live = (ctx as { live?: { liveState(id: string): string | null } }).live;
    const now = today();
    const rows = todoNear(
      at,
      tileCameras(ctx),
      (id) => live?.liveState(id) === "removed",
      (c) => recent.has(String(c.props.id)) || freshEdit(c.props, now),
    );
    this.setState({ near: { state: "rows", rows } });
  }

  open(dialog: Dialog): void {
    this.setState({ dialog });
  }

  private nav(change: Record<string, string | null>) {
    return (e: { preventDefault(): void }) => {
      e.preventDefault();
      void this.props.ctx.go(change);
    };
  }

  componentDidUpdate(): void {
    if (!this.tapped || this.state.near.state === "wait") return;
    this.tapped = false;
    this.nearShow?.();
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
      badges: t("go.compte.badges"),
      badgesAll: t("go.compte.badges_all"),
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
      said: s.said,
      notice: s.notice
        ? {
            text: t(s.notice.key, s.notice.params),
            // Not a second « status »: the region above says it.
            role: s.notice.warn ? "alert" : null,
            cls: `${s.notice.warn ? " warn" : ""}${s.leaving ? " bye9" : ""}`,
          }
        : null,
      hrefClassement: ctx.href({ classement: "" }),
      toClassement: nav({ classement: "" }),
      hrefReglages: ctx.href({ compte: "reglages" }),
      toReglages: nav({ compte: "reglages" }),
      hrefBadges: ctx.href({ compte: "badges" }),
      toBadges: nav({ compte: "badges" }),
      hrefDroits: ctx.href({ compte: "droits" }),
      toDroits: nav({ compte: "droits" }),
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
  async add(): Promise<void> {
    // A step to the bare map (Back comes to the account again), shown before the tap: the
    // add is the map's own (addbutton.ts).
    await this.props.ctx.go({});
    await pressAdd();
  }

  private figures(d: Dashboard) {
    const ctx = this.props.ctx;
    const tier = d.tier;
    const bar = tierBar(d.points.total, d.points.pending, tier);
    const next = tier.next;
    // The next right, or at the top all of them.
    const nextRight = next ? t(nextKey(next)) : t("go.compte.top");
    const pending = d.points.pending ? t("go.compte.pending", { n: n(d.points.pending) }) : "";
    return {
      since: d.since ? t("go.compte.since", { month: month(d.since, "long") }) : t("go.compte.tag"),
      title: t("go.compte.title", { name: d.pseudonym }),
      pt: bigName(d.pseudonym),
      sum: summaryVals({
        rank: d.rank.listed ? d.rank : null,
        points: null,
        cameras: d.cameras,
        // Paris is one commune, as on her profile and in the leaderboard, not its arrondissements.
        places: d.towns.length,
        placesWord: "go.compte.communes",
      }),
      reviewing: d.reviewing ? t("go.compte.reviewing", { n: d.reviewing }) : null,
      tier: {
        name: tierName(tier.tier),
        points: n(d.points.total),
        unit: t("go.compte.points", { n: d.points.total }),
        pending,
        done: bar.done,
        wait: bar.wait,
        at: next ? t("go.compte.next_at", { points: n(next.points) }) : "",
        nextRight,
        nextLink: t("go.compte.next_link", { right: nextRight }),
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
      failed: this.state.invFailed,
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
    const far = near.state === "far";
    // The button stays while the position is looked for: the card keeps its height, and the
    // page its scroll.
    const wait = near.state === "wait";
    const locate = wait || ["ask", "denied", "fail"].includes(near.state);
    return {
      count: near.state === "rows" ? t("go.compte.inv.count", { n: rows.length }) : "",
      rows: rows.length ? rows : null,
      line,
      ask: far ? t("go.compte.near.open_map") : locate ? t("go.compte.near.locate") : null,
      wait: String(wait),
      tap: () => (far ? void this.nearMap() : this.nearAsk()),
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
    const counter = t(`go.badges.counter.${family}`);
    const met = new Set(d.badges.shapes);
    return {
      cls: cameraphile ? " cph" : "",
      label: t("go.badges.dialog_label", { name }),
      medals: [medal(family, lv, 96)],
      title: lv ? `${name} ${roman(lv)}` : name,
      // What waits is beside the total (« +6 190 en attente ») and in « mes caméras »: not here.
      counter: d.points.pending ? t("go.badges.counted", { counter }) : counter,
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

  private timers: number[] = [];

  /** The line one landed with: read by a screen reader once its region stands (a region made with
   * its words is not), and gone by itself when the page says as much (landing.ts leaves). */
  componentDidMount(): void {
    const { notice } = this.state;
    if (!notice || notice.warn) return;
    const at = (ms: number, s: Partial<State>) =>
      this.timers.push(window.setTimeout(() => this.setState(s), ms));
    at(400, { said: t(notice.key, notice.params) });
    if (!leaves(notice)) return;
    at(NOTICE_MS, { leaving: true });
    at(NOTICE_MS + 300, { notice: null, said: "", leaving: false });
  }

  componentWillUnmount(): void {
    this.live = false;
    this.timers.forEach(clearTimeout);
  }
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

/** The dialog's own scroll apart from the page's (kept.ts): on a phone it is the page. */
const faceOf = (params: Params): string => {
  const d = dialogOf(params);
  return d ? `${d.kind}${"family" in d ? ` ${d.family}` : ""}` : "";
};

const PARTS = parseParts(`${medalParts}\n${template}`);

/** The queue comes with the map, which a page opened on the account may precede. */
const QUEUE_MS = 200;

/** `read` once what waited on this device has left (the page read its figures while an add was
 * still leaving: they stayed behind until it was opened again). The returned function stops it. */
function afterSends(ctx: Ctx, read: () => void): () => void {
  const offs: (() => void)[] = [];
  let timer = 0;
  const listen = () => {
    const queue = (ctx as LegacyCtx).legacy.camera.queue();
    if (!queue) {
      timer = window.setTimeout(listen, QUEUE_MS);
      return;
    }
    // An add's pieces leave one after the other, then the queue says what is left: one reading.
    let sent = false;
    offs.push(
      queue.onSent(() => {
        sent = true;
      }),
      queue.onItems(() => {
        if (sent) read();
        sent = false;
      }),
    );
  };
  let on = true;
  void loadConfig().then((c) => {
    if (on && c.contributions) listen();
  });
  return () => {
    on = false;
    window.clearTimeout(timer);
    for (const off of offs) off();
  };
}

export async function mount(host: HTMLElement, params: Params, ctx: Ctx): Promise<Mounted> {
  ctx.host.label(t("go.compte.label"));
  const s = ctx.session().state === "unknown" ? (await settled()).state : ctx.session().state;
  if (!ctx.current()) return { unmount() {} };
  if (s === "visitor") {
    queueMicrotask(() => void ctx.go({ compte: "connexion" }, { replace: true }));
    return { unmount() {} };
  }
  // Not known (the API down) is not a session gone: the page says its error, and « réessayer »
  // asks who is signed in first (load).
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
  // The town « in 3D »: mounted after the lists are drawn (a frame and a task later), fed
  // by each render of the page.
  let plan: ReturnType<typeof mountPlan> | null = null;
  const kept: Keeper<Shown> = keeper(host, "compte", faceOf(params));
  // The plan's place, known before it is mounted and once it is gone.
  let place = kept.back?.plan ?? null;
  let planWait = false;
  let alive = true;
  let ready = false;
  const planFeed = () => {
    const st = m.view.state;
    if (!plan || !st.d) return;
    plan.feed({
      towns: st.d.towns,
      cameras: st.d.inventory?.cameras ?? [],
      near: st.near.rows,
    });
  };
  const planOf = (root: Element) => {
    if (!ready) return;
    const box = root.querySelector<HTMLElement>("[data-go='compte.plan']");
    if (plan && plan.box !== box) {
      place = plan.kept();
      plan.unmount();
      plan = null;
    }
    if (box && !plan && !planWait && m.view.state.d) {
      planWait = true;
      requestAnimationFrame(() =>
        setTimeout(() => {
          planWait = false;
          const now = host.querySelector<HTMLElement>("[data-go='compte.plan']");
          if (!alive || plan || !now) return;
          const add = {
            href: ctx.href({}),
            open: (e: { preventDefault(): void }) => {
              e.preventDefault();
              void m.view.add();
            },
          };
          const of = { words: "go.compte.plan", own: true, add } as const;
          const drawn = (root: Element) => {
            fillShapes(root);
            kept.again();
          };
          plan = mountPlan(now, ctx, of, drawn, place);
          planFeed();
        }, 0),
      );
    }
    planFeed();
  };
  const m = mountView(host, Compte, { ctx, back: kept.back }, template, {
    parts: PARTS,
    afterRender: (root) => {
      fillShapes(root);
      reglages(root);
      planOf(root);
    },
  });
  const view = m.view;
  ready = true;
  view.nearShow = () => {
    const card = host.querySelector("[data-go='compte.near']");
    const to = card?.querySelector("[data-go='compte.near-ask']") ?? card;
    to?.scrollIntoView({ block: "nearest" });
  };
  view.open(dialogOf(params));
  void view.load(undefined, kept.back !== null).then(() => {
    if (view.state.near.state === "ask") view.nearAtMount();
    else view.nearFix(); // come back to: the map may have been opened around her since
  });
  const stopNear = tracker.listen(() => view.nearFix());
  const stopSends = afterSends(ctx, () => void view.load(undefined, true));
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
  const focusOn = (sel: string) =>
    host.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  const focusDialog = () => requestAnimationFrame(() => focusOn("#go-compte-dlg"));
  // Come back to: once the shell has shown the screen and placed its own focus.
  if (kept.back)
    requestAnimationFrame(() => {
      kept.scroll();
      if (!kept.refocus(true) && view.state.dialog) focusOn("#go-compte-dlg");
    });
  else if (view.state.dialog) focusDialog();
  return {
    update(p: Params) {
      const was = view.state.dialog;
      const next = dialogOf(p);
      kept.face(faceOf(p), () => view.open(next));
      if (next) focusDialog();
      else if (was)
        requestAnimationFrame(() => {
          if (!kept.refocus()) focusOn("[data-go='compte.title']");
        });
    },
    unmount() {
      window.removeEventListener("keydown", keys, true);
      phone.removeEventListener("change", resized);
      stopNear();
      stopSends();
      settings?.unmount();
      alive = false;
      const { d, which, near } = view.state;
      kept.leave({ d, which, near, nearAt: view.nearAt, plan: plan ? plan.kept() : place });
      plan?.unmount();
      plan = null;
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
      b.replaceChildren(
        stickerSvg(kind, { size: Number(b.dataset.size ?? 44), framed: "framed" in b.dataset }),
      );
    }
  });
}
