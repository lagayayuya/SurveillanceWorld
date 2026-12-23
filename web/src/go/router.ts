// The map page's router: the one module that writes which screen is open into the address.
// Screens are reached by query parameters on « / » only (the server answers an unknown path
// with a 404): `?cam=`, `?insee=`, `?dep=`, `?page=`, `?compte=`… — the registry (views.ts)
// says which parameters open which screen, in order of precedence. Opening a screen pushes a
// step of the history, so that the browser's Back closes it and returns to the screen before;
// ✕ on a screen opened in this page steps back the same way, ✕ on a screen the page was
// opened at (a link) replaces its step with its parent's. The other parameters (`?est`, `?f`,
// `?op`, `?mode`, `?debug`…) are the map's state, not screens: carried over, never cleared.
// The hash (`#z/lat/lng`) is the map's position, kept.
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
};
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
  back(): void;
  state(): unknown;
  onPop(listener: () => void): void;
};

/** How far this page has pushed: a step we pushed has depth ≥ 1 (Back stays in the page). */
type Mark = { go?: { depth: number } };
const depthOf = (state: unknown): number => {
  const d = (state as Mark | null)?.go?.depth;
  return typeof d === "number" && d > 0 ? d : 0;
};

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
  private seq = 0;
  private listeners: ((m: RouteMatch | null) => void)[] = [];

  private env: RouterEnv;
  private resolver: Resolver;
  /** Mount the screen `m` (the shell gives its host); null when it has nothing to mount. */
  private mount: (m: RouteMatch) => Promise<Mounted | null>;

  constructor(
    env: RouterEnv,
    resolver: Resolver,
    mount: (m: RouteMatch) => Promise<Mounted | null>,
  ) {
    this.env = env;
    this.resolver = resolver;
    this.mount = mount;
    env.onPop(() => {
      if (env.foreign()) return;
      void this.apply();
    });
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

  /** Back to the bare map, or to `parent` (a screen's parameters), as ✕ does: a step back
   * when the screen was opened in this page, else its step replaced by the parent's. */
  close(parent: Record<string, string | null> = {}): Promise<void> {
    this.dismissed = true;
    if (!this.env.aside() && depthOf(this.env.state()) > 0) {
      this.env.back();
      return Promise.resolve();
    }
    this.write(this.href(parent), true);
    return this.apply();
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
    const state = (this.env.state() ?? {}) as Record<string, unknown>;
    const depth = depthOf(state);
    if (replace) this.env.replace(url, { ...state, go: { depth } });
    else this.env.push(url, { go: { depth: depth + 1 } });
  }

  /** Show what the address says: the same screen updated, or the old one unmounted and the new
   * one mounted (the latest call wins when mounts overlap). */
  async apply(): Promise<void> {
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
      view = await this.mount(next);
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
export function browserEnv(url: {
  mapAddress(): string;
  isAside(): boolean;
  setAside(a: string): void;
  writeAddress(a: string, state: unknown, push: boolean): void;
}): RouterEnv {
  return {
    address: () => url.mapAddress(),
    aside: () => url.isAside(),
    setAside: (a) => url.setAside(a),
    foreign: () => /^\/registre(\/|$)/.test(window.location.pathname),
    push: (u, s) => url.writeAddress(u, s, true),
    replace: (u, s) => url.writeAddress(u, s, false),
    back: () => window.history.back(),
    state: () => window.history.state,
    onPop: (l) => window.addEventListener("popstate", l),
  };
}
