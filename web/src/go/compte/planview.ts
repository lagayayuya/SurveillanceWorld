// The account page's town « in 3D » (boards G-Compte and G-Compte-zoom, the middle column): the
// town on its tilted ground, turning by itself, and closer, down to the street; a switcher above,
// whose name opens the list of the towns; « + » « − », the rotation's button and « ouvrir sur la
// carte → », which opens the map at the place looked at. planmap.ts draws, this file feeds it: the
// page gives it its lists (feed()), the outlines are a file of the département's (go/data.ts),
// asked once the plan is on screen; without it, the town's bounds as a frame.
// A public profile has the same plan (go/profil/profil.ts), with nothing to add nor to do: « sa
// caméra » on each pin when its account chose « public » having been told it shows where (DECISIONS
// 2026-12-28); of another, no camera on it nor any zoom, a sign with their number in the town.
import { t } from "../../i18n";
import { PHONE_QUERY } from "../../layout";
import { hashOf } from "../../url";
import { areaIndex, boundsOf } from "../commune/mapside.ts";
import { outlines } from "../data.ts";
import { elsewhere, mount as mountView, View } from "../dc.ts";
import { int } from "../numbers.ts";
import type { Ctx } from "../views.ts";
import { capital, type Todo } from "./lists.ts";
import type { InvCamera } from "./model.ts";
import { type Drawn, drawn, framed } from "./outlines.ts";
import template from "./plan.html?raw";
import "./plan.css";
import {
  apart,
  type Bounds,
  boundsAround,
  cameraPins,
  gather,
  middle,
  type Pin,
  type Place,
  places,
  type Stand,
  todoPins,
} from "./plan.ts";
import { CLOSEST, type Look, PlanMap, STEP, type Standing } from "./planmap.ts";

/** What the page gives the plan: the dashboard's towns, the inventory as listed, the rows of
 * « à faire tout près ». */
export type Feed = {
  towns: { code: string; name: string; cameras: number }[];
  cameras: InvCamera[];
  near: Todo[];
};

/** Whose plan it is: « vos caméras » or « ses caméras », its cameras standing on it or their
 * number alone, « + ajouter une caméra » or not. */
export type PlanOf = {
  words: "go.compte.plan" | "go.profil.places" | "go.profil.plan";
  /** The cameras' places are shown: their pins, and the zoom down to them. */
  own: boolean;
  add?: { href: string; open: (e: { preventDefault(): void }) => void };
};

/** What the plan showed, for Back: the town, and where in it. */
export type PlanKept = { town: string; look: Look | null };

type State = {
  feed: Feed | null;
  idx: number;
  /** The visitor's switch (« tourne seule »); her own hand on the plan turns it off. */
  rot: boolean;
  /** The tab shows, the plan is in the viewport, the visitor asks for less motion. */
  tab: boolean;
  seen: boolean;
  reduced: boolean;
  phone: boolean;
  geo: Record<string, Drawn>;
  /** The towns' list is open. */
  choosing: boolean;
  /** The gathered pin whose cameras are listed: its first camera's id. */
  list: string | null;
  /** A pin has the keyboard's focus: the plan waits. */
  keyed: boolean;
  /** The town was changed here: said aloud. */
  changed: boolean;
  look: Look | null;
};
type Props = { ctx: Ctx; of: PlanOf };

/** A pin's side (plan.css .icb). */
const PIN = 38;
const PIN_PHONE = 44;
/** What stays in sight of a pin behind another at the worst of the turn, px, or the two are one:
 * the whole of it; on a phone two in five of it (a third where several stand in front), the board's
 * pins standing as close (the whole of it made one pin of Paris). The lists under the plan open the same cameras. */
const SEEN_PHONE = 18;
/** What rises over a pin's foot (plan.css): its stem, the count past its corner. */
const STEM = 26;
const COUNT = 9;
/** A public profile's sign's height. */
const SIGN = 34;
/** What stands over the ground without moving with it. */
const OVER = ".sw3, .zo9, .mb :is(a, button), .gl, .of9";
/** The plan is made when it comes this near the screen. */
const NEAR = "300px";
/** The middle of France: a town nobody knows the place of. */
const NOWHERE: Bounds = [2.4, 46.5, 2.6, 46.6];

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
      seen: false,
      reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      phone: matchMedia(PHONE_QUERY).matches,
      geo: {},
      choosing: false,
      list: null,
      keyed: false,
      changed: false,
      look: null,
    };
  }

  private memo: { towns: unknown; cameras: unknown; value: Place[] } | null = null;
  places(): Place[] {
    const f = this.state.feed;
    if (!f) return [];
    if (this.memo?.towns !== f.towns || this.memo.cameras !== f.cameras)
      this.memo = { towns: f.towns, cameras: f.cameras, value: places(f.towns, f.cameras) };
    return this.memo.value;
  }

  here(): Place | null {
    const all = this.places();
    return all[Math.min(this.state.idx, all.length - 1)] ?? null;
  }

  pick(idx: number): void {
    const n = this.places().length;
    if (!n) return;
    const to = (idx + n) % n;
    this.setState({ idx: to, list: null, choosing: false, changed: to !== this.state.idx });
  }

  /** Whether it turns now. */
  turns(): boolean {
    const s = this.state;
    return s.rot && s.tab && s.seen && !s.reduced && s.list === null && !s.choosing;
  }

  /** What the turn's button says: not only that it is set, but that nothing holds it. */
  pressed(): boolean {
    const s = this.state;
    return s.rot && !s.reduced && !s.keyed && s.list === null && !s.choosing;
  }
  /** What the button said as a finger or the mouse came down: coming down is enough to close a list
   * or to take the focus from a pin, and the press means what one saw. */
  saw: boolean | null = null;
  /** Said still, it turns, and what held it is closed; said turning, it stops. */
  private toggle(e: MouseEvent): void {
    const on = !(e.detail ? (this.saw ?? this.pressed()) : this.pressed());
    this.setState(on ? { rot: true, list: null, choosing: false } : { rot: false });
  }

  /** The map (planmap.ts), once made. */
  map: PlanMap | null = null;
  /** What stands at the zoom shown. */
  stands: Stand[] = [];
  refocus: ((sel: string) => void) | null = null;

  /** Closed on ✕ or Escape: the focus back on what opened it. */
  close(): void {
    const { list, choosing } = this.state;
    if (list) this.refocus?.(`[data-go='compte.plan-group'][data-cam='${CSS.escape(list)}']`);
    else if (choosing) this.refocus?.("[data-go='compte.plan-choose']");
    this.setState({ list: null, choosing: false });
  }

  nav(change: Record<string, string | null>) {
    return (e: { preventDefault(): void }) => {
      e.preventDefault();
      void this.props.ctx.go(change);
    };
  }

  pinName(p: Pin): string {
    if (p.letter) return t("go.compte.plan.todo", { letter: p.letter });
    return p.name ?? t("go.compte.unnamed");
  }

  /** « ouvrir sur la carte → »: the town's sheet when the town is whole, else the bare map at the
   * place looked at. It goes there before the account is left (compte.ts nearMap), and again once
   * nothing covers it. */
  private toMap(place: Place) {
    const { ctx } = this.props;
    const at = this.state.look;
    if (!at || !this.map?.zoomed(at))
      return { href: ctx.href({ insee: place.code }), open: this.nav({ insee: place.code }) };
    const there = { center: at.center, zoom: at.zoom };
    const [lng, lat] = at.center;
    return {
      href: ctx.href({}).replace(/(#.*)?$/, hashOf(at.zoom, lat, lng)),
      open: (e: { preventDefault(): void }) => {
        e.preventDefault();
        ctx.map.jumpTo(there);
        void ctx.go({}).then(() => ctx.map.jumpTo(there));
      },
    };
  }

  private townKeys(e: { key: string; preventDefault(): void; nativeEvent: Event }): void {
    const box = (e.nativeEvent.target as Element).closest("ul");
    const all = [...(box?.querySelectorAll("li") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLLIElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    const picked = e.key === "Enter" || e.key === " ";
    if (e.key === "Tab") this.close();
    if (picked) {
      this.pick(at);
      this.refocus?.("[data-go='compte.plan-choose']");
    }
    if (to !== undefined) all[Math.min(all.length - 1, Math.max(0, to))]?.focus();
    if (picked || to !== undefined) e.preventDefault();
  }

  renderVals() {
    const s = this.state;
    const { ctx, of } = this.props;
    const word = (k: string, params?: Record<string, string | number>) =>
      t(`${of.words}.${k}`, params);
    const all = this.places();
    const place = this.here();
    const words = {
      group: t("go.compte.plan.group"),
      prev: t("go.compte.plan.prev"),
      next: t("go.compte.plan.next"),
      rot: t("go.compte.plan.rot"),
      map: t("go.compte.plan.map"),
      add: t("go.compte.add"),
      close: t("go.compte.close"),
      zoom: t("go.compte.plan.zoom"),
      in: t("go.compte.plan.in"),
      out: t("go.compte.plan.out"),
    };
    const add = of.add ?? null;
    if (!place) return { has: false, none: s.feed ? word("none") : null, t: words, add };
    const at = Math.min(s.idx, all.length - 1);
    const nth = { name: place.name, n: at + 1, of: all.length };
    const listed = s.list ? this.stands.find((x) => x.pins[0].id === s.list) : null;
    // The pins are the listed cameras' (the newest): a town pinned in part, or not at all, says it.
    const pinned = of.own ? cameraPins(place).length : place.cameras;
    const short = pinned < place.cameras;
    const counts = { name: place.name, n: pinned, m: place.cameras };
    const alone = all.length < 2;
    const near = s.look !== null && this.map?.zoomed(s.look) === true;
    return {
      has: true,
      none: null,
      t: words,
      // No pin at all: the view does not promise « ses caméras »; in part, the chip says it.
      label:
        short && !pinned
          ? t("go.compte.plan.bare", counts)
          : word(this.turns() && !s.keyed ? "label" : "label_still", { name: place.name }),
      of: short && pinned ? t("go.compte.plan.of", counts) : null,
      name: place.name,
      said: s.changed ? t("go.compte.plan.said", nth) : "",
      alone,
      choose: alone
        ? null
        : {
            open: String(s.choosing),
            label: t("go.compte.plan.choose", nth),
            toggle: () => this.setState({ choosing: !s.choosing, list: null }),
          },
      towns: s.choosing
        ? all.map((p, i) => ({
            name: p.name,
            count: `${int(p.cameras)}${t("go.profil.town_cameras", { n: p.cameras })}`,
            on: String(i === at),
            pick: () => {
              this.pick(i);
              this.refocus?.("[data-go='compte.plan-choose']");
            },
          }))
        : null,
      keys: (e: { key: string; preventDefault(): void; nativeEvent: Event }) => this.townKeys(e),
      list: listed
        ? {
            title: t("go.compte.plan.several", { n: listed.pins.length }),
            id: listed.pins[0].id,
            close: () => this.close(),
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
      zoom: of.own
        ? {
            closest: String(s.look !== null && this.map?.closest(s.look) === true),
            whole: String(!near),
            in: () => this.map?.zoomBy(STEP),
            out: () => this.map?.zoomBy(-STEP),
          }
        : null,
      // The tiles are OpenStreetMap's: said where they are shown (ODbL).
      credit: near,
      prev: () => this.pick(at - 1),
      next: () => this.pick(at + 1),
      map: this.toMap(place),
      add,
      rot: {
        pressed: String(this.pressed()),
        disabled: s.reduced,
        toggle: (e: MouseEvent) => this.toggle(e),
      },
    };
  }
}

/** Mounts the plan in `host`; `feed()` it the page's lists after each of the page's renders. */
export function mountPlan(
  host: HTMLElement,
  ctx: Ctx,
  of: PlanOf,
  afterRender: (root: Element) => void,
  kept: PlanKept | null = null,
) {
  let watched: Element | null = null;
  let near = false;
  const watch = (root: Element) => {
    const v3 = root.querySelector(".v3");
    if (v3 === watched) return;
    for (const io of [showing, coming]) io.disconnect();
    watched = v3;
    if (v3) for (const io of [showing, coming]) io.observe(v3);
  };
  const last = (es: IntersectionObserverEntry[]) => es[es.length - 1]?.isIntersecting ?? false;
  // Motion stops when the plan leaves the screen; the map is made when it comes near it.
  const showing = new IntersectionObserver((es) => v.setState({ seen: last(es) }));
  const coming = new IntersectionObserver(
    (es) => {
      near ||= last(es);
      draw();
    },
    { rootMargin: NEAR },
  );
  let mounted = false;
  const m = mountView(host, Plan, { ctx, of }, template, {
    afterRender: (root) => {
      afterRender(root);
      if (mounted) {
        watch(root);
        draw();
      }
    },
  });
  const v = m.view;
  let live = true;
  /** Where the town come back to was looked at from. */
  let back = kept;

  // --- what stands on the ground ---------------------------------------------------------

  const make = (tag: string, cls: string, ...inside: (Node | string)[]): HTMLElement => {
    const e = document.createElement(tag);
    e.className = cls;
    e.append(...inside);
    return e;
  };
  /** By what they stand for: one still there keeps its element, a finger may be on it. */
  let elements = new Map<string, { key: string; el: HTMLElement }>();

  const pinOf = ({ pins }: Stand): HTMLElement => {
    const first = pins[0];
    const todo = pins.every((p) => p.letter);
    const many = pins.length > 1;
    const letters = pins.map((p) => (p.letter ? `t${p.letter}` : "")).join(" ");
    const box = make(many ? "button" : "a", `icb hv ${letters}`);
    const mark = many ? String(pins.length) : (first.letter ?? "");
    const label = many
      ? t("go.compte.plan.several", { n: pins.length })
      : todo
        ? v.pinName(first)
        : t(`${of.words}.cam`, { name: v.pinName(first) });
    box.setAttribute("aria-label", label);
    box.title = label;
    box.dataset.cam = first.id;
    box.dataset.go = many ? "compte.plan-group" : `compte.plan-${todo ? "todo" : "pin"}`;
    if (many) {
      (box as HTMLButtonElement).type = "button";
      box.dataset.count = mark;
      box.setAttribute("aria-expanded", "false");
      box.addEventListener("click", () =>
        v.setState({ list: v.state.list === first.id ? null : first.id, choosing: false }),
      );
    } else {
      (box as HTMLAnchorElement).href = ctx.href({ cam: first.id });
      (box as HTMLAnchorElement).draggable = false;
      box.dataset.mark = mark;
      box.addEventListener("click", (e) => {
        if (!elsewhere(e, box)) v.nav({ cam: first.id })(e);
      });
    }
    const sticker = make("span", "gs");
    Object.assign(sticker.dataset, {
      kind: first.kind,
      size: todo ? "26" : "30",
      framed: "",
      dcKeep: "",
    });
    box.append(sticker);
    if (mark) {
      const b = make("b", "", mark);
      b.setAttribute("aria-hidden", "true");
      box.append(b);
    }
    return make("div", `pin ${todo ? "t" : "c"}`, make("div", "pb", box, make("span", "stm")));
  };

  const signOf = (place: Place): HTMLElement => {
    const sign = make("span", "sg", make("b", "", int(place.cameras)));
    sign.append(` ${t("go.profil.plan.sign", { n: place.cameras })}`);
    sign.dataset.go = "compte.plan-sign";
    return make("div", "pin sgn", make("div", "pb", sign, make("span", "stm")));
  };

  /** What stands on the stem: the pin's frame, the sign. */
  const headOf = (el: HTMLElement) => el.querySelector(".icb, .sg") as HTMLElement;

  /** A town's sign: how many cameras it has, at its name, else in its middle. */
  const signAt = (town: Drawn, el: HTMLElement) => {
    const own = town.labels.filter((l) => l.own);
    const at = own.length === 1 ? own[0].at : middle(town.bounds);
    return { at, el, head: headOf(el), height: STEM + SIGN };
  };

  /** Everything that stands, at the zoom shown. */
  const stand = (zoom: number): void => {
    const place = v.here();
    const town = place && v.state.geo[place.code];
    if (!town || !v.map) return;
    const before = elements;
    elements = new Map();
    const put = (id: string, key: string, el: () => HTMLElement): HTMLElement => {
      const had = before.get(id);
      const e = had?.key === key ? had.el : el();
      elements.set(id, { key, el: e });
      return e;
    };
    const sign = () =>
      signAt(
        town,
        put("sign", `${place.code} ${place.cameras}`, () => signOf(place)),
      );
    if (!of.own) {
      v.map.stand([sign()]);
      return;
    }
    const pin = v.state.phone ? PIN_PHONE : PIN;
    const pins = [...cameraPins(place), ...todoPins(v.state.feed?.near ?? [], town.bounds)];
    v.stands = gather(pins, apart(v.state.phone ? SEEN_PHONE : PIN), zoom);
    v.map.own(place.items.map((c) => c.id));
    const standing: Standing[] = v.stands.map((s) => {
      const el = put(s.pins[0].id, JSON.stringify(s.pins), () => pinOf(s));
      const height = STEM + pin + (s.pins.length > 1 || s.pins[0].letter ? COUNT : 0);
      return { at: s.at, el, head: headOf(el), height, reach: STEM + pin / 2 };
    });
    // None of its cameras among those listed: the sign, on the whole town.
    if (place.cameras && !cameraPins(place).length && !v.map.zoomed(v.map.look()))
      standing.push(sign());
    v.map.stand(standing);
    // Its group came apart: its list goes.
    const { list } = v.state;
    if (list && !v.stands.some((s) => s.pins[0].id === list && s.pins.length > 1))
      v.setState({ list: null });
    afterRender(host);
  };

  // --- the town drawn --------------------------------------------------------------------

  let shown = "";
  let stood: unknown[] = [];
  const asked = new Set<string>();
  /** The town chosen, on the map: made the first time, once near the screen. */
  function draw(): void {
    const place = v.here();
    const box = host.querySelector(".ph9");
    if (!live || !near || !place || !box) return;
    const town = v.state.geo[place.code];
    if (!town) {
      if (asked.has(place.code)) return;
      asked.add(place.code);
      void ground(place).then((g) => {
        if (live) v.setState({ geo: { ...v.state.geo, [place.code]: g } });
      });
      return;
    }
    v.map ??= new PlanMap({
      ctx,
      own: of.own,
      closest: () => (v.state.phone ? CLOSEST.phone : CLOSEST.wide),
      label: t("go.compte.plan.ground"),
      taken: () => v.setState({ rot: false }),
      keyed: (keyed) => v.setState({ keyed }),
      settled: (look) => v.setState({ look }),
      regather: stand,
    });
    v.map.over = () => host.querySelectorAll(OVER);
    if (v.map.box.parentElement !== box) box.replaceChildren(v.map.box);
    if (shown !== place.code) {
      shown = place.code;
      const look = back?.town === place.code ? back.look : null;
      back = null;
      if (look) v.setState({ rot: false });
      v.map.show(town, look);
    }
    // Drawn again when the lists or the screen changed.
    const now = [place, v.state.feed, v.state.phone];
    if (now.some((x, i) => x !== stood[i])) {
      stood = now;
      if (v.map.ready()) stand(v.map.look().zoom);
    }
    for (const [id, { el }] of elements)
      el.querySelector("[aria-expanded]")?.setAttribute(
        "aria-expanded",
        String(v.state.list === id),
      );
    v.map.turn(v.turns());
  }

  /** The town's ground from its département's file; without it, a frame of its bounds (the index
   * of areas, else around the cameras). */
  const ground = async (p: Place): Promise<Drawn> => {
    const file = await outlines(depOf(p.code));
    const shape = file && drawn(file, p.code);
    if (shape) return shape;
    const index = (await areaIndex()) as Parameters<typeof boundsOf>[0];
    const pts = p.items.flatMap((c) => (c.at ? [c.at] : []));
    return framed((boundsOf(index, p.code) as Bounds | null) ?? boundsAround(pts) ?? NOWHERE);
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
    if (e.key !== "Escape" || !(v.state.list || v.state.choosing)) return;
    e.stopPropagation();
    e.preventDefault();
    v.close();
  };
  // Before the shell's own Escape, which closes the page.
  window.addEventListener("keydown", key, true);
  // The towns' list closes on a press beside it.
  const beside = (e: PointerEvent) => {
    const el = e.target as Element | null;
    v.saw = v.pressed();
    if (v.state.choosing && !el?.closest?.(".tw9, .nm3")) v.setState({ choosing: false });
  };
  window.addEventListener("pointerdown", beside, true);
  const focus = (sel: string) =>
    requestAnimationFrame(() =>
      host.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true }),
    );
  v.refocus = focus;

  let list: string | null = null;
  let choosing = false;
  v.componentDidUpdate = () => {
    if (v.state.list && v.state.list !== list) focus(".gl h3");
    if (v.state.choosing && !choosing) focus(".tw9 [aria-selected='true']");
    list = v.state.list;
    choosing = v.state.choosing;
  };
  mounted = true;
  return {
    box: host,
    feed(f: Feed) {
      const s = v.state.feed;
      if (s && s.towns === f.towns && s.cameras === f.cameras && s.near === f.near) return;
      const first = !s;
      const here = v.here()?.code;
      v.setState({ feed: f });
      // Its order may have changed with its figures: the same town.
      const code = first ? kept?.town : here;
      const idx = v.places().findIndex((p) => p.code === code);
      if (idx >= 0) v.setState({ idx });
    },
    /** What it shows, for Back (`null`: nothing yet). */
    kept(): PlanKept | null {
      const place = v.here();
      if (!place) return kept;
      const { look } = v.state;
      if (!look || shown !== place.code) return back ?? { town: place.code, look: null };
      return { town: place.code, look: v.map?.zoomed(look) ? look : null };
    },
    unmount() {
      live = false;
      document.removeEventListener("visibilitychange", visible);
      reduced.removeEventListener("change", less);
      phone.removeEventListener("change", sized);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", beside, true);
      showing.disconnect();
      coming.disconnect();
      v.map?.unmount();
      v.map = null;
      m.unmount();
    },
    view: v,
  };
}
