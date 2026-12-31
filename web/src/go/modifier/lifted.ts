// The camera being placed (G-Modif-position): no pin, the camera itself is taken up. Its sticker
// grows and floats over a point on the ground, by its shadow and in its four corners; where it
// stands today its grey shape stays in a dashed circle, a dashed line and its length between the
// two. A new camera (« + ajouter ») is the same object, without the shape left behind nor the
// line: it comes from nowhere, and shows « ? » until a shape is chosen.
// The point on the ground is the point sent: everything is drawn from it, in the map's container,
// from the map's projection alone (participate/overlay.ts). Test hooks: modifier.pin (the object),
// modifier.pin-tip (its point on the ground), modifier.lift (what is held), modifier.ghost,
// modifier.move-tag.
import type { Map as MlMap } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { KINDS, type Kind } from "../../icons.ts";
import { still } from "../../motion.ts";
import { offline } from "../../offline/net.ts";
import { metresBetween } from "../../participate/onsite.ts";
import { mapWidth, placeOnMap } from "../../participate/overlay.ts";
import { stickerSvg } from "../stickers.ts";

const SVG = "http://www.w3.org/2000/svg";
/** The board's measures (px): the ghost's circle, the ground point's half, the halo. */
const RING = 27;
const POINT = 6;
const HALO = 47;
/** Shorter than this between the circle and the ground point, the length has no room on the
 * line: it stands beside the ground point, away from the ghost. */
const TAG_ON_LINE = 64;
/** Its frame's half and a little more (px). */
const UNSENT = 36;
/** What it leaves to the map's edge (px). */
const EDGE = 8;

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function el(tag: string, cls: string, go?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (go) e.dataset.go = go;
  return e;
}

export const kindOf = (kind: string): Kind =>
  (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "unknown";

const corners = (): HTMLElement[] => ["tl", "tr", "bl", "br"].map((c) => el("i", `c ${c}`));

export const lessMotion = still;

/** The last thing pressed was a key: the focus given by the code shows its ring only then (WebKit
 * gives `:focus-visible` to a focus given after a tap too). */
let keyboard = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", () => (keyboard = true), true);
  window.addEventListener("pointerdown", () => (keyboard = false), true);
}

/** The camera where its field starts (G-Viser `.mk7.sel`: its sticker, four corners). */
export function cameraMark(kind: string, go = "modifier.map-camera"): HTMLElement {
  const mark = el("span", "mk7 sel", go);
  mark.setAttribute("aria-hidden", "true");
  const sk = stickerSvg(kindOf(kind), { size: 54 });
  sk.classList.add("sk");
  mark.append(sk, ...corners());
  return mark;
}

/** Where the camera stands today, and the dashed way from there to the point `at`. */
export class Trail {
  private svg = svgEl("svg", { class: "mv9", "aria-hidden": "true" });
  private way = svgEl("path", {});
  private ghost = el("span", "gh9", "modifier.ghost");
  private tag = el("span", "mt9", "modifier.move-tag");

  constructor(
    private map: MlMap,
    over: HTMLElement,
    private from: [number, number],
    kind: string,
    /** Its length written on it (the camera held; put down, the sheet's line says it). */
    private measured: boolean,
  ) {
    this.ghost.setAttribute("role", "img");
    this.ghost.setAttribute("aria-label", t("go.modifier.map.ghost"));
    this.ghost.append(stickerSvg(kindOf(kind), { size: 40 }));
    this.tag.setAttribute("aria-hidden", "true");
    this.tag.hidden = true;
    this.svg.append(this.way);
    over.append(this.svg, this.ghost, this.tag);
  }

  draw(at: [number, number]): void {
    const o = placeOnMap(this.map, this.ghost, this.from, "translate(-50%, -50%)");
    const p = this.map.project(at);
    const [dx, dy] = [p.x - o.x, p.y - o.y];
    const px = Math.hypot(dx, dy);
    const free = px - RING - POINT;
    this.way.style.display = free > 2 ? "" : "none";
    if (free > 2) {
      const [ux, uy] = [dx / px, dy / px];
      this.way.setAttribute(
        "d",
        `M${o.x + ux * RING} ${o.y + uy * RING}L${p.x - ux * POINT} ${p.y - uy * POINT}`,
      );
    }
    const m = Math.round(metresBetween(this.from, at));
    this.tag.hidden = !this.measured || m < 1;
    if (this.tag.hidden) return;
    this.tag.textContent = t("go.fiche.metres", { n: m });
    // On the line's middle; no room there, beside the ground point, away from the ghost.
    const [x, y, then] =
      free >= TAG_ON_LINE
        ? [(o.x + p.x) / 2, (o.y + p.y) / 2, "translate(-50%, -50%)"]
        : dx < 0
          ? [p.x - 16, p.y + 4, "translate(-100%, -50%)"]
          : [p.x + 16, p.y + 4, "translate(0, -50%)"];
    this.tag.style.transform = `translate(${x}px, ${y}px) ${then}`;
  }
}

/** « pas envoyée », by the camera put down where a send that has not left moves it (the sheet's
 * word on its line): under it, over it when it came from below, whole while the camera is in view,
 * gone with it (half a word at the edge says nothing). */
export class Unsent {
  readonly tag = el("span", "mt9", "modifier.unsent");
  /** Half its width, read once a word (0: not drawn yet). */
  private half = 0;

  constructor(
    private map: MlMap,
    over: HTMLElement,
    private from: [number, number],
  ) {
    over.append(this.tag);
  }

  /** `unclaimed`: a visitor's, which the network's return alone does not send. */
  draw(at: [number, number], unclaimed = false): void {
    const network = offline() && !unclaimed;
    const words = t(network ? "go.fiche.waiting.network" : "go.fiche.waiting.kept");
    if (this.tag.textContent !== words) {
      this.tag.textContent = words;
      this.half = 0;
    }
    const p = this.map.project(at);
    const w = mapWidth(this.map);
    this.tag.hidden = p.x < 0 || p.x > w;
    if (this.tag.hidden) return;
    this.half ||= this.tag.offsetWidth / 2;
    const o = this.map.project(this.from);
    const over = o.y - p.y > Math.abs(o.x - p.x);
    const edge = this.half + EDGE;
    const x = Math.min(Math.max(p.x, edge), w - edge);
    this.tag.style.transform = `translate(${x}px, ${p.y + (over ? -UNSENT : UNSENT)}px) translate(-50%, ${over ? "-100%" : "0"})`;
  }
}

/** The camera held over the ground. */
export class Lifted {
  readonly root = el("div", "lf9", "modifier.pin");
  /** What is held (the mouse), and moved by the arrows (the keyboard). */
  readonly grip = document.createElement("button");
  private halo = svgEl("svg", { class: "mv9", "aria-hidden": "true" });
  private disc = svgEl("circle", { r: HALO });
  private up = el("span", "up");
  private trail: Trail | null = null;

  constructor(
    private map: MlMap,
    over: HTMLElement,
    /** Where it stands today (null: a new camera). */
    private from: { at: [number, number]; kind: string } | null,
    kind: string,
  ) {
    this.halo.append(this.disc);
    over.append(this.halo);
    if (from) this.trail = new Trail(map, over, from.at, from.kind, true);
    this.grip.type = "button";
    this.grip.className = "gr9";
    this.grip.dataset.go = "modifier.lift";
    this.up.append(stickerSvg(kindOf(kind), { size: 66 }), ...corners());
    this.grip.append(this.up);
    this.grip.addEventListener("keydown", () => this.root.classList.add("keys"));
    this.grip.addEventListener("pointerdown", () => this.root.classList.remove("keys"));
    this.root.append(el("i", "sh"), el("i", "gd"), el("i", "pt", "modifier.pin-tip"), this.grip);
    over.append(this.root);
  }

  /** No field starts from it (none asked yet, none to draw): the board's halo around its point
   * stands for it. */
  bare(on: boolean): void {
    this.disc.style.display = on ? "" : "none";
  }

  /** The point on the ground is `at`. */
  draw(at: [number, number]): void {
    const p = placeOnMap(this.map, this.root, at);
    this.root.dataset.lng = String(at[0]);
    this.root.dataset.lat = String(at[1]);
    this.disc.setAttribute("cx", String(p.x));
    this.disc.setAttribute("cy", String(p.y));
    this.trail?.draw(at);
    const m = this.from ? Math.round(metresBetween(this.from.at, at)) : 0;
    const what = !this.from
      ? t("go.modifier.map.lifted_new")
      : m < 1
        ? t("go.modifier.map.lifted")
        : t("go.modifier.map.lifted_at", { m });
    const label = `${what} ${t("go.modifier.map.lifted_keys")}`;
    if (this.grip.getAttribute("aria-label") !== label) this.grip.setAttribute("aria-label", label);
  }

  /** The focus on what is held, its ring only for the keyboard. */
  focus(): void {
    this.root.classList.toggle("keys", keyboard);
    this.grip.focus({ preventScroll: true });
  }

  /** Held by the pointer, or the map sliding under it: higher over the ground. */
  held(on: boolean): void {
    this.root.classList.toggle("held", on);
  }

  /** Taken up from where it stood (the line opens). */
  rise(): void {
    this.play(
      [
        { translate: "0 65px", scale: "0.8" },
        { translate: "0 0", scale: "1" },
      ],
      260,
    );
  }

  /** Put on another point (a click there). */
  land(): void {
    this.play([{ translate: "0 -26px" }, { translate: "0 0" }], 180);
  }

  private play(frames: Keyframe[], duration: number): void {
    if (lessMotion()) return;
    this.up.animate(frames, { duration, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" });
  }
}
