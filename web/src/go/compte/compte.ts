// The account's page (boards G-Compte, G-Compte-droits, G-Compte-badge): who is signed in,
// this month's rank, points, cameras and communes, the tier with its pending share and the
// next right, the seven badges; « mes droits » and a badge as dialogs over the page (wide)
// or the page itself (phone), at ?compte=droits and ?compte=badges&badge=<family>, so that
// Back closes them. One mounted page for the three addresses (update(params)): the figures
// are asked once (GET /api/me/dashboard). Signed out, the address is the sign-in window's.
import { loadSession, settled } from "../../account/session";
import { t } from "../../i18n";
import { PHONE_QUERY } from "../../layout";
import { endFirstLoad } from "../../loading";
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
};

// --- the words ------------------------------------------------------------------------------

const month = (ym: string | null, style: "long" | "short"): string => {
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
const n = (x: number): string => new Intl.NumberFormat("fr-FR").format(x);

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
function bigName(pseudonym: string) {
  titles += 1;
  const text = pseudonym.toUpperCase();
  const w = Math.round((text.length * 49.65 + 9.4) * 10) / 10;
  const pid = `go-pt${titles}`;
  return { text, w, h: 122.2, box: `0 0 ${w} 122.2`, pid, fill: `url(#${pid})` };
}

// --- the view -------------------------------------------------------------------------------

type Dialog = { kind: "droits" } | { kind: "badge"; family: string } | null;
type State = {
  d: Dashboard | null;
  error: string | null;
  waiting: boolean;
  dialog: Dialog;
  notice: Notice | null;
  phone: boolean;
};
type Props = { ctx: Ctx };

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
    };
  }

  live = true;

  async load(): Promise<void> {
    this.setState({ waiting: true, error: null });
    try {
      const d = await this.props.ctx.call<Dashboard>("GET", "/api/me/dashboard");
      if (!this.live) return;
      this.setState({ d, waiting: false });
      this.props.ctx.host.label(t("go.compte.label"));
    } catch (e) {
      if (!this.live) return;
      const status = (e as { status?: number }).status;
      if (status === 401) {
        // The session ended meanwhile: known again, then the sign-in window.
        await loadSession();
        if (this.live) void this.props.ctx.go({ compte: "connexion" }, { replace: true });
        return;
      }
      this.setState({
        waiting: false,
        error: t(navigator.onLine ? "go.compte.error" : "go.compte.offline"),
      });
    }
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
      seeDroits: t("go.compte.see_droits"),
      seeBadge: t("go.compte.see_badge"),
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
      droits: d && dlg?.kind === "droits" ? this.droits(d) : null,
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
    document.getElementById("fab-add")?.click();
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

/** The dialog an address asks for. */
function dialogOf(params: Params): Dialog {
  if (params.compte === "droits") return { kind: "droits" };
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
  const m = mountView(host, Compte, { ctx }, template, {
    parts: PARTS,
    afterRender: (root) => fillShapes(root),
  });
  const view = m.view;
  view.open(dialogOf(params));
  void view.load();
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
      const all = [...box.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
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
      m.unmount();
    },
  };
}

/** The cameraphile's shapes: each camera's sticker (go/stickers.ts) in its box. */
function fillShapes(root: Element): void {
  const boxes = root.querySelectorAll<HTMLElement>(".bfm .im[data-kind]");
  if (!boxes.length) return;
  void import("../stickers.ts").then(({ stickerSvg }) => {
    for (const b of boxes) {
      if (b.firstChild) continue;
      const kind = b.dataset.kind as Parameters<typeof stickerSvg>[0];
      b.append(stickerSvg(kind, { size: 44 }));
    }
  });
}
