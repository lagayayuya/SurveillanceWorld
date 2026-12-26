// The map page's router: the one module that writes which screen is open into the address.
// Screens are reached by query parameters on « / » only (the server answers an unknown path
// with a 404): `?cam=`, `?insee=`, `?dep=`, `?page=`, `?compte=`… — the registry (views.ts)
// says which parameters open which screen, in order of precedence. Opening a screen pushes a
// step of the history. The other parameters (`?est`, `?f`, `?op`, `?mode`, `?debug`…) are the
// map's state, not screens: carried over, never cleared. The hash (`#z/lat/lng`) is the map's
// place, one per step: the one the map had when the step was left.
//
// Two ways back (2026-12-26). The browser's Back gives the screen before and its place: the map
// goes there. ✕ (Escape, a tap beside) never moves the map: what comes back is what was under, if
// the map still shows it, else nothing (`below`). ✕ adds no step. It goes back over those of what
// it closes, and the step it lands on takes the map's present place; when nothing may come back it
// leaves the bare map in the closed screen's own step, so that Back gives the screen before it,
// never the one just closed.
// Pure: the address and the history come through `RouterEnv`, so that node's tests drive it.
// With the index (SITE_INDEX), the register owns the page's address under /registre/… and
// keeps the map's aside (url.ts setAside): the router then reads and writes that address and
// never touches the history; a step of the register is not ours (popstate ignored there).

/** A screen's parameters, as read from the address. */
export type Params = Record<string, string>;

/** What the router needs of the registry (views.ts). */
export type Resolver = {
  /** Every parameter that opens a screen (cleared when another screen opens). */
  screenKeys: readonly string[];
  /** The first route whose parameters are in `q`, with its parameters and a key telling one
   * subject from another (a camera's id): null for the bare map. */
  resolve(q: URLSearchParams): RouteMatch | null;
  /** What closing the screen `name` may show again. */
  layer(name: string): Layer;
  /** The territory `m` is inside the territory `of` (a commune of the département). */
  within(m: RouteMatch, of: RouteMatch): boolean;
};
/** - area: a territory's panel, ✕ on a camera or on another territory may bring it back;
 * - camera: a camera's sheet;
 * - panel: beside the map, over one of those two (the filters, an add);
 * - over: a page or a dialog over everything: ✕ shows what it covered. */
export type Layer = "area" | "camera" | "panel" | "over";
/** West, south, east, north. */
export type Extent = [number, number, number, number];
export type RouteMatch = { name: string; key: string; params: Params };

/** A mounted screen, as the router drives it. */
export type Mounted = { update?(params: Params): void; unmount(): void };

export type RouterEnv = {
  /** The map's address: path, query and hash (the page's, or the one aside under the register). */
  address(): string;
  /** The register holds the page's address (url.ts isAside). */
  aside(): boolean;
  /** Set the map's address aside (while aside) — no history step. */
  setAside(url: string): void;
  /** The page's own path is the register's: its popstate is not ours. */
  foreign(): boolean;
  push(url: string, state: unknown): void;
  replace(url: string, state: unknown): void;
  /** `n` steps back. */
  back(n: number): void;
  state(): unknown;
  onPop(listener: () => void): void;
  /** The map, absent from a test that has none. */
  map?: RouterMap;
};

export type RouterMap = {
  /** Stops where it is. */
  stop(): void;
  /** Its present place becomes the current step's. */
  keep(): void;
  /** It goes to the current step's place. */
  restore(): void;
  /** Where the screen's subject stands, when it is known. */
  extent(m: RouteMatch): Extent | null;
  /** Some of the subject is in the part of the map that is seen (`at`: where it stood). */
  shows(m: RouteMatch, at: Extent | null): boolean;
};

/** How a screen comes up: opened; given back with its place by the browser's Back or Forward, or by
 * the page loaded again (« opened » when that place is unknown, or the step was left in flight); or
 * under what ✕ has closed, the map staying where it is. */
export type Arrival = "opened" | "back" | "closed";

/** A step this page has left: its screen's parameters (« » for the bare map) and where it stood. */
type Step = { q: string; at?: Extent };
/** What a step of ours carries: how far this page has pushed (depth ≥ 1: Back stays in the page), the
 * steps before it, the nearest last, and `loose` for as long as the map has not come to where the screen
 * takes it: the place kept is not the screen's yet. In the step itself, it is there however the step is
 * left, by Back, by ✕ or by the page loaded again. */
type Mark = { go?: { depth: number; trail?: Step[]; loose?: boolean } };
const depthOf = (state: unknown): number => {
  const d = (state as Mark | null)?.go?.depth;
  return typeof d === "number" && d > 0 ? d : 0;
};
const trailOf = (state: unknown): Step[] => {
  const t = (state as Mark | null)?.go?.trail;
  return Array.isArray(t) ? t : [];
};
/** The steps remembered; further back, ✕ looks for nothing. */
const TRAIL = 40;
/** A step back asked for is waited for this long, in ms: a second ✕ meanwhile is the same. */
const LEAVING = 1000;

export type GoOptions = {
  /** Replace the current step instead of pushing one (a camera tapped while another is open). */
  replace?: boolean;
  /** Keep the other screens' parameters (a sub-page's own); by default they are cleared. */
  keep?: boolean;
};

export class Router {
  private current: { match: RouteMatch; view: Mounted | null } | null = null;
  /** While a screen is unmounted: was it closed (close(): ✕, Escape, « carte »), not left by a
   * link followed in it? The keyboard then goes back to what opened it (main.ts). */
  closing = false;
  private dismissed = false;
  private awaited = Number.NEGATIVE_INFINITY;
  private seq = 0;
  private listeners: ((m: RouteMatch | null) => void)[] = [];

  private env: RouterEnv;
  private resolver: Resolver;
  /** Mount the screen `m` (the shell gives its host); null when it has nothing to mount. */
  private mount: (m: RouteMatch, arrival: Arrival) => Promise<Mounted | null>;

  constructor(
    env: RouterEnv,
    resolver: Resolver,
    mount: (m: RouteMatch, arrival: Arrival) => Promise<Mounted | null>,
  ) {
    this.env = env;
    this.resolver = resolver;
    this.mount = mount;
    env.onPop(() => {
      const closed = this.dismissed;
      this.awaited = Number.NEGATIVE_INFINITY;
      if (env.foreign()) return;
      // The register's step before: the map's address is still aside, its place with it.
      if (env.aside()) return void this.apply();
      // Asked first: the map going to the step's place says it has come (settled).
      const given = this.given();
      if (closed) {
        // What was still coming for the closed screen may have set it off again meanwhile.
        env.map?.stop();
        env.map?.keep();
        this.settled();
      } else env.map?.restore();
      void this.apply(closed ? "closed" : given);
    });
  }

  /** The page loaded again: what it showed, where it was. (A link: `apply`.) */
  resume(): Promise<void> {
    return this.apply(this.given());
  }

  /** The map has come to where the open screen takes it, or was taken elsewhere by hand. */
  settled(): void {
    if (!this.env.aside() && !this.env.foreign() && this.isLoose()) this.loosen(false);
  }

  private isLoose(): boolean {
    return (this.env.state() as Mark | null)?.go?.loose === true;
  }

  /** How the present step's screen is given back. */
  private given(): Arrival {
    return this.isLoose() || !this.parts().hash ? "opened" : "back";
  }

  private loosen(loose: boolean): void {
    const state = (this.env.state() ?? {}) as Record<string, unknown> & Mark;
    const go = { depth: depthOf(state), trail: trailOf(state), ...(loose && { loose }) };
    this.env.replace(this.env.address(), { ...state, go });
  }

  /** The screen shown (null: the bare map). */
  get route(): RouteMatch | null {
    return this.current?.match ?? null;
  }

  /** Told after each change of screen (the shell's breadcrumb, the bench's `current()`). */
  onChange(listener: (m: RouteMatch | null) => void): void {
    this.listeners.push(listener);
  }

  private search(): URLSearchParams {
    const a = this.env.address();
    const q = a.indexOf("?");
    const h = a.indexOf("#");
    return new URLSearchParams(q < 0 ? "" : a.slice(q + 1, h < 0 ? undefined : h));
  }

  private parts(): { path: string; hash: string } {
    const a = this.env.address();
    const h = a.indexOf("#");
    const hash = h < 0 ? "" : a.slice(h);
    const before = h < 0 ? a : a.slice(0, h);
    const q = before.indexOf("?");
    return { path: q < 0 ? before : before.slice(0, q), hash };
  }

  /** The address with `change` applied: screen parameters cleared unless `keep`. */
  href(change: Record<string, string | null>, keep = false): string {
    const q = this.search();
    if (!keep) for (const k of this.resolver.screenKeys) q.delete(k);
    for (const [k, v] of Object.entries(change)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    const { path, hash } = this.parts();
    const s = q.toString().replace(/=(?=&|$)/g, "");
    return `${path}${s ? `?${s}` : ""}${hash}`;
  }

  /** Open a screen: its parameters in the address, a step pushed (or replaced), then shown. The
   * address she is at already adds none: ✕ would come back to the same screen. */
  go(change: Record<string, string | null>, opts: GoOptions = {}): Promise<void> {
    const url = this.href(change, opts.keep);
    this.write(url, opts.replace === true || url === this.href({}, true));
    return this.apply();
  }

  /** ✕: the screen closed, the map left where it is (above, « Two ways back »). A screen the page was
   * opened at gives way to `parent` (a screen's parameters), or to the bare map. */
  close(parent: Record<string, string | null> = {}): Promise<void> {
    if (performance.now() - this.awaited < LEAVING) return Promise.resolve();
    this.dismissed = true;
    const { env } = this;
    env.map?.stop();
    const stay = env.aside() || depthOf(env.state()) === 0;
    const n = stay ? 0 : this.below();
    if (n > 0) {
      this.awaited = performance.now();
      env.back(n);
      return Promise.resolve();
    }
    const url = this.href(stay ? parent : {});
    if (env.aside()) env.setAside(url);
    else env.replace(url, { go: { depth: depthOf(env.state()), trail: trailOf(env.state()) } });
    // A map stopped says nothing of where it is.
    env.map?.keep();
    return this.apply("closed");
  }

  /** How many steps back what ✕ shows again is; 0: nothing is, the bare map. */
  private below(): number {
    const { resolver } = this;
    const trail = trailOf(this.env.state());
    const read = (n: number) => {
      const step = trail.at(-n);
      const m = step ? resolver.resolve(new URLSearchParams(step.q)) : null;
      return { bare: !step?.q, m, at: step?.at ?? null };
    };
    const shows = (s: ReturnType<typeof read>) => !s.m || (this.env.map?.shows(s.m, s.at) ?? true);
    const cur = resolver.resolve(this.search());
    const layer = cur ? resolver.layer(cur.name) : "over";
    // A dialog, a page: what it covers. (Steps of a page from before this one: as far.)
    if (layer === "over" || trail.length === 0) return 1;
    if (layer === "panel") {
      const s = read(1);
      return s.m && resolver.layer(s.m.name) !== "over" && !shows(s) ? 0 : 1;
    }
    // A camera, a territory: the last other territory opened since the bare map, over the cameras
    // seen since and the search or the page that led here.
    for (let n = 1; n <= trail.length; n++) {
      const s = read(n);
      if (s.bare) return n === 1 ? 1 : 0;
      if (!s.m || resolver.layer(s.m.name) !== "area") continue;
      if (s.m.name === cur?.name && s.m.key === cur.key) continue;
      // The commune she went up from, to its département.
      if (cur && resolver.within(s.m, cur)) continue;
      return shows(s) ? n : 0;
    }
    return 0;
  }

  /** The screen's parameters changed in place (a tab, a filter of the screen): no new step. */
  note(change: Record<string, string | null>): void {
    this.write(this.href(change, true), true);
  }

  private write(url: string, replace: boolean): void {
    if (this.env.aside()) {
      this.env.setAside(url);
      return;
    }
    const state = (this.env.state() ?? {}) as Record<string, unknown> & Mark;
    const depth = depthOf(state);
    const trail = trailOf(state);
    if (replace) {
      this.env.replace(url, { ...state, go: { ...state.go, depth, trail } });
      return;
    }
    const left = this.search();
    const m = this.resolver.resolve(left);
    for (const k of [...left.keys()]) if (!this.resolver.screenKeys.includes(k)) left.delete(k);
    const at = m && this.env.map?.extent(m);
    const step: Step = { q: left.toString(), ...(at && { at }) };
    this.env.push(url, { go: { depth: depth + 1, trail: [...trail, step].slice(-TRAIL) } });
  }

  /** Show what the address says: the same screen updated, or the old one unmounted and the new
   * one mounted (the latest call wins when mounts overlap). */
  async apply(arrival: Arrival = "opened"): Promise<void> {
    const next = this.resolver.resolve(this.search());
    const cur = this.current;
    const dismissed = this.dismissed;
    this.dismissed = false;
    // The same screen, even one still mounting (a row tapped twice): it is not mounted again,
    // and its mount is not taken for an overtaken one.
    if (cur && next && cur.match.name === next.name && cur.match.key === next.key) {
      cur.match = next;
      cur.view?.update?.(next.params);
      return;
    }
    if (!cur && !next) return;
    const layer = next && this.resolver.layer(next.name);
    const goes = arrival === "opened" && (layer === "area" || layer === "camera");
    if (!this.env.aside() && !this.env.foreign() && goes !== this.isLoose()) this.loosen(goes);
    const seq = ++this.seq;
    const entry = next ? { match: next, view: null as Mounted | null } : null;
    this.current = entry;
    this.closing = dismissed;
    try {
      cur?.view?.unmount();
    } catch (e) {
      console.error("unmount", cur?.match.name, e);
    }
    this.closing = false;
    for (const l of this.listeners) l(next);
    if (!next) return;
    let view: Mounted | null = null;
    try {
      view = await this.mount(next, arrival);
    } catch (e) {
      console.error("mount", next.name, e);
    }
    if (seq !== this.seq || !entry || this.current !== entry) {
      view?.unmount();
      return;
    }
    entry.view = view;
    // Its parameters changed while it mounted.
    if (entry.match !== next) view?.update?.(entry.match.params);
  }
}

/** The browser's address and history (url.ts keeps the map's aside under the register). */
export function browserEnv(
  url: {
    mapAddress(): string;
    isAside(): boolean;
    setAside(a: string): void;
    writeAddress(a: string, state: unknown, push: boolean): void;
  },
  map: RouterMap,
): RouterEnv {
  return {
    address: () => url.mapAddress(),
    aside: () => url.isAside(),
    setAside: (a) => url.setAside(a),
    foreign: () => /^\/registre(\/|$)/.test(window.location.pathname),
    push: (u, s) => url.writeAddress(u, s, true),
    replace: (u, s) => url.writeAddress(u, s, false),
    back: (n) => window.history.go(-n),
    state: () => window.history.state,
    onPop: (l) => window.addEventListener("popstate", l),
    map,
  };
}
