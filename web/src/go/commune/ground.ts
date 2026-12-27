// A click or a tap on the map's ground, no camera under it: it opens the commune or the département it
// aims at (hover.ts areaAt). Not at once: the second press of a double one zooms the map, and a finger
// that comes back down starts a gesture; neither opens anything. On a phone with no screen open, where
// nothing shows what is aimed at before the press, the first tap outlines it and names it in a bar over
// the buttons (G-Loin-tel, « ouvrir → »); the bar, or a second tap there, opens it.
import type { Map as MlMap } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { AREA_FADE, DETAIL_MIN } from "../../layers.ts";
import { isPhone } from "../../layout.ts";
import { type Aimed, aim, areaAt } from "./hover.ts";
import { isOpen } from "./mapside.ts";
import { type AreaTile, areaNote, isDep } from "./model.ts";
import "./ground.css";

/** A second press this soon, in ms, makes one double press. */
const DOUBLE = 300;

export type GroundEnv = {
  open(code: string): void;
  /** No screen is open. */
  bare(): boolean;
  /** Where the bar goes. */
  host: HTMLElement;
};

export class Ground {
  private timer = 0;
  private last = Number.NEGATIVE_INFINITY;
  /** The area a first tap has shown. */
  private shown: Aimed | null = null;
  private bar: HTMLElement | null = null;

  constructor(
    private map: MlMap,
    private env: GroundEnv,
  ) {
    map.on("dblclick", () => this.cancel());
    map.on("movestart", (e) => {
      if (e.originalEvent) this.cancel();
    });
    // Another level of areas, or the cameras': what was shown is no longer what a tap would open.
    map.on("zoomend", () => {
      if (this.shown && !this.aimsStill(this.shown)) this.clear();
    });
  }

  private cancel(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
  }

  /** Pressed at `point`, by a finger or not; false: nothing there to open. */
  press(point: { x: number; y: number }, touch: boolean): boolean {
    const now = performance.now();
    const twice = now - this.last < DOUBLE;
    this.last = now;
    this.cancel();
    if (twice) return true;
    const area = areaAt(this.map, point);
    if (!area) {
      this.clear();
      return false;
    }
    if (isOpen(area.code)) return true;
    const first = touch && isPhone() && this.env.bare() && this.shown?.code !== area.code;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (first) this.show(area);
      else this.open(area.code);
    }, DOUBLE);
    return true;
  }

  private open(code: string): void {
    this.clear();
    this.env.open(code);
  }

  private aimsStill(area: Aimed): boolean {
    const z = this.map.getZoom();
    return isDep(area.tile) ? z < AREA_FADE[1] : z >= AREA_FADE[0] && z < DETAIL_MIN;
  }

  private show(area: Aimed): void {
    this.shown = area;
    aim(this.map, area);
    this.bar?.remove();
    this.bar = bar(area.tile, () => this.open(area.code));
    this.env.host.append(this.bar);
  }

  /** Another screen, opened or closed: a press still waiting opens nothing over it. */
  leave(): void {
    this.cancel();
    this.clear();
  }

  /** What a tap has shown, taken off. */
  private clear(): void {
    if (!this.shown) return;
    this.shown = null;
    this.bar?.remove();
    this.bar = null;
    aim(this.map, null);
  }
}

/** « DÉCINES-CHARPIEU · 124 · ouvrir → » (the board's .t9n). */
function bar(tile: AreaTile, open: () => void): HTMLElement {
  const note = areaNote(tile, t, "cameras");
  const el = document.createElement("div");
  el.className = "t9n";
  el.dataset.go = "map.aimed";
  el.dataset.goObstacle = "";
  const name = document.createElement("b");
  name.id = "go-aimed";
  name.textContent = note?.name ?? "";
  const range = document.createElement("span");
  range.textContent = `· ${note?.range ?? ""}`;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.go = "map.aimed-open";
  button.textContent = t("go.commune.legend.open");
  button.setAttribute("aria-describedby", name.id);
  button.addEventListener("click", open);
  // A long name goes on to a second line rather than be cut.
  const words = document.createElement("p");
  words.append(name, " ", range);
  el.append(words, button);
  return el;
}
