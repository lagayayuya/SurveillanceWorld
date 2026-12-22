// The account page's commune « in 3D » (boards G-Compte, the middle column): a flat plan of
// the commune tilted in CSS 3D that turns by itself, the account's cameras and what is to do
// nearby standing on it, a switcher above, the rotation's button and « ouvrir sur la carte → »
// under it. Markup and CSS only (not a MapLibre view): plan.ts and outlines.ts draw, this file
// feeds them. The page gives it its lists (feed()); the communes' outlines are a file of the
// département's (go/data.ts), asked once the plan is on screen; without it, the commune's bounds
// as a frame. A public profile has the same plan (go/profil/profil.ts), without a camera on it:
// a sign with their number stands in the commune (DECISIONS 2026-12-21: a profile lists
// communes, not places).
import { shortPlace } from "../../arrondissements.ts";
import { t } from "../../i18n";
import { PHONE_QUERY } from "../../layout";
import { areaIndex, boundsOf } from "../commune/mapside.ts";
import { outlines } from "../data.ts";
import { mount as mountView, View } from "../dc.ts";
import { int } from "../numbers.ts";
import type { Ctx } from "../views.ts";
import { capital, type Todo } from "./lists.ts";
import type { InvCamera } from "./model.ts";
import { type Drawn, drawn, type Label, names } from "./outlines.ts";
import template from "./plan.html?raw";
import "./plan.css";
import {
  apart,
  type Bounds,
  boundsAround,
  cameraPins,
  covers,
  framePath,
  gather,
  type Pin,
  type Place,
  places,
  type Rect,
  type Standing,
  sideFor,
  todoPins,
  whole,
} from "./plan.ts";

/** What the page gives the plan: the dashboard's communes, the inventory as listed, the rows
 * of « à faire tout près ». */
export type Feed = {
  communes: { code: string; name: string; cameras: number }[];
  cameras: InvCamera[];
  near: Todo[];
};

/** Whose plan it is: « vos caméras » or « ses caméras », its cameras standing on it or their
 * number alone, « + ajouter une caméra » or not. */
export type PlanOf = {
  words: "go.compte.plan" | "go.profil.plan";
  /** The cameras' places are the reader's own: their pins. */
  own: boolean;
  add?: { href: string; open: (e: { preventDefault(): void }) => void };
};

/** A commune drawn: from its outline, or a frame of its bounds (null: none known either). */
type Geo = { drawn: Drawn } | { bounds: Bounds | null };
type State = {
  feed: Feed | null;
  idx: number;
  /** The visitor's switch (« tourne seule »). */
  rot: boolean;
  /** The tab shows, the plan is in the viewport, the visitor asks for less motion. */
  tab: boolean;
  seen: boolean;
  reduced: boolean;
  phone: boolean;
  /** The plane's side, px. */
  side: number;
  geo: Record<string, Geo>;
  /** The gathered pin whose cameras are listed: its first camera's id. */
  list: string | null;
};
type Props = { ctx: Ctx; of: PlanOf };

/** Past this many communes the dashes say nothing any more: « 3 / 24 ». */
const DASHES = 8;
/** A pin's side (plan.css .icb): two stand further apart than this, or are one. */
const PIN = 38;
const PIN_PHONE = 44;
/** What rises over a pin's foot (plan.css): its stem, its square, the count past its corner. */
const STEM = 26;
const COUNT = 9;
/** What stands over the plan's ground without turning: a name is not read through it. */
const OVER = ".sw3, .mb :is(a, button), .gl";
/** How often the names that do not show whole are looked for: the plan turns by 4° a second. */
const UNCOVER_MS = 200;
/** A public profile's sign: its height, its words' room for each letter and around them. */
const SIGN = { height: 34, letter: 10, around: 26 };

const depOf = (code: string): string =>
  code.startsWith("97") ? code.slice(0, 3) : code.slice(0, 2);

class Plan extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      feed: null,
      idx: 0,
      rot: true,
      tab: !document.hidden,
      seen: true,
      reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      phone: matchMedia(PHONE_QUERY).matches,
      side: 580,
      geo: {},
      list: null,
    };
  }

  private memo: { communes: unknown; cameras: unknown; value: Place[] } | null = null;
  places(): Place[] {
    const f = this.state.feed;
    if (!f) return [];
    if (this.memo?.communes !== f.communes || this.memo.cameras !== f.cameras)
      this.memo = {
        communes: f.communes,
        cameras: f.cameras,
        value: places(f.communes, f.cameras),
      };
    return this.memo.value;
  }

  here(): Place | null {
    const all = this.places();
    return all[Math.min(this.state.idx, all.length - 1)] ?? null;
  }

  go(by: number): void {
    const n = this.places().length;
    if (n < 2) return;
    this.setState({ idx: (this.state.idx + by + n) % n, list: null });
  }

  /** Closed on ✕ or Escape: the focus back on the pin that opened it. */
  unlist(): void {
    const id = this.state.list;
    if (!id) return;
    this.setState({ list: null });
    this.refocus?.(id);
  }
  refocus: ((id: string) => void) | null = null;

  private nav(change: Record<string, string | null>) {
    return (e: { preventDefault(): void; ctrlKey?: boolean; metaKey?: boolean }) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      void this.props.ctx.go(change);
    };
  }

  /** The pins of the commune shown, those too close to stand apart gathered. */
  private stands(place: Place, bounds: Bounds | null) {
    const { of } = this.props;
    const s = this.state;
    if (!of.own || !bounds) return [];
    const pins = [...cameraPins(place, bounds), ...todoPins(s.feed?.near ?? [], bounds)];
    return gather(pins, apart(s.phone ? PIN_PHONE : PIN, s.side));
  }

  private written: { key: string; shape: Drawn; value: ReturnType<typeof names> } | null = null;
  /** The names on the ground, away from what stands on it: placed again only when that, the
   * commune or the plane's side changes. */
  private names(shape: Drawn, standing: Standing[]): ReturnType<typeof names> {
    const { side } = this.state;
    const key = JSON.stringify([side, standing]);
    if (this.written?.shape !== shape || this.written.key !== key)
      this.written = { key, shape, value: names(shape, standing, side) };
    return this.written.value;
  }
  /** What the last render drew: the names in the template's order, and what stands over them. */
  ground: { names: Label[]; standing: Standing[] } = { names: [], standing: [] };

  private pinName(p: Pin): string {
    if (p.letter) return t("go.compte.plan.todo", { letter: p.letter });
    return p.name ?? t("go.compte.unnamed");
  }

  renderVals() {
    const s = this.state;
    const { ctx, of } = this.props;
    const word = (k: string, params?: Record<string, string | number>) =>
      t(`${of.words}.${k}`, params);
    const all = this.places();
    const place = this.here();
    const still = !s.rot || !s.tab || !s.seen || s.reduced || s.list !== null;
    const words = {
      group: t("go.compte.plan.group"),
      prev: t("go.compte.plan.prev"),
      next: t("go.compte.plan.next"),
      rot: t("go.compte.plan.rot"),
      map: t("go.compte.plan.map"),
      add: t("go.compte.add"),
      close: t("go.compte.close"),
    };
    const add = of.add ?? null;
    if (!place) return { has: false, none: s.feed ? word("none") : null, t: words, add };
    const geo = s.geo[place.code];
    const shape = geo && "drawn" in geo ? geo.drawn : null;
    const bounds = shape?.bounds ?? (geo && "bounds" in geo ? geo.bounds : null);
    const stands = this.stands(place, bounds);
    const size = 30;
    const pins = stands.map(({ x, y, pins: at }) => {
      const first = at[0];
      const todo = at.every((p) => p.letter);
      const base = {
        cls: todo ? "t" : "c",
        letters: at.map((p) => (p.letter ? `t${p.letter}` : "")).join(" "),
        x,
        y,
        id: first.id,
        kind: first.kind,
        size,
      };
      if (at.length === 1)
        return {
          ...base,
          size: todo ? 26 : size,
          label: todo
            ? this.pinName(first)
            : t("go.compte.plan.cam", { name: this.pinName(first) }),
          hook: todo ? "compte.plan-todo" : "compte.plan-pin",
          mark: first.letter ?? "",
          href: ctx.href({ cam: first.id }),
          open: this.nav({ cam: first.id }),
        };
      return {
        ...base,
        group: true,
        label: t("go.compte.plan.several", { n: at.length }),
        mark: String(at.length),
        expanded: String(s.list === first.id),
        open: () => this.setState({ list: s.list === first.id ? null : first.id }),
      };
    });
    const listed = s.list ? (stands.find((x) => x.pins[0].id === s.list) ?? null) : null;
    const at = Math.min(s.idx, all.length - 1);
    const name = shortPlace(place.name);
    // A public profile's number of cameras stands in the middle of the commune.
    const sign = of.own
      ? null
      : {
          x: shape?.own.at[0] ?? 50,
          y: shape?.own.at[1] ?? 50,
          n: int(place.cameras),
          word: t("go.profil.plan.sign", { n: place.cameras }),
        };
    const pin = s.phone ? PIN_PHONE : PIN;
    const signed = sign ? (sign.n.length + 1 + sign.word.length) * SIGN.letter + SIGN.around : 0;
    const standing: Standing[] = sign
      ? [
          {
            x: sign.x,
            y: sign.y,
            left: signed / 2,
            right: signed / 2,
            low: STEM,
            top: STEM + SIGN.height,
          },
        ]
      : stands.map(({ x, y, pins: at }) => {
          const count = at.length > 1 || at[0].letter ? COUNT : 0;
          const top = STEM + pin + count;
          return { x, y, left: pin / 2, right: pin / 2 + count, low: STEM, top };
        });
    const written = shape ? this.names(shape, standing) : { own: null, next: [] };
    const ground = [...written.next, ...(written.own ? [written.own] : [])];
    this.ground = { names: ground, standing };
    return {
      has: true,
      none: null,
      t: words,
      label: word(still ? "label_still" : "label", { name }),
      still: still ? " still" : "",
      side: s.side,
      around: shape?.around ?? "",
      borders: shape?.borders ?? "",
      names: ground.map((l) => ({ cls: l === written.own ? "c" : "", ...l })),
      outline: {
        d: shape?.outline ?? framePath(bounds ?? SQUARE),
        kind: shape ? "commune" : "frame",
      },
      pins,
      sign,
      list: listed
        ? {
            title: t("go.compte.plan.several", { n: listed.pins.length }),
            id: listed.pins[0].id,
            close: () => this.unlist(),
            rows: listed.pins.map((p) => ({
              kind: p.kind,
              name: p.letter
                ? `${this.pinName(p)} · ${capital(t(`go.badges.shape.${p.kind}`))}`
                : this.pinName(p),
              href: ctx.href({ cam: p.id }),
              open: this.nav({ cam: p.id }),
            })),
          }
        : null,
      name,
      dashes: all.length > DASHES ? null : all.map((_, i) => (i === at ? "on" : "")),
      nth: all.length > DASHES ? `${at + 1} / ${all.length}` : null,
      alone: all.length < 2,
      prev: () => this.go(-1),
      next: () => this.go(1),
      map: {
        href: ctx.href({ insee: place.code }),
        open: this.nav({ insee: place.code }),
      },
      add,
      rot: {
        pressed: String(s.rot && !s.reduced),
        disabled: s.reduced,
        toggle: () => this.setState({ rot: !this.state.rot }),
      },
    };
  }
}

/** A square near the equator: the frame of a commune whose bounds nobody knows. */
const SQUARE: Bounds = [-0.5, -0.5, 0.5, 0.5];

/** Mounts the plan in `host`; `feed()` it the page's lists after each of the page's renders. */
export function mountPlan(
  host: HTMLElement,
  ctx: Ctx,
  of: PlanOf,
  afterRender: (root: Element) => void,
  start = 0,
) {
  // Motion stops when the tab is hidden, when the plan leaves the screen, when asked for less.
  let view: Plan | undefined;
  let io: IntersectionObserver | null = null;
  let ro: ResizeObserver | null = null;
  let watched: Element | null = null;
  const measure = (el: Element) => {
    const side = sideFor(el.clientWidth, el.clientHeight);
    if (view && el.clientWidth && side !== view.state.side) view.setState({ side });
  };
  const watch = (root: Element) => {
    const v3 = root.querySelector(".v3");
    if (v3 === watched) return;
    io?.disconnect();
    ro?.disconnect();
    watched = v3;
    if (!v3) return;
    if (typeof IntersectionObserver !== "undefined") {
      io ??= new IntersectionObserver((es) => {
        const last = es[es.length - 1];
        if (last) view?.setState({ seen: last.isIntersecting });
      });
      io.observe(v3);
    }
    if (typeof ResizeObserver !== "undefined") {
      ro ??= new ResizeObserver(() => watched && measure(watched));
      ro.observe(v3);
    }
  };
  let drawnAgain: (() => void) | null = null;
  const m = mountView(host, Plan, { ctx, of }, template, {
    afterRender: (root) => {
      afterRender(root);
      watch(root);
      drawnAgain?.();
    },
  });
  view = m.view;
  const v = m.view;
  // A name shows whole or not at all: hidden while a pin or the sign passes over it, while the
  // plan's edge or a button cuts it.
  const scene = () => host.querySelector<HTMLElement>("[data-go='compte.plan-scene']");
  let last = "";
  const uncover = () => {
    const at = v.state.seen && v.state.tab ? scene() : null;
    if (!at) return;
    const a = (Number.parseFloat(getComputedStyle(at).getPropertyValue("--a")) * Math.PI) / 180;
    const { side } = v.state;
    const { names: written, standing } = v.ground;
    if (!Number.isFinite(a)) return;
    // On the screen from the plane's middle, where the scene is.
    const o = at.getBoundingClientRect();
    const rect = (e: Element): Rect => {
      const r = e.getBoundingClientRect();
      return [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top];
    };
    const frame = rect(at.parentElement ?? at);
    const fixed = [...host.querySelectorAll(OVER)].map(rect);
    const over = written.map(
      (l) =>
        !whole(l.box, a, side, frame, fixed) || standing.some((s) => covers(s, l.box, a, side)),
    );
    const texts = at.querySelectorAll("[data-go='compte.plan-ground']");
    const now = `${texts.length} ${over.map(Number).join("")}`;
    if (now === last && !redrawn) return;
    last = now;
    redrawn = false;
    for (const [i, el] of texts.entries()) el.classList.toggle("off", over[i] ?? false);
  };
  let redrawn = true;
  const turning = window.setInterval(uncover, UNCOVER_MS);
  drawnAgain = () => {
    redrawn = true;
    uncover();
  };
  if (start) v.setState({ idx: start });
  let live = true;

  const set = (code: string, g: Geo) => v.setState({ geo: { ...v.state.geo, [code]: g } });

  /** The commune shown: its outline from its département's file; without it, a frame of its
   * bounds (the index of areas, else around the cameras). */
  const draw = async (p: Place): Promise<void> => {
    const file = await outlines(depOf(p.code));
    const shape = file && drawn(file, p.code);
    if (shape) {
      if (live) set(p.code, { drawn: shape });
      return;
    }
    const index = (await areaIndex()) as Parameters<typeof boundsOf>[0];
    const pts = p.items.flatMap((c) => (c.at ? [c.at] : []));
    const b = boundsOf(index, p.code) ?? boundsAround(pts);
    if (live) set(p.code, { bounds: b as Bounds | null });
  };

  const visible = () => v.setState({ tab: !document.hidden });
  document.addEventListener("visibilitychange", visible);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const less = () => v.setState({ reduced: reduced.matches });
  reduced.addEventListener("change", less);
  const phone = matchMedia(PHONE_QUERY);
  const sized = () => v.setState({ phone: phone.matches });
  phone.addEventListener("change", sized);
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !v.state.list) return;
    e.stopPropagation();
    e.preventDefault();
    v.unlist();
  };
  // Before the shell's own Escape, which closes the page.
  window.addEventListener("keydown", key, true);
  v.refocus = (id) =>
    requestAnimationFrame(() =>
      host
        .querySelector<HTMLElement>(`[data-go='compte.plan-group'][data-cam='${CSS.escape(id)}']`)
        ?.focus({ preventScroll: true }),
    );

  // A place shown (the first, or another one chosen) is drawn once, after the page's own first
  // frame: the file is never asked before the lists are there.
  const asked = new Set<string>();
  let list: string | null = null;
  v.componentDidUpdate = () => {
    const p = v.here();
    if (p && !asked.has(p.code)) {
      asked.add(p.code);
      requestAnimationFrame(() => void draw(p));
    }
    if (v.state.list && v.state.list !== list)
      requestAnimationFrame(() =>
        host.querySelector<HTMLElement>(".gl h3")?.focus({ preventScroll: true }),
      );
    list = v.state.list;
  };
  return {
    box: host,
    feed(f: Feed) {
      const s = v.state.feed;
      if (s && s.communes === f.communes && s.cameras === f.cameras && s.near === f.near) return;
      v.setState({ feed: f, list: null });
    },
    unmount() {
      live = false;
      clearInterval(turning);
      document.removeEventListener("visibilitychange", visible);
      reduced.removeEventListener("change", less);
      phone.removeEventListener("change", sized);
      window.removeEventListener("keydown", key, true);
      io?.disconnect();
      ro?.disconnect();
      m.unmount();
    },
    view: v,
  };
}
