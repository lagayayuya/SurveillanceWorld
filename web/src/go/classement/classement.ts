// The leaderboard (board G-Classement) at ?classement, in the shell's modal host: this month or
// since the start, everywhere or in the person's département or town, ten rows a page (GET
// /api/classement), « les N suivants → » asking the next ten; each pseudonym a link to its
// public profile (?profil=), the person's own row marked « vous » (given apart by the API when
// she is below the page or not listed). Anyone may read it; the API lists the public accounts
// that keep « au classement » on. Fewer than ten, there is none (404, rules/game.yaml
// `leaderboard`): « introuvable », as any address of nothing.

import { t } from "../../i18n";
import { endFirstLoad } from "../../loading";
import { noNet } from "../../offline/net.ts";
import { keeper } from "../compte/kept.ts";
import { place } from "../data.ts";
import { type Handler, mount as mountView, View } from "../dc.ts";
import { int as n } from "../numbers.ts";
import { mountMissing } from "../pages/missing.ts";
import type { Params } from "../router.ts";
import type { Ctx, Mounted } from "../views.ts";
import template from "./classement.html?raw";
import "./classement.css";
import { areaChoices, type Board, depOf, PAGE, type Row, remaining, shown } from "./rows.ts";

type Period = "month" | "all";
type State = {
  period: Period;
  area: string;
  pages: Row[];
  board: Board | null;
  waiting: boolean;
  error: string | null;
  /** The area selector's choices, once the person's town is known (kept across answers). */
  areas: { code: string; name: string | null }[];
};
type Shown = Pick<State, "period" | "area" | "pages" | "board" | "areas">;
type Props = { ctx: Ctx; back: Shown | null; onGone: () => void };

class Classement extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      period: "month",
      area: "",
      pages: [],
      board: null,
      waiting: true,
      error: null,
      areas: [{ code: "", name: null }],
      ...props.back,
      ...(props.back?.board ? { waiting: false } : {}),
    };
  }

  live = true;
  private asked = 0;

  /** Ask a page: `more` appends the next ten, else the first ten of this period and area. */
  async load(more = false): Promise<void> {
    const ask = ++this.asked;
    const { period, area } = this.state;
    const offset = more ? this.state.pages.length : 0;
    this.setState({ waiting: true, error: null, ...(more ? {} : { pages: [], board: null }) });
    const q = new URLSearchParams({ period, offset: String(offset), limit: String(PAGE) });
    if (area) q.set("area", area);
    try {
      const b = await this.props.ctx.call<Board>("GET", `/api/classement?${q}`);
      if (!this.live || ask !== this.asked) return;
      this.setState((s) => ({
        board: b,
        pages: more ? [...s.pages, ...b.rows] : b.rows,
        waiting: false,
      }));
      if (b.me?.town && this.state.areas.length === 1) void this.knowAreas(b.me);
    } catch (e) {
      if (!this.live || ask !== this.asked) return;
      if ((e as { status?: number }).status === 404) {
        this.props.onGone();
        return;
      }
      this.setState({
        waiting: false,
        error: t(noNet() ? "go.classement.offline" : "go.classement.error"),
      });
    }
  }

  private async knowAreas(me: Board["me"]): Promise<void> {
    const dep = me?.town ? await place(depOf(me.town.town)) : null;
    if (!this.live) return;
    this.setState({ areas: areaChoices(me, () => dep?.departement?.name ?? null) });
  }

  renderVals() {
    const ctx = this.props.ctx;
    const s = this.state;
    const b = s.board;
    const out = (r: Row) => r.me && b?.me?.listed === false;
    const nth = (k: number) => `${n(k)}${t(k === 1 ? "go.compte.first" : "go.compte.nth")}`;
    const rows = shown(s.pages, b?.me ?? null).map((r) => ({
      cls: [r.rank <= 3 && !out(r) ? "top" : "", r.me ? "me" : ""].filter(Boolean).join(" "),
      // Not in the leaderboard (private, or « au classement » off): no rank, which would repeat
      // a listed account's, but the one these points would take.
      rank: r.rank && !out(r) ? n(r.rank) : "—",
      out: out(r) ? t("go.classement.unlisted", { rank: nth(r.rank) }) : null,
      pseudonym: r.pseudonym,
      self: r.me,
      other: !r.me,
      href: ctx.href({ profil: r.pseudonym }),
      open: ((e) => {
        e.preventDefault();
        void ctx.go({ profil: r.pseudonym });
      }) as Handler,
      town: out(r) ? null : (r.town?.town_name ?? r.town?.name ?? null),
      cameras: n(r.cameras),
      towns: n(r.towns),
      points: n(r.points),
    }));
    const left = b ? remaining(b.total, s.pages.length) : 0;
    return {
      t: {
        close: t("go.classement.close"),
        title: t("go.classement.title"),
        info: t("go.classement.info"),
        infoText: t("go.classement.info_text"),
        period: t("go.classement.period"),
        area: t("go.classement.area"),
        rank: t("go.classement.rank"),
        pseudo: t("go.classement.pseudo"),
        cameras: t("go.classement.cameras"),
        towns: t("go.classement.towns"),
        points: t("go.classement.points"),
        you: t("go.classement.you"),
        retry: t("go.classement.retry"),
      },
      busy: s.waiting,
      backdrop: ((e) => {
        if (e.target === e.currentTarget) void ctx.close();
      }) as Handler,
      close: ((e) => {
        e.preventDefault();
        void ctx.close();
      }) as Handler,
      periods: (["month", "all"] as Period[]).map((p) => ({
        on: p === s.period ? "on" : "",
        pressed: String(p === s.period),
        text: t(`go.classement.${p}`),
        pick: () => {
          if (p === this.state.period) return;
          this.setState({ period: p });
          void this.load();
        },
      })),
      areas: s.areas.map((a) => ({
        code: a.code,
        name: a.code ? (a.name ?? a.code) : t("go.classement.everywhere"),
        selected: a.code === s.area,
      })),
      pickArea: ((e) => {
        if (e.value === this.state.area) return;
        this.setState({ area: e.value });
        void this.load();
      }) as Handler,
      rows: rows.length ? rows : null,
      line:
        s.waiting && !rows.length
          ? t("go.classement.loading")
          : b && !rows.length
            ? t("go.classement.none")
            : null,
      error: s.error,
      retry: () => void this.load(s.pages.length > 0),
      more:
        left > 0 && !s.waiting
          ? {
              text: t("go.classement.more", { n: n(left) }),
              href: ctx.href({ classement: "" }),
              open: ((e) => {
                e.preventDefault();
                void this.load(true);
              }) as Handler,
            }
          : null,
    };
  }

  componentWillUnmount(): void {
    this.live = false;
  }
}

export async function mount(host: HTMLElement, _params: Params, ctx: Ctx): Promise<Mounted> {
  ctx.host.label(t("go.classement.title"));
  endFirstLoad();
  const kept = keeper<Shown>(host, "classement");
  let missing: Mounted | null = null;
  const onGone = () => {
    m.unmount();
    missing = mountMissing(host, ctx, "page");
  };
  const m = mountView(host, Classement, { ctx, back: kept.back, onGone }, template);
  // Come back to (a profile's Back): the rows it showed, « les N suivants » among them.
  if (!m.view.state.board) void m.view.load();
  requestAnimationFrame(() => {
    if (missing) return;
    if (kept.back) kept.scroll();
    if (!kept.back || !kept.refocus())
      host.querySelector<HTMLElement>("#go-classement-title")?.focus({ preventScroll: true });
  });
  return {
    unmount() {
      if (missing) return missing.unmount();
      const { period, area, pages, board, areas } = m.view.state;
      kept.leave({ period, area, pages, board, areas });
      m.unmount();
    },
  };
}
