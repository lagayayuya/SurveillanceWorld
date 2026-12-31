// The bare map's legend (the shell's legend box, while no screen draws its own): « rues
// filmées », the six fixed classes of the communes' colours (G-Commune's box without a chosen
// commune; « couleur d'une commune » over the whole country, G-France-A), and that what is beyond
// the country is not there yet (go/france.ts); from the streets' zoom, what is filmed and the commune aimed at
// (G-Loin); from the cameras' level, the streets' colours by what a camera can do there
// (« identifie », « reconnaît », « détecte », the map's own colours). Under a
// filter those colours are gone: what is drawn instead (a dot per camera kept, the streets they
// film in one colour, or « zoomez » when none can be said), over an open commune too. A skin of
// the filters (filters.ts): drawn again at each render, the zoom deciding. A screen that takes
// the box (a commune, a département) empties it; this one draws only in an empty box or its
// own, and again once that screen is gone (main.ts, at each change of route). A phone's map has no
// box: a second one heads its filters (filtres.ts).
import type { Map as MlMap } from "maplibre-gl";
import { type FilterView, filtersOf, type Skin } from "../../filters.ts";
import { communesDrawn } from "../../handover.ts";
import { t } from "../../i18n.ts";
import { AREA_FADE, DETAIL_MIN } from "../../layers.ts";
import { isTouch } from "../../layout.ts";
import { palette } from "../../theme.ts";
import { hovered, onHover } from "../commune/hover.ts";
import { betweenTwo, communesOnly, onOpen } from "../commune/mapside.ts";
import { type AreaTile, areaNote, classLabels, isDep } from "../commune/model.ts";
import { mount as mountDc, View } from "../dc.ts";
import { coloursOf, isBeyond, onBeyond, onFrance } from "../france.ts";
import "./legende.css";
import template from "./legende.html?raw";

type Props = { map: MlMap; breaks: readonly number[] };

/** The streets' colours by what a camera can do there, the strongest first, then those none films (an
 * open area's legend too, go/commune/). */
export function streetLevels(): { colour: string; label: string }[] {
  const { level, streetNone } = palette();
  return [
    { colour: level[2], label: t("go.filtres.legend.identify") },
    { colour: level[1], label: t("go.filtres.legend.recognise") },
    { colour: level[0], label: t("go.filtres.legend.detect") },
    { colour: streetNone, label: t("go.filtres.legend.unfilmed") },
  ];
}

/** The area the mouse is on, which its click opens, named by `note`. */
export function overSaid(note: (a: AreaTile | null) => { name: string; range: string } | null): {
  name: string;
  after: string;
} | null {
  const said = note(hovered());
  return said && { name: said.name, after: ` · ${said.range}` };
}

/** The area whose panel is open under a filter: a commune's own class stays said (its tile), a
 * département's or a city's says what there is to open. `countOf`: the cameras (or the public
 * ones) its panel counts now in an area, null when it does not know. */
type Opened = {
  tile: AreaTile | null;
  arrondissements: boolean;
  countOf: (area: string, publicOnly: boolean) => number | null;
};
let opened: Opened | null = null;
export function forgetOpened(): void {
  opened = null;
}

/** Under a filter: the dots of the cameras kept, their streets; `closer`: said from further in. */
type Kept = { dots: boolean; streets: boolean; closer: boolean };
type State = {
  streets: boolean;
  /** From the cameras' level: the streets by what a camera can do there. */
  detail: boolean;
  /** Below the communes' zoom: the whole country, its départements to be opened. */
  france: boolean;
  mode: string;
  kept: Kept | null;
  /** The colours count the public cameras alone. */
  publicOnly: boolean;
};

/** What the map draws of the filters, null when it is its own colours (no filter, or
 * « publiques » alone over the areas, whose classes stay). */
export function keptLegend(v: FilterView | null, areasDrawn: boolean): Kept | null {
  if (!v?.active || (v.areas && areasDrawn)) return null;
  const streets = v.streets === "kept" && !areasDrawn;
  return { dots: !v.street, streets, closer: !streets };
}

class LegendView extends View<Props, State> {
  renderVals() {
    const { streets, detail, kept } = this.state;
    const { publicOnly } = this.state;
    const note = (tile: AreaTile | null) => {
      const now = tile && opened ? opened.countOf(String(tile.c), publicOnly) : null;
      const say = isDep(tile) ? "both" : streets ? "cameras" : "share";
      return areaNote(tile, t, say, publicOnly, now);
    };
    const over = overSaid(note);
    const { far, colours } = coloursOf(this.props.map);
    const open = note(opened?.tile ?? null);
    return {
      areas: !streets && !kept,
      // Without its colours the map says nothing of a commune, « 0 » least of all.
      coloured: colours === "there",
      coming: colours === "coming",
      streets: streets && !detail && !kept,
      detail: detail && !kept,
      beyond: isBeyond(),
      kept,
      keptNote: !!kept && (kept.closer || !!over),
      keptCls: over || !kept?.closer ? "off" : "",
      dot: `background: ${palette().kept}`,
      hint: t(
        `${this.state.france ? "go.legende.hint_france" : `go.departement.legend_hint_${opened?.arrondissements ? "arrondissements" : "communes"}`}${isTouch() ? "_touch" : ""}`,
      ),
      hintCls: over || open || betweenTwo() ? "off" : "",
      open,
      openCls: over ? "off" : "",
      over,
      classes: classLabels(this.props.breaks, t, far),
      levels: streetLevels(),
      t: {
        camera: t("go.filtres.legend.camera"),
        street: t("go.filtres.legend.street"),
        closer: t("go.filtres.legend.closer"),
        beyond: t("go.legende.beyond"),
        coming: t("loading.said.map"),
        inside: t("go.commune.legend.street"),
        unfilmed: t("go.filtres.legend.unfilmed"),
        infoLabel: t("go.commune.legend.info_label"),
        info: t("go.commune.legend.info"),
      },
    };
  }
}

export class MapLegend implements Skin {
  private drawn: { root: Element | null; m: ReturnType<typeof mountDc<Props, LegendView>> } | null =
    null;
  /** Below the communes' zoom. */
  private below = false;
  private view: FilterView | null = null;

  /** `body`: the box's body (the shell's); `show`: its title, the box shown. */
  constructor(
    private map: MlMap,
    private body: () => HTMLElement,
    private show: (title: string) => void,
    private breaks: readonly number[],
    /** The box over the map; false: the same said again at the head of a phone's filters. */
    over = true,
  ) {
    const again = () => this.update();
    this.offs = [onHover(again), onOpen(again), onBeyond(again), onFrance(again)];
    if (over) bare = this;
  }

  private offs: (() => void)[];
  /** The screen it was drawn in is gone. */
  gone(): void {
    for (const off of this.offs) off();
    this.drawn?.m.unmount();
    this.drawn = null;
  }

  get root(): Element | null {
    return this.drawn?.root ?? null;
  }

  /** Said again: the open area's tile came, another area opened or is aimed at. Not once a screen has
   * taken the box: this one's words would be written over that one's. */
  update(): void {
    if (this.drawn?.root?.isConnected) this.drawn.m.update();
  }

  render(v: FilterView): void {
    this.view = v;
    this.below = v.zoom < AREA_FADE[0];
    this.draw();
  }

  /** Drawn again where the box is free: empty, or holding this legend (a screen gone, the
   * zoom or the mode changed). */
  draw(): void {
    const body = this.body();
    const own = this.drawn?.root ?? null;
    if (body.childElementCount && (!own || body.firstElementChild !== own)) return;
    const streets = !communesDrawn();
    const detail = streets && (this.view?.zoom ?? 0) >= DETAIL_MIN;
    const kept = keptLegend(this.view, !streets);
    // An open département has its own communes to be opened, at any zoom.
    const france = this.below && !communesOnly();
    const title = france && !streets ? "go.legende.title_france" : "go.commune.legend.title";
    const filtered = kept ? "go.filtres.legend.title" : "go.filtres.legend.title_public";
    this.show(t(this.view?.active ? filtered : title));
    if (!own?.isConnected) {
      this.drawn?.m.unmount();
      body.replaceChildren();
      const m = mountDc(body, LegendView, { map: this.map, breaks: this.breaks }, template);
      this.drawn = { m, root: body.firstElementChild };
    }
    const mode = document.documentElement.dataset.mode ?? "";
    const publicOnly = this.view?.publicOnly ?? false;
    this.drawn?.m.view.setState({ streets, detail, france, mode, kept, publicOnly });
  }
}

let bare: MapLegend | null = null;
/** Under a filter an open commune or département leaves the box, emptied, to the filter's legend
 * (the map no longer has the colours it explains); true: taken. */
export function legendUnderFilters(map: MlMap, box: () => HTMLElement, area: Opened): boolean {
  if (!bare || !filtersOf(map)?.activeCount) return false;
  opened = area;
  const body = box();
  if (body.firstElementChild !== bare.root) body.replaceChildren();
  bare.draw();
  bare.update();
  return true;
}
