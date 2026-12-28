// A click or a tap on the map's ground, no camera under it: it opens the commune or the département it
// aims at (hover.ts areaAt). That area is outlined and named at once; its panel opens a moment later:
// the second press of a double one zooms the map, and a finger that comes back down starts a gesture;
// neither opens anything. A slower second press, the panel open already, does nothing at all. On a
// phone with no screen open, where nothing shows what is aimed at before the press, the first tap
// outlines it and names it in a bar over the buttons (G-Loin-tel, « ouvrir → »); the bar, or a second
// tap there, opens it.
import type { Map as MlMap } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { AREA_FADE, DETAIL_MIN } from "../../layers.ts";
import { isPhone } from "../../layout.ts";
import { type Aimed, aim, areaAt } from "./hover.ts";
import { isOpen } from "./mapside.ts";
import { type AreaTile, areaCount, int, isDep } from "./model.ts";
import "./ground.css";

/** How long an area waits for a second press before it opens, in ms: open 250 ms after the press at
 * the latest, the 60 a tap has waited already (main.ts TAP_SELECT_DELAY_MS) counted. */
const WAIT = 220;
const TAP_WAIT = 160;
/** A second press this soon, in ms, and this near, in px, makes one double press; a finger comes down
 * less exactly, and MapLibre zooms on two taps that far apart. */
const DOUBLE = 500;
const NEAR = 10;
const TAP_NEAR = 30;
/** Some systems call two clicks a double one after longer still: none zooms the map this long after an
 * area has opened under the first. */
const LATE = 800;

const SECOND = ["mousedown", "touchstart", "dblclick"];

export type GroundEnv = {
  open(code: string): void;
  /** No screen is open. */
  bare(): boolean;
  /** Where the bar goes. */
  host: HTMLElement;
};

export class Ground {
  private timer = 0;
  private last = { at: Number.NEGATIVE_INFINITY, x: 0, y: 0 };
  /** Outlined by a finger's press, which no mouse moves off it. */
  private touched = false;
  /** The area a first tap has shown. */
  private shown: Aimed | null = null;
  private bar: HTMLElement | null = null;

  private map: MlMap;
  private env: GroundEnv;

  constructor(map: MlMap, env: GroundEnv) {
    this.map = map;
    this.env = env;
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
    if (this.touched && !this.shown) aim(this.map, null);
    this.touched = false;
  }

  /** Pressed at `point`, by a finger or not; false: nothing there to open. */
  press(point: { x: number; y: number }, touch: boolean): boolean {
    const now = performance.now();
    const { last } = this;
    const twice =
      now - last.at < DOUBLE &&
      Math.hypot(point.x - last.x, point.y - last.y) <= (touch ? TAP_NEAR : NEAR);
    this.last = { at: now, ...point };
    this.cancel();
    if (twice) {
      this.clear();
      return true;
    }
    const area = areaAt(this.map, point);
    if (!area) {
      this.clear();
      return false;
    }
    if (isOpen(area.code)) return true;
    if (touch && isPhone() && this.env.bare() && this.shown?.code !== area.code) {
      this.show(area);
      return true;
    }
    aim(this.map, area);
    this.touched = touch;
    this.timer = window.setTimeout(
      () => {
        this.timer = 0;
        this.open(area.code);
      },
      touch ? TAP_WAIT : WAIT,
    );
    return true;
  }

  private open(code: string): void {
    this.clear();
    this.hold();
    this.env.open(code);
  }

  /** The second press of a slow double one, the map gliding to what the first has opened: MapLibre
   * stopped there at the button's down, then zoomed. It does not hear of it. */
  private hold(): void {
    const box = this.map.getContainer();
    const { last } = this;
    const opened = performance.now();
    const stop = (e: Event) => {
      const now = performance.now();
      const finger = (e as TouchEvent).touches?.[0];
      const { clientX, clientY } = finger ?? (e as MouseEvent);
      const { left, top } = box.getBoundingClientRect();
      const near =
        Math.hypot(clientX - left - last.x, clientY - top - last.y) <= (finger ? TAP_NEAR : NEAR);
      if (
        near &&
        now - (e.type === "dblclick" ? opened : last.at) < (e.type === "dblclick" ? LATE : DOUBLE)
      )
        e.stopPropagation();
    };
    for (const type of SECOND) box.addEventListener(type, stop, true);
    window.setTimeout(() => {
      for (const type of SECOND) box.removeEventListener(type, stop, true);
    }, LATE);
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

/** « DÉCINES-CHARPIEU · 124   ouvrir → » (the board's .t9n): the number alone, on the name's line;
 * « RHÔNE · 5 069 caméras   ouvrir → ». */
function bar(tile: AreaTile, open: () => void): HTMLElement {
  const { name: called, count } = areaCount(tile);
  const el = document.createElement("div");
  el.className = "t9n";
  el.dataset.go = "map.aimed";
  el.dataset.goObstacle = "";
  const name = document.createElement("b");
  name.id = "go-aimed";
  name.textContent = called;
  const range = document.createElement("span");
  // A département's as the board of the country has it (2.26), a commune's as the closer one's.
  const cameras = t("go.commune.legend.cameras", { n: count });
  range.textContent = `· ${isDep(tile) ? cameras : int(count)}`;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.go = "map.aimed-open";
  button.textContent = t("go.commune.legend.open");
  button.setAttribute("aria-describedby", name.id);
  button.addEventListener("click", open);
  // Read alone, « 124 » says nothing: its unit is there for who hears it.
  range.setAttribute("role", "img");
  range.setAttribute("aria-label", cameras);
  // A long name goes on to a second line rather than be cut, its last word there with the number.
  const words = document.createElement("p");
  words.append(name, "\u00a0", range);
  el.append(words, button);
  return el;
}
