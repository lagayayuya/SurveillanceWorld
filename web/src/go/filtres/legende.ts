// The bare map's legend (the shell's legend box, while no screen draws its own): « rues
// filmées », the six fixed classes of the communes' and départements' colours (G-Commune's
// box without a chosen commune); from the streets' zoom, the streets' colours by what a camera
// can do there (« identifie », « reconnaît », « détecte », the map's own colours). A skin of
// the filters (filters.ts): drawn again at each render, the zoom deciding. A screen that takes
// the box (a commune, a département) empties it; this one draws only in an empty box or its
// own, and again once that screen is gone (main.ts, at each change of route).
import type { FilterView, Skin } from "../../filters.ts";
import { t } from "../../i18n.ts";
import { AREA_FADE, CITY_FADE } from "../../layers.ts";
import { palette } from "../../theme.ts";
import { hovered, onHover } from "../commune/hover.ts";
import { areaNote, classLabels } from "../commune/model.ts";
import { mount as mountDc, View } from "../dc.ts";
import "./legende.css";
import template from "./legende.html?raw";

type Props = { breaks: readonly number[] };

/** The streets' colours by what a camera can do there, the strongest first (an open area's
 * legend too, go/commune/). */
export function streetLevels(): { colour: string; label: string }[] {
  const { level } = palette();
  return [
    { colour: level[2], label: t("go.filtres.legend.identify") },
    { colour: level[1], label: t("go.filtres.legend.recognise") },
    { colour: level[0], label: t("go.filtres.legend.detect") },
  ];
}

type State = { streets: boolean; deps: boolean; mode: string };

class LegendView extends View<Props, State> {
  renderVals() {
    const streets = this.state.streets;
    return {
      areas: !streets,
      streets,
      hint: t(this.state.deps ? "go.legende.hint_dep" : "go.departement.legend_hint_communes"),
      hintCls: hovered() ? "off" : "",
      over: areaNote(hovered(), this.props.breaks, t),
      classes: classLabels(this.props.breaks, t),
      levels: streetLevels(),
      t: {
        infoLabel: t("go.commune.legend.info_label"),
        info: t(this.state.deps ? "go.legende.info_dep" : "go.commune.legend.info"),
      },
    };
  }
}

export class MapLegend implements Skin {
  private drawn: { root: Element | null; m: ReturnType<typeof mountDc<Props, LegendView>> } | null =
    null;
  private streets = false;
  /** The départements' colours are the ones drawn (below the communes'). */
  private deps = false;

  /** `body`: the box's body (the shell's); `show`: its title, the box shown. */
  constructor(
    private body: () => HTMLElement,
    private show: (title: string) => void,
    private breaks: readonly number[],
  ) {
    onHover(() => this.drawn?.m.update());
  }

  render(v: FilterView): void {
    this.streets = v.zoom >= CITY_FADE[1];
    this.deps = v.zoom < AREA_FADE[0];
    this.draw();
  }

  /** Drawn again where the box is free: empty, or holding this legend (a screen gone, the
   * zoom or the mode changed). */
  draw(): void {
    const body = this.body();
    const own = this.drawn?.root ?? null;
    if (body.childElementCount && (!own || body.firstElementChild !== own)) return;
    this.show(t(this.deps && !this.streets ? "go.legende.title_dep" : "go.commune.legend.title"));
    if (!own?.isConnected) {
      this.drawn?.m.unmount();
      body.replaceChildren();
      const m = mountDc(body, LegendView, { breaks: this.breaks }, template);
      this.drawn = { m, root: body.firstElementChild };
    }
    const mode = document.documentElement.dataset.mode ?? "";
    this.drawn?.m.view.setState({ streets: this.streets, deps: this.deps, mode });
  }
}
