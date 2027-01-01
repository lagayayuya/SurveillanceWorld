// Surveillance Go's shell: the top bar (the logo, search, « filtres », « ? », the mode, the
// account; on a phone the logo, « filtres », the account and « ⋯ », the menu: board G-Menu-tel), the
// same over the map and over every page, the map's controls and
// attribution, the legend's frame, and the hosts every screen is drawn in (go/views.ts says
// which): the 500 px panel at the right (on a phone the sheet, bottomsheet.ts's gestures), a
// side host under the bar, a window over the map, a full page, a modal. The bar, the controls
// and the frame are the boards' markup (shell.html, rendered by go/dc.ts); the hosts are kept
// nodes the screens fill. Nothing here knows a screen: main.ts gives the actions, the router
// mounts the screens (go/router.ts). Test hooks: data-go="shell.*".
import { BottomSheet, type SheetState } from "../bottomsheet";
import { t } from "../i18n";
import { SITE_INDEX } from "../index-flag";
import { isPhone, PHONE_QUERY } from "../layout";
import { chooseLite, liteShown, onLite } from "../lite.ts";
import { type Mode, mode, onTheme } from "../theme";
import { LOGO, nameParts } from "./brand.ts";
import { fitCrumbs } from "./crumbfit.ts";
import { elsewhere, type Handler, mount, View } from "./dc.ts";
import { shareButton } from "./share.ts";
import template from "./shell.html?raw";
import "./shell.css";
import type { HostKind } from "./views.ts";

/** What the bar's and the controls' buttons do (main.ts). */
export type ShellActions = {
  home(): void;
  search(): void;
  filters(): void;
  about(): void;
  account(): void;
  legal(): void;
  /** A link of the breadcrumb followed, and its address: the filters and the map's place with it. */
  go(to: Lead): void;
  href(to: Lead): string;
  toggleMode(): void;
  zoomIn(): void;
  zoomOut(): void;
  /** « réessayer » over a map whose tiles do not come. */
  reload(): void;
  /** What waits to leave, from the « hors ligne » bar. */
  waiting(): void;
  /** The one address of what is open (texte.ts), for « partager ». */
  link(): string;
  estimate(i: number): void;
};

/** What the bar and the legend's frame show, given by main.ts and updated by it. */
export type ShellData = {
  estimates: { i: number; label: string; on: boolean }[];
  /** The map's credit: the build's day (empty: unknown), the sources, OpenStreetMap's own. */
  credit: { day: string; sources: string; osm: string };
  /** No search screen yet: the button says so (aria-disabled). */
  searchReady: boolean;
  filtersOpen: boolean;
  /** The filters' choices pressed (« filtres · 2 »; 0: none). */
  filtersCount?: number;
  /** One of the account's own screens is open. */
  accountOpen?: boolean;
  /** Without network (offline/): the bar under the bar, what waits to leave, and the commune kept to
   * go to when the view is of none (null: there is nothing to say of it). */
  offline?: { waiting: number; elsewhere: string | null } | null;
};

/** A screen's parameters, as the router's `go` and `href` take them. */
export type Lead = Record<string, string | null>;
/** A link of the panel's breadcrumb: a destination (`to`) or the current place (none). */
export type Crumb = { label: string; to?: Lead };
/** Where the bar's and the attribution's own links lead. */
const LEADS: Record<string, Lead> = {
  "shell.home": {},
  "shell.legal": { page: "mentions-legales" },
  "shell.legal-more": { page: "mentions-legales" },
  "shell.offline": { horsligne: "" },
  "shell.offline-more": { horsligne: "" },
  "shell.waiting": { horsligne: "" },
  "shell.menu.search": { q: "" },
  "shell.menu.about": { projet: "" },
  "shell.menu.offline": { horsligne: "" },
  "shell.menu.legal": { page: "mentions-legales" },
};

/** A host given to a screen: where it draws, and what it may ask of the frame around it. */
export type Host = {
  kind: HostKind;
  /** The screen's own element. */
  el: HTMLElement;
  /** The panel's breadcrumb (panel only). On a phone it heads the sheet with its ✕ where the
   * board draws it (G-Commune-tel, C-Histo-tel, G-Fiche-histo-tel): `onPhone` false keeps the
   * handle and its ✕ alone (G-Fiche-tel, C-Filtres-tel). */
  crumbs(list: Crumb[], onPhone?: boolean): void;
  /** The panel's fixed foot, shown while it has content (panel only). */
  foot: HTMLElement;
  /** The host's accessible name (the panel, the page, the dialog). */
  label(text: string): void;
  /** The phone's sheet: peek, half (`least` px high when half the screen is less) or full (panel
   * only). */
  sheet(state: SheetState, least?: number): void;
};

type Props = {
  actions: ShellActions;
  data: () => ShellData;
};
type State = {
  menuOpen: boolean;
  mode: Mode;
  /** The « mode léger » switch. */
  lite: boolean;
  legendTitle: string;
  legend: boolean;
  /** No room for the legend's box beside the panel (a tablet): it is a button that unfolds it. On a
   * phone the legend heads the filters (go/filtres/). */
  legendFolds: boolean;
  legendOpen: boolean;
  /** Some of the map does not come (tilewatch.ts). */
  lost: boolean;
  /** « réessayer » pressed: « … » until the answer, then it says that nothing came. */
  again: "no" | "asking" | "still";
};

/** « réessayer » says « … » this long at least. */
const ASKING_MS = 500;

class ShellView extends View<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      menuOpen: false,
      mode: mode(),
      lite: liteShown(),
      legendTitle: "",
      legend: true,
      legendFolds: false,
      legendOpen: false,
      lost: false,
      again: "no",
    };
  }
  private asked = 0;
  private answer = 0;

  lost(on: boolean): void {
    window.clearTimeout(this.answer);
    const { lost, again } = this.state;
    if (!on) {
      if (lost) this.setState({ lost: false, again: "no" });
    } else if (again !== "asking") {
      if (!lost) this.setState({ lost: true });
    } else {
      // Without a network the answer is there at once: long enough to be seen asking.
      const left = ASKING_MS - (performance.now() - this.asked);
      this.answer = window.setTimeout(
        () => this.setState({ lost: true, again: "still" }),
        Math.max(0, left),
      );
    }
  }

  private lostWords(elsewhere: string | null) {
    if (elsewhere)
      return {
        lost: t("go.shell.map_unkept"),
        lostWhy: "",
        reload: t("go.shell.map_kept", { name: elsewhere }),
      };
    return {
      lost: t(this.state.again === "still" ? "go.shell.map_lost_still" : "go.shell.map_lost"),
      lostWhy: t("go.shell.map_lost_why"),
      reload: this.state.again === "asking" ? "…" : t("go.shell.map_reload"),
    };
  }

  renderVals() {
    const a = this.props.actions;
    const d = this.props.data();
    const fromMenu =
      (f: () => void): Handler =>
      (e) => {
        e.preventDefault();
        this.setState({ menuOpen: false });
        f();
      };
    const dark = this.state.mode === "dark";
    return {
      t: {
        home: t("go.shell.home"),
        search: t("go.shell.search"),
        filters: d.filtersCount
          ? t("go.shell.filters_n", { n: d.filtersCount })
          : t("go.shell.filters"),
        filtersSaid: d.filtersCount
          ? t("go.shell.filters_said_n", { n: d.filtersCount })
          : t("go.shell.filters_said"),
        about: t("go.shell.about"),
        ...this.lostWords(d.offline?.elsewhere ?? null),
        account: t("go.shell.account"),
        menu: t("go.shell.menu_label"),
        menuLabel: t("go.shell.menu_label"),
        menuSearch: t("go.shell.menu.search"),
        menuAbout: t("go.shell.menu.about"),
        menuLegal: t("go.shell.menu.legal"),
        lite: t("go.horsligne.lite"),
        liteText: t("go.shell.menu.lite_text"),
        dark: t("go.shell.menu.dark"),
        register: SITE_INDEX ? t("go.shell.register") : "",
        controls: t("go.shell.controls"),
        zoomIn: t("go.shell.zoom_in"),
        zoomOut: t("go.shell.zoom_out"),
        north: t("go.shell.north"),
        legal: t("go.shell.legal"),
        offline: t("go.shell.menu.offline"),
        legend: t("go.shell.legend"),
        credit: t("go.shell.credit_label"),
        hypothesis: t("go.shell.hypothesis"),
      },
      name: nameParts(t("app.name")),
      logo: LOGO[this.state.mode],
      index: SITE_INDEX,
      mode: this.state.mode,
      modeLabel: t(dark ? "go.shell.to_light" : "go.shell.to_dark"),
      searchOff: !d.searchReady,
      filtersOpen: d.filtersOpen,
      menuOpen: this.state.menuOpen,
      menuClosed: !this.state.menuOpen,
      filtersOn: d.filtersCount || null,
      accountOpen: d.accountOpen ? "true" : null,
      dark: String(dark),
      lite: String(this.state.lite),
      toggleLite: () => {
        chooseLite(liteShown() ? "non" : "oui");
        this.setState({ lite: liteShown() });
      },
      hrefs: {
        search: a.href(LEADS["shell.menu.search"]),
        about: a.href(LEADS["shell.menu.about"]),
        offline: a.href(LEADS["shell.menu.offline"]),
        legal: a.href(LEADS["shell.menu.legal"]),
      },
      menuGo: {
        search: fromMenu(() => a.search()),
        about: fromMenu(() => a.about()),
        offline: fromMenu(() => a.go(LEADS["shell.menu.offline"])),
        legal: fromMenu(() => a.legal()),
      },
      home: (e: { preventDefault(): void }) => {
        e.preventDefault();
        a.home();
      },
      search: () => {
        if (d.searchReady) a.search();
      },
      filters: () => a.filters(),
      about: () => a.about(),
      account: () => a.account(),
      toggleMode: () => a.toggleMode(),
      menu: () => this.setState({ menuOpen: !this.state.menuOpen }),
      zoomIn: () => a.zoomIn(),
      zoomOut: () => a.zoomOut(),
      lost: this.state.lost,
      asking: String(this.state.again === "asking"),
      reload: () => {
        if (this.state.again === "asking") return;
        if (d.offline?.elsewhere) {
          a.reload();
          return;
        }
        this.asked = performance.now();
        this.setState({ again: "asking" });
        a.reload();
      },
      online: !d.offline,
      away: !!d.offline,
      waiting: d.offline?.waiting ? t("go.shell.waiting", { n: d.offline.waiting }) : null,
      credit: d.credit,
      homeHref: a.href(LEADS["shell.home"]),
      legalHref: a.href(LEADS["shell.legal"]),
      offlineHref: a.href(LEADS["shell.offline"]),
      offline: (e: { preventDefault(): void }) => {
        e.preventDefault();
        a.go(LEADS["shell.offline"]);
      },
      waits: (e: { preventDefault(): void }) => {
        e.preventDefault();
        a.waiting();
      },
      legal: (e: { preventDefault(): void }) => {
        e.preventDefault();
        a.legal();
      },
      legendHidden: !this.state.legend,
      legendTitle: this.state.legendTitle,
      fold: this.state.legendFolds ? (this.state.legendOpen ? "open" : "closed") : null,
      legendUnfolded: this.state.legendOpen,
      foldSign: this.state.legendOpen ? "[−]" : "[+]",
      foldLegend: () => this.setState({ legendOpen: !this.state.legendOpen }),
      estimates: d.estimates.map((x) => ({
        label: x.label,
        on: x.on,
        cls: x.on ? "on" : "",
        pick: () => a.estimate(x.i),
      })),
    };
  }
}

/** What the legend's box takes of the map's width: the box (470 px), « + ajouter » beside it and
 * the air around them. */
const LEGEND_ROOM = 720;

const PANEL_KINDS: HostKind[] = ["panel", "side", "window", "page", "modal"];

export class Shell {
  readonly root: HTMLElement;
  private view: ShellView;
  private refresh: () => void;
  private sheet: BottomSheet;
  private panel: HTMLElement;
  private panelBody: HTMLElement;
  private panelFoot: HTMLElement;
  private crumbsNav: HTMLElement;
  /** The breadcrumb's first name that may be cut: 1 after « carte » (crumbfit.ts). */
  private crumbsFrom = 1;
  private open = new Map<HostKind, { host: Host; opener: Element | null }>();
  /** The screen just gone held the keyboard: the next one takes it (main.ts clears it when none
   * follows). */
  carry = false;
  /** ✕, Escape and a click on a modal's backdrop: what the route open in that host does. */
  onDismiss: (kind: HostKind) => void = () => {};

  /** Where each link of the breadcrumb leads. */
  private leads = new WeakMap<Element, Lead>();
  private actions: ShellActions;

  constructor(actions: ShellActions, data: () => ShellData) {
    this.actions = actions;
    const root = document.createElement("div");
    root.id = "go";
    root.className = "go go-shell v3";
    root.dataset.go = "shell";
    document.body.prepend(root);
    this.root = root;
    const m = mount(root, ShellView, { actions, data }, template);
    this.view = m.view;
    this.refresh = m.update;
    // An address opened in another tab is the one a click follows: read again as the link is about
    // to be used, the map has moved since it was drawn.
    const aim = (e: Event) => {
      const a = (e.target as Element).closest?.("a");
      const to = a && (this.leads.get(a) ?? LEADS[a.dataset.go ?? ""]);
      if (to) a.setAttribute("href", actions.href(to));
    };
    for (const type of ["pointerover", "pointerdown", "focusin"])
      root.addEventListener(type, aim, true);
    onTheme(
      () => this.view.setState({ mode: mode() }),
      () => root.isConnected,
    );
    onLite(() => this.view.setState({ lite: liteShown() }));
    this.panel = this.part("shell.panel");
    this.panel.tabIndex = -1;
    this.crumbsNav = el("nav", "crumbs2", {
      "aria-label": t("go.shell.crumbs"),
      "data-go": "shell.crumbs",
    });
    const close = el(
      "button",
      "x close",
      { type: "button", "aria-label": t("go.shell.close_panel"), "data-go": "shell.close" },
      "✕",
    );
    const closeSheet = el(
      "button",
      "x close",
      { type: "button", "aria-label": t("go.shell.close"), "data-go": "shell.close-sheet" },
      "✕",
    );
    for (const b of [close, closeSheet]) b.addEventListener("click", () => this.onDismiss("panel"));
    const share = shareButton(() => this.actions.link());
    const grab = el("div", "grab", { "aria-hidden": "true" });
    // The whole handle zone steps the sheet (the bar is 4 px high: not a target for a finger),
    // the ✕ apart.
    const grabZone = el(
      "div",
      "go-grab sheet-top",
      { "data-go": "shell.grab" },
      grab,
      el("div", "shx", {}, closeSheet),
    );
    grabZone.addEventListener("click", (e) => {
      if (!(e.target as Element).closest(".shx")) this.sheet.step();
    });
    this.panelBody = el("div", "go-body sheet-body", { "data-go": "shell.panel-body" });
    this.panelFoot = el("div", "go-foot", { "data-go": "shell.panel-foot", hidden: "" });
    this.panel.append(
      el("div", "ph2 sheet-top", {}, this.crumbsNav, ...share, close),
      grabZone,
      this.panelBody,
      this.panelFoot,
    );
    // The names cut again when the panel's width changes, and once their font is there: at the next
    // frame and for a new width only, the cutting itself changes the line's height.
    let fitted = 0;
    new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === fitted) return;
      fitted = width;
      requestAnimationFrame(() => fitCrumbs(this.crumbsNav, this.crumbsFrom));
    }).observe(this.crumbsNav);
    void document.fonts?.ready.then(() => fitCrumbs(this.crumbsNav, this.crumbsFrom));
    this.sheet = new BottomSheet(
      this.panel,
      () => {},
      () => this.barBottom(),
    );
    // The kit's phone rules follow the query; the open panel's sheet is placed again with it.
    window.matchMedia(PHONE_QUERY).addEventListener("change", () => {
      if (this.open.has("panel")) this.sheet.place(this.sheet.state ?? "half");
    });
    // A line come or gone under the bar: an open sheet stops under it.
    let bar = 0;
    const lines = new ResizeObserver(() => {
      const now = this.barBottom();
      if (now === bar) return;
      bar = now;
      if (isPhone() && this.sheet.state) this.sheet.place(this.sheet.state);
    });
    for (const line of ["shell.offline-bar", "shell.madd"]) lines.observe(this.part(line));
    window.addEventListener("resize", () => this.legendRoom());
    this.legendRoom();
    // The attribution's height, for what stands above it on a phone (« me localiser »).
    const attr = this.part("shell.attribution");
    new ResizeObserver(() => {
      root.style.setProperty("--attr-h", `${attr.offsetHeight}px`);
    }).observe(attr);
    this.dim.addEventListener("click", () => this.onDismiss("modal"));
    document.addEventListener("keydown", (e) => this.key(e), true);
    document.addEventListener("click", (e) => {
      if (!this.view.state.menuOpen) return;
      const target = e.target as Element;
      if (!target.closest("[data-go='shell.menu-list'], [data-go='shell.menu']"))
        this.view.setState({ menuOpen: false });
    });
  }

  /** One of the shell's parts by its hook. */
  part(hook: string): HTMLElement {
    return this.root.querySelector(`[data-go='${hook}']`) as HTMLElement;
  }

  private get dim(): HTMLElement {
    return this.part("shell.dim");
  }

  /** The bar's bottom edge on the screen (what a panel or the map's framing stays under). */
  barBottom(): number {
    const bottom = (hook: string) => this.part(hook).getBoundingClientRect().bottom;
    return Math.max(bottom("shell.bar"), bottom("shell.offline-bar"), this.waitingLine());
  }

  /** The bottom of the line that says what waits to be sent, under the bar over a phone's sheet
   * (shell.css); 0 where it is a button of the map. */
  private waitingLine(): number {
    const r = this.part("shell.madd").getBoundingClientRect();
    return isPhone() && r.height && r.top < window.innerHeight / 4 && this.open.size ? r.bottom : 0;
  }

  /** Draw the bar and the frame again (main.ts: the estimate, the filters' state). */
  update(): void {
    this.refresh();
  }

  /** Some of the map does not come: said over it, with « réessayer ». */
  lost(on: boolean): void {
    this.view.lost(on);
  }

  /** The legend box: its title and body are the current screen's; null hides the box. */
  legend(title: string | null): HTMLElement {
    this.view.setState({ legendTitle: title ?? "", legend: title !== null });
    return this.part("shell.legend-body");
  }

  /** Is there room for the legend's box in what the panel leaves of the map? */
  private legendRoom(): void {
    const free = this.root.clientWidth - this.panelCovers().right;
    const folds = free < LEGEND_ROOM;
    if (folds !== this.view.state.legendFolds)
      this.view.setState({ legendFolds: folds, legendOpen: false });
  }

  /** The host of `kind`, opened for a screen (its previous content gone). */
  host(kind: HostKind): Host {
    const opener = document.activeElement;
    let target: HTMLElement;
    if (kind === "panel") {
      this.panelBody.replaceChildren();
      this.panelFoot.replaceChildren();
      this.panelFoot.hidden = true;
      this.crumbsNav.replaceChildren();
      delete this.root.dataset.crumbs;
      this.root.dataset.panel = "";
      this.sheet.open(isPhone() ? "half" : "full");
      target = this.panelBody;
      // A link followed inside a screen: its row is gone, the keyboard goes on in the panel it
      // opened, not at the top of the page (2026-12-22).
      if (this.carry) this.panel.focus({ preventScroll: true });
      this.carry = false;
    } else if (kind === "legacy") {
      target = document.createElement("div");
    } else {
      const hook = {
        side: "shell.side",
        window: "shell.window",
        page: "shell.page",
        modal: "shell.modal",
      }[kind];
      target = this.part(hook);
      target.replaceChildren();
      target.hidden = false;
      if (kind === "modal") this.dim.hidden = false;
      if (kind === "page" || kind === "modal") this.inertBehind(kind);
    }
    const frame = kind === "panel" ? this.panel : target;
    const host: Host = {
      kind,
      el: target,
      foot: this.panelFoot,
      crumbs: (list, onPhone) => this.crumbs(list, onPhone),
      label: (text) => frame.setAttribute("aria-label", text),
      sheet: (state, least = 0) => {
        if (kind === "panel" && isPhone()) this.sheet.place(state, least);
      },
    };
    if (kind !== "legacy") {
      this.open.set(kind, { host, opener });
      this.root.dataset.host = [...this.open.keys()].join(" ");
      // An unfolded legend would cover what the screen's panel leaves of the map.
      if (this.view.state.legendOpen) this.view.setState({ legendOpen: false });
      if (kind === "panel") this.legendRoom();
    }
    return host;
  }

  /** Is the keyboard in this host (its frame, for a panel)? */
  holdsFocus({ kind, el }: Host): boolean {
    return (kind === "panel" ? this.panel : el).contains(document.activeElement);
  }

  /** The screen in `kind` is gone: the host closed, the focus back where it was — true when a
   * control had opened it and has the focus again. */
  release(host: Host): boolean {
    const { kind, el } = host;
    const was = this.open.get(kind);
    // The place taken over since by another screen (two opened in a row) stays open.
    if (was?.host !== host) return false;
    this.open.delete(kind);
    this.root.dataset.host = [...this.open.keys()].join(" ");
    if (kind === "panel") {
      this.sheet.close();
      this.panelBody.replaceChildren();
      delete this.root.dataset.panel;
      delete this.root.dataset.crumbs;
      this.legendRoom();
    } else {
      el.replaceChildren();
      el.hidden = true;
      if (kind === "modal") this.dim.hidden = true;
      if (kind === "page" || kind === "modal") this.inertBehind(null);
    }
    const back =
      was.opener instanceof HTMLElement && was.opener.isConnected && was.opener !== document.body
        ? was.opener
        : null;
    // Opened by no control (a first visit's welcome, a link): the keyboard lands on the bar
    // itself, before its first link, not on the page's body.
    const bar = kind === "modal" || kind === "page" ? this.part("shell.bar") : null;
    (back ?? bar)?.focus({ preventScroll: true });
    // A line of « ⋯ », its menu folded since, cannot take it.
    return back !== null && document.activeElement === back;
  }

  /** What the open panel hides of the map (main.ts freePadding): its width at the right on a
   * wide screen, its sheet's height at the bottom on a phone; zero when closed. */
  panelCovers(): { right: number; bottom: number } {
    if (!this.open.has("panel")) return { right: 0, bottom: 0 };
    if (isPhone()) return { right: 0, bottom: this.sheet.covered };
    return { right: this.panel.getBoundingClientRect().width, bottom: 0 };
  }

  /** Is a host of the shell open? (main.ts: Escape and a tap on the map act on it first). */
  isOpen(kind?: HostKind): boolean {
    return kind ? this.open.has(kind) : PANEL_KINDS.some((k) => this.open.has(k));
  }

  private crumbs(list: Crumb[], onPhone = true): void {
    if (onPhone && list.length) this.root.dataset.crumbs = "";
    else delete this.root.dataset.crumbs;
    // « carte » is the way to the map alone.
    this.crumbsFrom = list[0]?.to && !Object.keys(list[0].to).length ? 1 : 0;
    const nodes: Node[] = [];
    list.forEach((c, i) => {
      if (i) nodes.push(el("span", "", { "aria-hidden": "true" }, "›"));
      const { to } = c;
      if (to) {
        // The name in a box of its own: cut there, the link's touch area goes past it (shell.css).
        const a = el("a", "", { href: this.actions.href(to) }, el("span", "", {}, c.label));
        this.leads.set(a, to);
        a.addEventListener("click", (e) => {
          if (elsewhere(e, a)) return;
          e.preventDefault();
          this.actions.go(to);
        });
        nodes.push(a);
      } else nodes.push(el("b", "", { "aria-current": "page" }, el("span", "", {}, c.label)));
    });
    this.crumbsNav.replaceChildren(...nodes);
    fitCrumbs(this.crumbsNav, this.crumbsFrom);
  }

  /** A page or a dialog over everything: what is behind it is inert (the map, the old
   * screens, the shell's other parts; for a page the bar stays usable). */
  private inertBehind(kind: "page" | "modal" | null): void {
    const keep = new Set<Element>();
    if (kind === "modal") keep.add(this.part("shell.modal")).add(this.dim);
    if (kind === "page") {
      keep
        .add(this.part("shell.page"))
        .add(this.part("shell.bar"))
        .add(this.part("shell.menu-list"));
      if (this.open.has("modal")) keep.add(this.part("shell.modal")).add(this.dim);
    }
    if (kind === null && this.open.has("page")) {
      this.inertBehind("page");
      return;
    }
    for (const c of [...document.body.children, ...this.root.children]) {
      if (c === this.root || c.tagName === "SCRIPT" || c.tagName === "TEMPLATE") continue;
      const off = kind !== null && !keep.has(c);
      (c as HTMLElement).inert = off;
    }
  }

  private key(e: KeyboardEvent): void {
    if (e.key === "Escape" && this.view.state.menuOpen) {
      this.view.setState({ menuOpen: false });
      this.part("shell.menu").focus();
      e.stopPropagation();
      return;
    }
    if (e.key === "Escape") {
      const kind = (["modal", "page", "window", "side", "panel"] as HostKind[]).find((k) =>
        this.open.has(k),
      );
      if (kind) {
        e.stopPropagation();
        this.onDismiss(kind);
      }
      return;
    }
    // A dialog keeps the keyboard: Tab goes round inside it.
    if (e.key === "Tab" && this.open.has("modal")) {
      const box = this.part("shell.modal");
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (x) => x.offsetParent !== null || x === document.activeElement,
      );
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (!box.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
}

const FOCUSABLE =
  "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1']), summary";

function el(
  tag: string,
  cls: string,
  attrs: Record<string, string> = {},
  ...kids: (Node | string)[]
): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
