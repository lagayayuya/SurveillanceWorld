// The account page's commune « in 3D » (boards G-Compte, the middle column): a flat plan of
// the commune tilted in CSS 3D that turns by itself, the account's cameras and what is to do
// nearby standing on it, a switcher above and the rotation's button. Markup and CSS only (not a
// MapLibre view): plan.ts draws, this file feeds it. The page gives it its lists (feed()); the
// positions are the map's loaded tiles' (the API's inventory carries none, and the map is
// never moved from here), the commune's bounds the site's index of areas, asked once the plan
// is on screen, its outline the admin tiles' polygon when one tile holds the whole commune.
import { t } from "../../i18n";
import { areaIndex, boundsOf } from "../commune/mapside.ts";
import { mount as mountView, View } from "../dc.ts";
import type { Ctx } from "../views.ts";
import type { Todo } from "./lists.ts";
import type { InvCamera } from "./model.ts";
import template from "./plan.html?raw";
import "./plan.css";
import {
  type Bounds,
  boundsAround,
  cameraPins,
  framePath,
  outlinePath,
  type Piece,
  type Pin,
  type Place,
  places,
  todoPins,
  wholeOutline,
} from "./plan.ts";

/** What the page gives the plan: the dashboard's communes, the inventory as listed, the rows
 * of « à faire tout près ». */
export type Feed = {
  communes: { code: string; name: string; cameras: number }[];
  cameras: InvCamera[];
  near: Todo[];
};

type Geo = { bounds: Bounds | null; outline: string | null };
type State = {
  feed: Feed | null;
  idx: number;
  /** The visitor's switch (« tourne seule »). */
  rot: boolean;
  /** The tab shows, the plan is in the viewport, the visitor asks for less motion. */
  tab: boolean;
  seen: boolean;
  reduced: boolean;
  /** The map's cameras' positions as last read, the areas' bounds and outlines as drawn. */
  at: Map<string, [number, number]>;
  geo: Map<string, Geo>;
};
type Props = { ctx: Ctx };

/** Idle events given to the tiles to hold what a place needs, after which it is a frame. */
const TRIES = 8;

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
      at: new Map(),
      geo: new Map(),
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
    this.setState({ idx: (this.state.idx + by + n) % n });
  }

  renderVals() {
    const s = this.state;
    const all = this.places();
    const place = this.here();
    const still = !s.rot || !s.tab || !s.seen || s.reduced;
    const words = {
      group: t("go.compte.plan.group"),
      prev: t("go.compte.plan.prev"),
      next: t("go.compte.plan.next"),
      rot: t("go.compte.plan.rot"),
    };
    if (!place) return { has: false, none: s.feed ? t("go.compte.plan.none") : null, t: words };
    const geo = s.geo.get(place.code);
    const bounds = geo?.bounds ?? null;
    const ctx = this.props.ctx;
    const open = (id: string) => (e: { preventDefault(): void; nativeEvent: Event }) => {
      const m = e.nativeEvent as MouseEvent;
      if (m.ctrlKey || m.metaKey) return;
      e.preventDefault();
      void ctx.go({ cam: id });
    };
    const pin = (p: Pin, todo: boolean) => ({
      cls: todo ? "t" : "c",
      x: p.x,
      y: p.y,
      id: p.id,
      open: open(p.id),
      label: todo
        ? t("go.compte.plan.todo", { letter: p.mark })
        : t("go.compte.plan.cam", { n: p.mark }),
      hook: todo ? "compte.plan-todo" : "compte.plan-pin",
      mark: p.mark,
      kind: p.kind,
      size: todo ? 26 : 30,
    });
    const pins: ReturnType<typeof pin>[] = [];
    if (bounds) {
      for (const p of cameraPins(place, (id) => s.at.get(id) ?? null, bounds))
        pins.push(pin(p, false));
      for (const p of todoPins(s.feed?.near ?? [], bounds)) pins.push(pin(p, true));
    }
    return {
      has: true,
      none: null,
      t: words,
      label: t(still ? "go.compte.plan.label_still" : "go.compte.plan.label", {
        name: place.name,
      }),
      still: still ? " still" : "",
      outline: {
        d: geo?.outline ?? framePath(bounds ?? SQUARE),
        kind: geo?.outline ? "tiles" : "frame",
      },
      pins,
      name: place.name,
      dashes: all.map((_, i) => (i === Math.min(s.idx, all.length - 1) ? "on" : "")),
      alone: all.length < 2,
      prev: () => this.go(-1),
      next: () => this.go(1),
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
export function mountPlan(host: HTMLElement, ctx: Ctx, afterRender: (root: Element) => void) {
  // Motion stops when the tab is hidden, when the plan leaves the screen, when asked for less.
  let view: Plan | undefined;
  let io: IntersectionObserver | null = null;
  let watched: Element | null = null;
  const watch = (root: Element) => {
    const v3 = root.querySelector(".v3");
    if (v3 === watched) return;
    io?.disconnect();
    watched = v3;
    if (!v3 || typeof IntersectionObserver === "undefined") return;
    io ??= new IntersectionObserver((es) => {
      const last = es[es.length - 1];
      if (last) view?.setState({ seen: last.isIntersecting });
    });
    io.observe(v3);
  };
  const m = mountView(host, Plan, { ctx }, template, {
    afterRender: (root) => {
      afterRender(root);
      watch(root);
    },
  });
  view = m.view;
  const v = m.view;
  const map = ctx.map;
  let live = true;

  // What the tiles hold: the account's cameras' positions (by id), a commune's polygon.
  const readAt = (): boolean => {
    const f = v.state.feed;
    const place = v.here();
    if (!f || !place) return false;
    const want = new Set(place.items.map((c) => c.id));
    const at = new Map(v.state.at);
    let got = false;
    // The API's own points first (the account's page: game.py inventory `at`); the map's
    // loaded tiles fill what an older answer lacks.
    for (const c of f.cameras) {
      if (!c.at || !want.has(c.camera) || at.has(c.camera)) continue;
      at.set(c.camera, c.at);
      got = true;
    }
    for (const f2 of map.querySourceFeatures("detail", { sourceLayer: "cameras" })) {
      const id = String(f2.properties?.id ?? "");
      if (!want.has(id) || f2.geometry.type !== "Point" || at.has(id)) continue;
      at.set(id, f2.geometry.coordinates as [number, number]);
      got = true;
    }
    if (got) v.setState({ at });
    return want.size > at.size;
  };

  const setGeo = (code: string, g: Geo) => {
    const geo = new Map(v.state.geo);
    geo.set(code, g);
    v.setState({ geo });
  };

  /** The place's bounds (the index of areas, else around the cameras the tiles hold) and its
   * outline (the tiles' polygon when one tile holds it whole, else the bounds' frame). */
  let index: Record<string, [string, string, Bounds]> | null = null;
  const place = () => {
    const p = v.here();
    if (!p) return;
    const known = v.state.geo.get(p.code);
    // The commune's own bounds as soon as the index is in, whatever stood for them before: kept,
    // the box around the cameras set the scale, and the commune's outline left the column.
    let bounds = (index && boundsOf(index, p.code)) ?? known?.bounds ?? null;
    if (!bounds) {
      const pts = p.items.map((c) => v.state.at.get(c.id)).filter((x) => x !== undefined);
      bounds = boundsAround(pts as [number, number][]);
    }
    let outline = known?.outline ?? null;
    if (!outline && bounds && index?.[p.code]) {
      const pieces: Piece[] = [];
      for (const f of map.querySourceFeatures("admin", { sourceLayer: "communes" })) {
        if (String(f.properties?.c) !== p.code) continue;
        const g = f.geometry;
        const polys =
          g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
        for (const rings of polys) pieces.push({ code: p.code, rings: rings as Piece["rings"] });
      }
      const whole = wholeOutline(pieces, [p.code], (c) => index?.[c]?.[2] ?? null);
      if (whole && bounds) outline = outlinePath(whole, bounds) || null;
    }
    if (bounds !== known?.bounds || outline !== (known?.outline ?? null))
      setGeo(p.code, { bounds, outline });
  };

  // The tiles come in as the map settles: a few idle events are given them.
  let tries = 0;
  const idle = () => {
    if (!live) return;
    const more = readAt();
    place();
    const p = v.here();
    const g = p && v.state.geo.get(p.code);
    if (!more && g?.outline) return stop();
    if (++tries >= TRIES) stop();
  };
  const stop = () => {
    map.off("idle", idle);
  };
  const start = () => {
    tries = 0;
    stop();
    map.on("idle", idle);
    readAt();
    place();
  };

  // Everything the plan waits for starts once it is on screen: the index of areas (a file
  // the page itself does not ask) is fetched after the lists are drawn, never before.
  let asked = false;
  const afterFirstFrame = () => {
    if (asked || !live) return;
    asked = true;
    void areaIndex().then((idx) => {
      if (!live) return;
      index = idx as typeof index;
      place();
    });
  };

  const visible = () => view?.setState({ tab: !document.hidden });
  document.addEventListener("visibilitychange", visible);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const less = () => view?.setState({ reduced: reduced.matches });
  reduced.addEventListener("change", less);

  // A place shown (the first, or another one chosen) is read from the tiles again.
  let lastCode = "";
  v.componentDidUpdate = () => {
    const p = v.here();
    if (p && p.code !== lastCode) {
      lastCode = p.code;
      start();
    }
  };
  return {
    box: host,
    feed(f: Feed) {
      const s = v.state.feed;
      if (s && s.communes === f.communes && s.cameras === f.cameras && s.near === f.near) return;
      v.setState({ feed: f });
      requestAnimationFrame(afterFirstFrame);
    },
    unmount() {
      live = false;
      stop();
      document.removeEventListener("visibilitychange", visible);
      reduced.removeEventListener("change", less);
      io?.disconnect();
      m.unmount();
    },
    view,
  };
}
