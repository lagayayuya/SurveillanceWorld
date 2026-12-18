// The search (C-Recherche): a dialog over the map (route recherche, `?q=`), « une commune, une
// adresse, une caméra », the results grouped (communes, caméras, lieux: the build's streets),
// the keyboard's ↑ ↓ to choose, entrée to open, échap to close, « les n résultats → » for the
// longer lists. GET /api/search (pipeline/lacarte/api/areas.py); a commune opens its panel, a
// camera its sheet, a place frames the map on its cameras.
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
type CommuneRow = {
  insee: string;
  name: string;
  dep: string;
  dep_name: string | null;
  population: number | null;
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

export function rowsOf(
  r: SearchResult,
  ctx: Pick<Ctx, "href" | "go" | "map" | "close">,
): { title: string; rows: Row[] }[] {
  const communes: Row[] = r.communes.rows.map((c) => ({
    key: `c:${c.insee}`,
    name: c.name,
    match: c.match,
    sub: [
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
      if (c.position) ctx.map.jumpTo({ center: c.position, zoom: Math.max(ctx.map.getZoom(), 18) });
      void ctx.go({ cam: c.camera });
    },
  }));
  const places: Row[] = r.places.rows.map((p) => ({
    key: `p:${p.insee}:${p.name}`,
    name: p.name,
    match: p.match,
    sub: [p.commune, t("go.search.cameras", { n: p.cameras })].filter(Boolean).join(" · "),
    sticker: "",
    icon: "place",
    href: ctx.href({ q: null }),
    open: () => {
      void ctx.close();
      if (p.position) ctx.map.easeTo({ center: p.position, zoom: 17, duration: 600 });
    },
  }));
  return [
    { title: t("go.search.communes"), rows: communes },
    { title: t("go.search.cameras_group"), rows: cameras },
    { title: t("go.search.places"), rows: places },
  ].filter((g) => g.rows.length > 0);
}

type Props = { ctx: Ctx; q: string };
type State = {
  q: string;
  result: SearchResult | null;
  failed: boolean;
  active: number;
  many: boolean;
};

class SearchView extends View<Props, State> {
  state: State = { q: this.props.q, result: null, failed: false, active: 0, many: false };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;

  rows(): Row[] {
    return this.state.result
      ? rowsOf(this.state.result, this.props.ctx).flatMap((g) => g.rows)
      : [];
  }

  ask(q: string, many = this.state.many): void {
    if (this.timer) clearTimeout(this.timer);
    const seq = ++this.seq;
    if (q.trim().length < MIN) {
      this.setState({ q, result: null, failed: false, active: 0, many: false });
      return;
    }
    this.setState({ q, many });
    this.timer = setTimeout(() => {
      const limit = many ? MANY : FEW;
      this.props.ctx
        .call<SearchResult>("GET", `/api/search?q=${encodeURIComponent(q.trim())}&limit=${limit}`)
        .then(withPlaces)
        .then((result) => {
          if (seq === this.seq) this.setState({ result, failed: false, active: 0 });
        })

        .catch(() => {
          if (seq === this.seq) this.setState({ result: null, failed: true });
        });
    }, WAIT_MS);
  }

  move(by: number): void {
    const n = this.rows().length;
    if (!n) return;
    this.setState({ active: step(this.state.active, by, n) });
  }

  renderVals() {
    const { ctx } = this.props;
    const s = this.state;
    const groups = s.result ? rowsOf(s.result, ctx) : [];
    let i = 0;
    const total = s.result
      ? s.result.communes.total + s.result.cameras.total + s.result.places.total
      : 0;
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
      },
      q: s.q,
      expanded: shown > 0,
      active: shown > 0 ? `go-search-${s.active}` : null,
      groups: groups.map((g) => ({
        title: g.title,
        rows: g.rows.map((r) => {
          const index = i++;
          const [before, match, after] = cut(r.name, r.match);
          return {
            id: `go-search-${index}`,
            cls: index === s.active ? "row on" : "row",
            on: index === s.active,
            href: r.href,
            before,
            match,
            after,
            sub: r.sub,
            sticker: r.sticker,
            icon: r.icon,
            pick: (e: MouseEvent) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
              e.preventDefault();
              r.open();
            },
            hover: () => {
              if (s.active !== index) this.setState({ active: index });
            },
          };
        }),
      })),
      empty: s.failed
        ? t("go.search.failed")
        : searched && s.result && shown === 0
          ? t("go.search.none")
          : false,
      all: !s.many && total > shown ? t("go.search.all", { n: total }) : false,
      more: (e: Event) => {
        e.preventDefault();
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
          this.move(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "Enter") {
          const row = this.rows()[s.active];
          if (row) {
            e.preventDefault();
            row.open();
          }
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
      m.unmount();
    },
  };
}
