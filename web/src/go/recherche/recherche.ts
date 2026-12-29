// The search (C-Recherche): a dialog over the map (route recherche, `?q=`), the results grouped
// (départements, by number too; communes, by postal code too; caméras; lieux: the build's
// streets), the keyboard's ↑ ↓ to choose, entrée to open, échap to close, « les n résultats → »
// for the longer lists. GET /api/search (pipeline/lacarte/api/areas.py); a département and a
// commune open their panel, a camera its sheet, a place frames the map on its cameras.
//
// What is shown answers what is typed: once the text has changed the rows before are dimmed and
// open nothing, gone after LATE_MS (« recherche… »); entrée pressed meanwhile opens the first row
// of the answer to come. A failure says so, with « réessayer », and asks again by itself once the
// connection is back.
import { t } from "../../i18n.ts";
import { place } from "../data.ts";
import { mount as mountDc, View } from "../dc.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import "./recherche.css";
import { cut, type Match, step } from "./model.ts";
import template from "./recherche.html?raw";

type Position = [number, number];
type DepRow = { dep: string; name: string; cameras: number; match?: Match };
type CommuneRow = {
  insee: string;
  name: string;
  dep: string;
  dep_name: string | null;
  population: number | null;
  /** The postal code typed, when it is what found it. */
  postcode?: string | null;
  cameras: number | null;
  match?: Match;
};
type CameraRow = {
  camera: string;
  name: string;
  kind: string;
  street: string | null;
  commune: string | null;
  position: Position | null;
  match?: Match;
};
type PlaceRow = {
  name: string;
  insee: string;
  commune: string | null;
  position: Position | null;
  cameras: number;
  match?: Match;
};
type Group<R> = { total: number; rows: R[] };
export type SearchResult = {
  departements: Group<DepRow>;
  communes: Group<CommuneRow>;
  cameras: Group<CameraRow>;
  places: Group<PlaceRow>;
};

/** The communes' département name, population and cameras: the API leaves them null (its
 * release has no places files), the site's places files say them (one per département). */
async function withPlaces(r: SearchResult): Promise<SearchResult> {
  const deps = [...new Set(r.communes.rows.map((c) => c.dep).filter(Boolean))];
  const files = new Map(
    await Promise.all(deps.map(async (d) => [d, await place(d).catch(() => null)] as const)),
  );
  const rows = r.communes.rows.map((c) => {
    const f = files.get(c.dep);
    const own = f?.communes[c.insee];
    return {
      ...c,
      dep_name: c.dep_name ?? f?.departement?.name ?? null,
      population: c.population ?? own?.population ?? null,
      cameras: c.cameras ?? own?.cameras ?? null,
    };
  });
  return { ...r, communes: { ...r.communes, rows } };
}

/** Rows per group at first; « les n résultats → » asks this many. */
const FEW = 4;
const MANY = 20;
/** Under two characters the API finds nothing: nothing asked. */
const MIN = 2;
const WAIT_MS = 150;
/** The rows of the text before, dimmed, leave after this long. */
const LATE_MS = 500;

/** Each row as the board says it: what it is, then where. */
type Row = {
  key: string;
  name: string;
  match: Match | undefined;
  sub: string;
  sticker: string;
  icon: string;
  href: string;
  open: () => void;
};

/** A place's own address, for another tab: the map at its street. */
const PLACE_ZOOM = 17;
const placeHref = (href: string, at: Position | null): string =>
  at ? `${href.replace(/#.*$/, "")}#${PLACE_ZOOM}/${at[1].toFixed(5)}/${at[0].toFixed(5)}` : href;

export function rowsOf(
  r: SearchResult,
  ctx: Pick<Ctx, "href" | "go" | "map" | "close">,
): { title: string; rows: Row[] }[] {
  const deps: Row[] = r.departements.rows.map((d) => ({
    key: `d:${d.dep}`,
    name: d.name,
    match: d.match,
    sub: [d.dep, t("go.search.cameras", { n: d.cameras })].join(" · "),
    sticker: "",
    icon: "commune",
    href: ctx.href({ dep: d.dep }),
    open: () => void ctx.go({ dep: d.dep }),
  }));
  const communes: Row[] = r.communes.rows.map((c) => ({
    key: `c:${c.insee}`,
    name: c.name,
    match: c.match,
    sub: [
      c.postcode ?? null,
      c.dep_name ?? c.dep,
      c.population === null ? null : t("go.search.population", { n: c.population }),
      c.cameras === null ? null : t("go.search.cameras", { n: c.cameras }),
    ]
      .filter(Boolean)
      .join(" · "),
    sticker: "",
    icon: "commune",
    href: ctx.href({ insee: c.insee }),
    open: () => void ctx.go({ insee: c.insee }),
  }));
  const cameras: Row[] = r.cameras.rows.map((c) => ({
    key: `k:${c.camera}`,
    name: c.name,
    match: c.match,
    sub: [t(`go.commune.kind.${c.kind}`), [c.street, c.commune].filter(Boolean).join(", ") || null]
      .filter(Boolean)
      .join(" · "),
    sticker: c.kind,
    icon: "",
    href: ctx.href({ cam: c.camera }),
    open: () => {
      // The step left first: it keeps the place the search was asked from.
      void ctx.go({ cam: c.camera });
      if (c.position)
        ctx.map.jumpTo({
          center: c.position,
          zoom: Math.max(ctx.map.getZoom(), 18),
          bearing: 0,
        });
    },
  }));
  const places: Row[] = r.places.rows.map((p) => ({
    key: `p:${p.insee}:${p.name}`,
    name: p.name,
    match: p.match,
    sub: [p.commune, t("go.search.cameras", { n: p.cameras })].filter(Boolean).join(" · "),
    sticker: "",
    icon: "place",
    href: placeHref(ctx.href({}), p.position),
    // The bare map, as another result opens its own screen: back to the panel the search was asked
    // from, its framing took the map from the street (2026-12-23).
    open: () => {
      void ctx.go({});
      if (p.position)
        ctx.map.easeTo({ center: p.position, zoom: PLACE_ZOOM, bearing: 0, duration: 600 });
    },
  }));
  return [
    { title: t("go.search.departements"), rows: deps },
    { title: t("go.search.communes"), rows: communes },
    { title: t("go.search.cameras_group"), rows: cameras },
    { title: t("go.search.places"), rows: places },
  ].filter((g) => g.rows.length > 0);
}

type Props = { ctx: Ctx; q: string };
type State = {
  q: string;
  result: SearchResult | null;
  /** The answer asked for has not come: `result` is the one before, `late` for too long. */
  waiting: boolean;
  late: boolean;
  failed: boolean;
  active: number;
  many: boolean;
};

class SearchView extends View<Props, State> {
  state: State = {
    q: this.props.q,
    result: null,
    waiting: false,
    late: false,
    failed: false,
    active: 0,
    many: false,
  };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lateTimer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;
  /** Entrée pressed before the answer: its first row is opened when it comes. */
  private enter = false;

  /** The rows that answer the text typed. */
  rows(): Row[] {
    return this.state.result && !this.state.waiting
      ? rowsOf(this.state.result, this.props.ctx).flatMap((g) => g.rows)
      : [];
  }

  ask(q: string, many = this.state.many): void {
    this.stop();
    const seq = ++this.seq;
    this.enter = false;
    if (q.trim().length < MIN) {
      const none = { result: null, waiting: false, late: false, failed: false };
      this.setState({ q, ...none, active: 0, many: false });
      return;
    }
    this.setState({ q, many, waiting: true, late: false, failed: false });
    this.lateTimer = setTimeout(() => this.setState({ late: true }), LATE_MS);
    const done = (s: Partial<State>) => {
      if (seq !== this.seq) return;
      this.stop();
      this.setState({ waiting: false, late: false, active: 0, ...s });
      if (this.enter) this.rows()[0]?.open();
      this.enter = false;
    };
    this.timer = setTimeout(() => {
      const limit = many ? MANY : FEW;
      this.props.ctx
        .call<SearchResult>("GET", `/api/search?q=${encodeURIComponent(q.trim())}&limit=${limit}`)
        .then(withPlaces)
        .then(
          (result) => done({ result }),
          () => done({ result: null, failed: true }),
        );
    }, WAIT_MS);
  }

  /** The timers stopped (an answer, another text, the dialog closed). */
  stop(): void {
    for (const x of [this.timer, this.lateTimer]) if (x) clearTimeout(x);
  }

  /** ↑ ↓: the row chosen comes into the list's view, entrée opens what is read. */
  move(by: number, field: Element): void {
    const n = this.rows().length;
    if (!n) return;
    this.keyed = true;
    this.setState({ active: step(this.state.active, by, n) });
    const row = field.ownerDocument.getElementById(`go-search-${this.state.active}`);
    row?.scrollIntoView({ block: "nearest" });
    // The first one: its group's title with it.
    if (this.state.active === 0) row?.closest("#go-search-list")?.scrollTo({ top: 0 });
  }

  /** The keyboard chose last, the pointer where it was: a list that scrolls under a mouse at rest
   * says « pointermove » too, and took the choice back. */
  private keyed = false;
  private pointer = "";
  /** The wheel turned: the list goes under the mouse by her hand, and the row that comes there is
   * the one she points at (entrée opened a row gone out of view). */
  private wheeled(list: Element, at: { x: number; y: number }): void {
    const box = list.getBoundingClientRect();
    if (at.x < box.left || at.x > box.right || at.y < box.top || at.y > box.bottom) return;
    // On a group's title: the row after it (the last one, past the list's end).
    const rows = [...list.querySelectorAll("[data-go='search.row']")];
    const on = rows.find((r) => r.getBoundingClientRect().bottom > at.y) ?? rows.at(-1);
    const index = on ? Number(on.id.replace("go-search-", "")) : -1;
    if (index < 0 || this.state.active === index) return;
    this.keyed = false;
    this.setState({ active: index });
  }
  /** Listens to the list's own scrolling, after a wheel only (the keys scroll it too). */
  watch(host: Element): () => void {
    let at: { x: number; y: number } | null = null;
    const wheel = (e: Event) => {
      const { clientX: x, clientY: y } = e as WheelEvent;
      at = { x, y };
    };
    const key = () => {
      at = null;
    };
    const scrolled = (e: Event) => {
      if (at) this.wheeled(e.target as Element, at);
    };
    host.addEventListener("wheel", wheel, { passive: true });
    host.addEventListener("keydown", key);
    host.addEventListener("scroll", scrolled, true);
    return () => {
      host.removeEventListener("wheel", wheel);
      host.removeEventListener("keydown", key);
      host.removeEventListener("scroll", scrolled, true);
    };
  }
  private point(e: MouseEvent, index: number): void {
    const at = `${e.clientX},${e.clientY}`;
    const rested = at === this.pointer || (this.keyed && !this.pointer);
    this.pointer = at;
    if (rested) return;
    this.keyed = false;
    if (this.state.active !== index) this.setState({ active: index });
  }

  renderVals() {
    const { ctx } = this.props;
    const s = this.state;
    const groups = s.result && !s.late ? rowsOf(s.result, ctx) : [];
    let i = 0;
    const totals = s.result
      ? [s.result.departements, s.result.communes, s.result.cameras, s.result.places].map(
          (g) => g.total,
        )
      : [];
    const total = totals.reduce((a, n) => a + n, 0);
    // What « les n résultats → » will open: MANY of a group at most.
    const within = totals.reduce((a, n) => a + Math.min(n, MANY), 0);
    const shown = groups.reduce((a, g) => a + g.rows.length, 0);
    const searched = s.q.trim().length >= MIN;
    return {
      t: {
        label: t("go.search.label"),
        placeholder: t("go.search.placeholder"),
        escape: t("go.search.escape"),
        close: t("go.search.close"),
        results: t("go.search.results"),
        choose: t("go.search.choose"),
        enter: t("go.search.enter"),
        open: t("go.search.open"),
        to: t("go.search.to"),
        retry: t("go.search.retry"),
        noneHint: t("go.search.none_hint"),
      },
      busy: s.waiting,
      listCls: s.waiting ? "stale" : "",
      q: s.q,
      expanded: shown > 0,
      active: shown > 0 && !s.waiting ? `go-search-${s.active}` : null,
      groups: groups.map((g) => ({
        title: g.title,
        rows: g.rows.map((r) => {
          const index = i++;
          const [before, match, after] = cut(r.name, r.match);
          return {
            id: `go-search-${index}`,
            cls: index === s.active && !s.waiting ? "row on" : "row",
            on: index === s.active && !s.waiting,
            href: r.href,
            before,
            match,
            after,
            sub: r.sub,
            sticker: r.sticker,
            icon: r.icon,
            pick: (e: MouseEvent) => {
              e.preventDefault();
              if (!s.waiting) r.open();
            },
            hover: (e: MouseEvent) => this.point(e, index),
          };
        }),
      })),
      empty: s.failed
        ? t("go.search.failed")
        : s.late
          ? t("go.search.waiting")
          : searched && s.result && !s.waiting && shown === 0
            ? t("go.search.none")
            : false,
      failed: s.failed,
      retry: (e: Event) => {
        e.preventDefault();
        backToField(e);
        this.ask(s.q);
      },
      none: searched && s.result !== null && !s.waiting && shown === 0,
      all:
        s.many || s.waiting || total <= shown
          ? false
          : t(within < total ? "go.search.all_part" : "go.search.all", { n: within, total }),
      more: (e: Event) => {
        e.preventDefault();
        backToField(e);
        this.ask(s.q, true);
      },
      type: (e: Event) => {
        const q = (e.target as HTMLInputElement).value;
        this.ask(q, false);
        void ctx.go({ q }, { replace: true });
      },
      key: (e: KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          this.move(e.key === "ArrowDown" ? 1 : -1, e.target as Element);
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (this.state.waiting) this.enter = true;
          else this.rows()[this.state.active]?.open();
        }
      },
      close: () => void ctx.close(),
    };
  }
}

const SVG = "http://www.w3.org/2000/svg";
/** The board's line icons (C-Recherche's own paths): a commune's town hall, a place's pin. */
function lineIcon(kind: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute(
    "d",
    kind === "place"
      ? "M12 21s-6-6.2-6-11a6 6 0 1 1 12 0c0 4.8-6 11-6 11z"
      : "M3 9.5L12 4l9 5.5z M5 11v7 M9.5 11v7 M14.5 11v7 M19 11v7 M3 20h18",
  );
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2");
  svg.append(path);
  if (kind === "place") {
    const dot = document.createElementNS(SVG, "circle");
    dot.setAttribute("cx", "12");
    dot.setAttribute("cy", "10");
    dot.setAttribute("r", "2.2");
    dot.setAttribute("fill", "currentColor");
    svg.append(dot);
  }
  return svg;
}

/** The link goes as it is pressed: the field takes the focus back. */
const backToField = (e: Event): void =>
  (e.target as Element)
    .closest("[data-go='search']")
    ?.querySelector<HTMLElement>("[data-go='search.input']")
    ?.focus();

function drawIcons(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>(".ic")) {
    const what = slot.dataset.sticker || slot.dataset.icon || "";
    if (!what || slot.dataset.drawn === what) continue;
    slot.replaceChildren(
      slot.dataset.sticker
        ? stickerSvg(slot.dataset.sticker as Parameters<typeof stickerSvg>[0], { size: 28 })
        : lineIcon(what),
    );
    slot.dataset.drawn = what;
  }
}

export function mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const q = params.q ?? "";
  const m = mountDc(host, SearchView, { ctx, q }, template, { afterRender: drawIcons });
  ctx.host.label(t("go.search.label"));
  const input = host.querySelector<HTMLInputElement>("[data-go='search.input']");
  input?.focus();
  input?.setSelectionRange(q.length, q.length);
  if (q) m.view.ask(q);
  const back = () => {
    if (m.view.state.failed) m.view.ask(m.view.state.q);
  };
  window.addEventListener("online", back);
  const unwatch = m.view.watch(host);
  return {
    update(p: Params) {
      // The address follows the field (replace): only a change from elsewhere (Back) asks again.
      const next = p.q ?? "";
      if (next !== m.view.state.q) {
        if (input) input.value = next;
        m.view.ask(next);
      }
    },
    unmount() {
      window.removeEventListener("online", back);
      unwatch();
      m.view.stop();
      m.unmount();
    },
  };
}
