// The account's plan as a map (boards G-Compte and G-Compte-zoom, the middle column): the town
// lying on its tilted ground, turning by itself, and closer, down to the street, the public map's
// own streets, buildings and fields; the account's cameras and what is to do standing on it. One
// MapLibre map for the town shown, made when the plan comes near the screen and given back with
// it: a browser holds few of them at once, and the page's own is behind.
//
// The pins are elements over the drawing, not the map's own images: links, read aloud, with the
// boards' stickers. They hold the same place in the page while the ground turns under them.
import {
  type FilterSpecification,
  type GeoJSONSource,
  type LayerSpecification,
  LngLat,
  Map as MlMap,
  type StyleSpecification,
} from "maplibre-gl";
import { type Basemap, basemap, basemapLayers } from "../../basemap";
import { mode, onTheme, token } from "../../theme";
import { LiveClient, drawn as living, maskedIds, numericId, withMask } from "../live.ts";
import type { Ctx } from "../views.ts";
import type { Drawn } from "./outlines.ts";
import {
  EYE,
  fits,
  grown,
  held,
  type Label,
  LYING,
  lngLat,
  middle,
  PIN,
  type Point,
  type Seat,
  STEM,
  seen,
  sideFor,
  sizeAt,
  TILT_DEG,
  Wheel,
  wholeZoom,
  world,
} from "./plan.ts";

/** Where the plan looks from: kept for Back. */
export type Look = { center: Point; zoom: number; bearing: number };
/** One thing standing on the ground: its element, moved with it, the part of it that stands on the
 * stem (measured: a sign is as wide as its words), and the room it takes from its foot, px. */
export type Standing = {
  at: Point;
  el: HTMLElement;
  head: HTMLElement;
  height: number;
  /** A camera's or a thing to do's, with its ring; not a town's sign. */
  pin?: true;
};

export type PlanMapOptions = {
  ctx: Ctx;
  /** The reader's own: it zooms down to the street, its cameras' fields drawn there. */
  own: boolean;
  /** Read aloud: the ground, reached by the keyboard. */
  label: string;
  /** She moved or zoomed the plan herself. */
  taken(): void;
  /** Set turning, it stands still while a pin has the keyboard's focus. */
  keyed(on: boolean): void;
  /** Where it looks has settled. */
  settled(at: Look): void;
  /** It is looked at from elsewhere, no finger is left on it: the pins may gather otherwise. */
  regather(): void;
};

/** The closest zoom: a camera's field fills the column, and the street it films still says its
 * name (at 19.5, 19 cameras of 24 had none on a phone, 10 of 24 on a wide screen). */
export const CLOSEST = 18.5;
/** A press on « + » or « − »: the whole of Paris to a street in five. */
export const STEP = 1.5;
const PRESS_MS = 420;
/** A turn, in degrees a second (the boards' 90 s), and the least time between two images of it:
 * less than a pixel each time, for half of a phone's work. */
const TURN = 4;
const IMAGE_MS = 30;
/** The boards' ground is seen from a little under the column's middle. */
const DROP = 0.08;
/** The streets come this far past the whole town, never before the map has them all. */
const STREETS_AFTER = 1;
const STREETS = 12.5;
const FIELDS = 15.2;
/** The boards' field: one level (« reconnaît »), and its outline. */
const FIELD_LEVEL = 2;
/** The names on the ground, px on the boards: the town's own, its neighbours'. */
const NAME = { own: 24, next: 26 };
const SPACING = 0.06;
/** A street's name, px where the eye is nearest (the board's 11 on its larger drawing). */
const STREET_NAME = 14;
const RATIO = 2;
/** The turn waits this long once a hand has left the plan, ms: a second tap may follow. */
const AFTER_HAND = 400;
/** The room kept around what a name stands clear of, px: what the turn brings nearer before the
 * name has gone (swept every 200 ms, faded in as much). */
const CLEAR = 8;
/** The keys the map answers to. */
const MOVES = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "=", "-", "_"]);
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

const el = (tag: string, cls: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
};

type Rect = { left: number; top: number; right: number; bottom: number };
const meets = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** « 2e »: its number, then its ending, small and raised (the boards' names on the ground). */
const ORDINAL = /^(\d+)(er|e)$/;

/** Writes a name, or measures it: how wide it is. */
function write(g: CanvasRenderingContext2D, text: string, size: number, draw?: Point): number {
  const font = (px: number) =>
    `400 ${px}px ${token(getComputedStyle(g.canvas.ownerDocument.documentElement), "font-display")}`;
  const [, number, ending] = ORDINAL.exec(text) ?? [];
  const parts: [string, number, number][] = number
    ? [
        [number, size, 0],
        [ending, size * 0.62, -0.35 * size * 0.62],
      ]
    : [[text, size, 0]];
  let x = 0;
  for (const [part, px, up] of parts) {
    g.font = font(px);
    g.letterSpacing = number ? "0px" : `${px * SPACING}px`;
    if (draw) g.fillText(part, draw[0] + x, draw[1] + up);
    x += g.measureText(part).width;
  }
  return x;
}

/** The map's theme in the board's colours: seen this close, the buildings are what one finds one's
 * way by, not the ground of a map of cameras. The streets are the map's own line. */
function nearer(theme: Basemap, css: CSSStyleDeclaration): Basemap {
  const [ground, road] = ["map-street", "map-road"].map((n) => token(css, n));
  const flavor = { ...theme.flavor } as unknown as Record<string, unknown>;
  for (const k of Object.keys(flavor))
    if (k === "buildings") flavor[k] = ground;
    else if (/_casing/.test(k) || /^(bridges_)?(highway|major|minor(_\w+)?|link|other)$/.test(k))
      flavor[k] = road;
  return { ...theme, flavor: flavor as unknown as Basemap["flavor"], roadEdge: road };
}

/** The maps made, one that is hers and one that is another's at most, kept when their screen is
 * left and shown again: Safari does not take a removed map's drawing context back at once, and past
 * sixteen it takes the oldest, the page's own map (seen after twenty openings). */
const spare = new Map<boolean, { map: MlMap; canvas: HTMLElement }>();
const NOTHING: StyleSpecification = { version: 8, sources: {}, layers: [] };

export class PlanMap {
  readonly box = el("div", "pm9");
  private canvas = el("div", "pc9");
  private pins = el("div", "ps9");
  /** 44 px round each pin, all under all the pins: where two meet, the pin nearest the finger is
   * the one touched (`clicked`). */
  private rings = el("div", "hits");
  private round = new Map<HTMLElement, HTMLElement>();
  private map: MlMap | null = null;
  /** What it listens to on the map, which outlives it (`spare`). */
  private heard: { unsubscribe(): void }[] = [];
  private town: Drawn | null = null;
  /** The town's own names and its neighbours', those that hold, and how wide they are. */
  private names: { label: Label; width: number; id: number }[] = [];
  private whole = 10;
  private standing: Standing[] = [];
  /** The place the pins were last gathered for. */
  private gathered = "";
  /** Closer than the whole town: a finger moves the plan. */
  private near = false;
  private live: LiveClient | null = null;
  private cameras: number[] = [];
  /** What the plan does itself is not taken for a hand's. */
  private turning = false;
  private spin = false;
  private frame = 0;
  private last = 0;
  private swept = 0;
  private wheel = new Wheel();
  private dragged = false;
  /** What pressed the plan last: a finger, or a pointer that shows what it is on. */
  private finger = false;
  /** The pointers down on the plan, and when the last one left. */
  private hands = new Set<number>();
  private left = Number.NEGATIVE_INFINITY;
  private inFocus = false;
  /** The fingers on the screen since one came down on the plan. */
  private fingers = 0;
  private resizer: ResizeObserver;
  private ruler = document.createElement("canvas").getContext("2d");
  private o: PlanMapOptions;
  /** The controls over the ground: no name shows half under one. */
  over: () => Iterable<Element> = () => [];

  constructor(o: PlanMapOptions) {
    this.o = o;
    this.box.append(this.canvas);
    this.box.dataset.go = "compte.plan-map-box";
    this.resizer = new ResizeObserver(() => this.sized());
    if (o.own) {
      this.box.addEventListener("wheel", this.wheeled, { capture: true, passive: true });
      this.box.addEventListener("pointerdown", this.pressed, true);
      this.box.addEventListener("click", this.clicked, true);
      this.box.addEventListener("touchstart", this.touched, { capture: true, passive: true });
      this.box.addEventListener("keydown", this.keyed, true);
      for (const e of ["pointerup", "pointercancel"] as const)
        window.addEventListener(e, this.released, true);
      for (const e of ["touchend", "touchcancel"] as const)
        window.addEventListener(e, this.lifted, true);
      window.addEventListener("wheel", this.elsewhere, { capture: true, passive: true });
    }
    this.box.addEventListener("dragstart", (e) => e.preventDefault());
  }

  // --- the gestures -----------------------------------------------------------------------

  private wheeled = (e: WheelEvent): void => {
    const map = this.map;
    if (!map) return;
    // Two fingers spread on a trackpad say « zoom », nothing else.
    const z = map.getZoom();
    const more = e.deltaY < 0 ? z < CLOSEST - 0.01 : z > this.whole + 0.01;
    if (!e.ctrlKey && this.wheel.turn(e.timeStamp, e.deltaY, more) === "page") e.stopPropagation();
    else {
      map.cooperativeGestures.disable();
      this.take();
    }
  };
  private elsewhere = (e: WheelEvent): void => {
    if (!this.box.contains(e.target as Node)) this.wheel.outside(e.timeStamp);
  };
  /** Over the whole town, where there is nothing to move, a finger scrolls the page; closer, it
   * moves the plan, as a mouse's button does. */
  private pressed = (e: PointerEvent): void => {
    this.dragged = false;
    this.finger = e.pointerType === "touch";
    this.hands.add(e.pointerId);
    const two = this.map?.cooperativeGestures;
    if (this.finger && !this.near) two?.enable();
    else two?.disable();
  };
  /** Said to the browser before the next touch (plan.css, `touch-action`), and to a gesture that
   * began over the whole town: the finger it leaves on the plan moves it. */
  private approach(): void {
    const near = this.zoomed(this.look());
    if (near === this.near) return;
    this.near = near;
    this.box.toggleAttribute("data-near", near);
    if (near) this.map?.cooperativeGestures.disable();
  }
  private released = (e: PointerEvent): void => {
    if (this.hands.delete(e.pointerId)) this.left = performance.now();
  };
  /** A hand moves the plan: it turns no more. At the gesture's first sign, before the map knows it
   * for one: each image of the turn is a jump, which puts back to nothing the gesture under way. */
  private take(): void {
    this.gathered = "";
    this.turn(false);
    this.o.taken();
  }
  private touched = (e: TouchEvent): void => {
    this.fingers = e.touches.length;
    if (e.touches.length > 1) this.take();
  };
  private lifted = (e: TouchEvent): void => {
    if (this.fingers === 0) return;
    this.fingers = e.touches.length;
    // Still moving by its own weight, it says its end itself.
    if (this.map?.isMoving() === false) this.parted();
  };
  private keyed = (e: KeyboardEvent): void => {
    if (MOVES.has(e.key) && e.target === this.map?.getCanvas()) this.take();
  };
  /** The turn waits: a hand is on the plan or has just left it, a pin has the keyboard's focus (not
   * the one a list closed by a finger or a mouse gives back), or the map still moves by a gesture or
   * a press on « + ». */
  private waits(now: number): boolean {
    const inFocus = this.pins.querySelector(":focus-visible") !== null;
    if (inFocus !== this.inFocus) {
      this.inFocus = inFocus;
      this.o.keyed(inFocus);
    }
    return (
      this.hands.size > 0 ||
      now - this.left < AFTER_HAND ||
      inFocus ||
      this.map?.isMoving() === true
    );
  }
  /** A pin the hand took to move the plan is not opened when it lets go. A finger opens the pin
   * nearest to it, whichever stands in front; a mouse, the one it shows. */
  private clicked = (e: MouseEvent): void => {
    const stop = () => {
      e.stopPropagation();
      e.preventDefault();
    };
    if (this.dragged) {
      this.dragged = false;
      stop();
      return;
    }
    const on = (e.target as Element).closest<HTMLElement>(".icb");
    // The keyboard's press, or the one made below, has no place.
    if (!on || e.detail === 0 || !this.finger) return;
    const pin = this.nearest(e.clientX, e.clientY);
    if (!pin || pin === on) return;
    stop();
    pin.click();
  };
  /** The pin whose middle is nearest to a place of the page. */
  private nearest(x: number, y: number): HTMLElement | null {
    let best: HTMLElement | null = null;
    let least = Infinity;
    for (const { el: pin, head, pin: is } of this.standing) {
      if (!is || pin.hidden) continue;
      const r = head.getBoundingClientRect();
      const d = Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
      if (d < least) [best, least] = [head, d];
    }
    return best;
  }

  // --- the map ----------------------------------------------------------------------------

  /** The town, whole, or as it was left; its outline drawn. */
  show(town: Drawn, look: Look | null = null): void {
    this.town = town;
    if (!this.map) {
      this.create(look);
      return;
    }
    this.fit();
    this.map.stop();
    this.map.setTransformConstrain(this.constrain);
    this.map.jumpTo(this.from(look));
    this.map.setStyle(this.style());
    this.move();
    this.o.settled(this.look());
  }

  private constrain = (at: LngLat, zoom: number) => {
    const b = this.town?.bounds;
    if (!b) return { center: at, zoom };
    const to = held([at.lng, at.lat], zoom, this.whole, this.o.own ? CLOSEST : this.whole, b);
    return { center: new LngLat(...to.center), zoom: to.zoom };
  };

  private from(look: Look | null): Look {
    const b = (this.town as Drawn).bounds;
    return (
      look ?? {
        center: lngLat(middle(b)),
        zoom: this.whole,
        bearing: this.map?.getBearing() ?? -36,
      }
    );
  }

  private side = 0;
  /** The plane's side, the eye's distance and the whole town's zoom, for the column's size. */
  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.side = sideFor(w, h);
    if (this.town) this.whole = wholeZoom(this.town.bounds, this.side);
    if (!this.map || !h) return;
    this.map.setPadding({ top: h * DROP, bottom: 0, left: 0, right: 0 });
    this.map.setVerticalFieldOfView((2 * Math.atan(h / 2 / this.eye) * 180) / Math.PI);
  }
  private get eye(): number {
    return EYE * this.side;
  }

  private sized(): void {
    const map = this.map;
    if (!map || !this.canvas.clientWidth) return;
    const far = map.getZoom() <= this.whole + 0.01;
    map.resize();
    this.fit();
    map.setStyle(this.style());
    map.jumpTo(far ? this.from(null) : {});
    this.regather();
    this.move();
  }

  /** The map kept, its context still alive, or a new one; null without WebGL. */
  private make(look: Look | null): MlMap | null {
    const { own } = this.o;
    const kept = spare.get(own);
    spare.delete(own);
    if (kept?.map.getCanvas().getContext("webgl2")?.isContextLost() === false) {
      this.canvas.replaceWith(kept.canvas);
      this.canvas = kept.canvas;
      kept.map.resize();
      return kept.map;
    }
    kept?.map.remove();
    this.fit();
    try {
      return new MlMap({
        container: this.canvas,
        ...this.from(look),
        pitch: TILT_DEG,
        maxPitch: TILT_DEG,
        maxZoom: CLOSEST,
        transformConstrain: this.constrain,
        interactive: own,
        // Over the whole town, one finger scrolls the page (`pressed`).
        cooperativeGestures: own,
        dragRotate: false,
        touchPitch: false,
        attributionControl: false,
        fadeDuration: 200,
        locale: { "Map.Title": this.o.label },
        style: this.style(),
      });
    } catch {
      return null;
    }
  }

  private create(look: Look | null): void {
    const { own } = this.o;
    const map = this.make(look);
    if (!map) {
      // The lists beside say the same; the plan stays empty.
      this.box.dataset.none = "";
      return;
    }
    this.map = map;
    this.fit();
    map.setTransformConstrain(this.constrain);
    map.setStyle(this.style());
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.setMissingStyleImageResolver((id: string) => this.image(id));
    map.jumpTo(this.from(look));
    map.getCanvasContainer().append(this.rings, this.pins);
    this.heard = [
      map.on("render", () => {
        this.move();
        if (this.box.dataset.drawn === undefined && map.isSourceLoaded("areas"))
          this.box.dataset.drawn = "";
      }),
      map.on("dragstart", () => {
        this.dragged = true;
        this.take();
      }),
      map.on("zoomstart", (e) => {
        if ((e as { originalEvent?: unknown }).originalEvent) this.take();
      }),
      map.on("moveend", () => {
        if (this.turning) return;
        this.parted();
        this.live?.moved();
        this.o.settled(this.look());
      }),
    ];
    if (own) this.follow(map);
    this.resizer.observe(this.canvas);
    const forget = onTheme(
      () => this.map?.setStyle(this.style()),
      () => this.map !== null,
    );
    this.heard.push({ unsubscribe: forget });
    // A sign is as wide as its words once their face is there.
    void document.fonts.ready.then(() => this.map === map && this.measure());
    this.regather();
    this.o.settled(this.look());
    // The benches read what the plan draws.
    (window as unknown as { __plan: PlanMap }).__plan = this;
  }

  /** Made, and showing a town. */
  ready(): boolean {
    return this.map !== null;
  }
  look(): Look {
    const map = this.map as MlMap;
    const c = map.getCenter();
    return { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing() };
  }
  /** Whether it shows less than the whole town, and may show less still. */
  zoomed(at: Look): boolean {
    return at.zoom > this.whole + 0.3;
  }
  closest(at: Look): boolean {
    return at.zoom > CLOSEST - 0.01;
  }

  /** « + », « − »: towards the nearest camera in sight. Pressed again meanwhile, it goes on. */
  private aim = 0;
  zoomBy(by: number): void {
    const map = this.map;
    if (!map) return;
    this.take();
    const from = map.isZooming() ? this.aim : map.getZoom();
    const to = by > 0 ? this.ahead() : null;
    this.aim = Math.min(CLOSEST, Math.max(this.whole, from + by));
    map.easeTo({ zoom: this.aim, ...(to && { center: lngLat(to) }), duration: PRESS_MS });
  }

  /** The nearest thing standing in sight. */
  private ahead(): Point | null {
    let best: Point | null = null;
    let least = Infinity;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    for (const s of this.standing) {
      const p = this.on(s.at);
      if (!p || Math.abs(p[0]) > w / 2 || Math.abs(p[1]) > h / 2) continue;
      const d = Math.hypot(p[0], p[1] / LYING);
      if (d < least) [best, least] = [s.at, d];
    }
    return best;
  }

  /** Turning by itself or not. */
  turn(on: boolean): void {
    if (on === this.spin) return;
    this.spin = on;
    this.box.dataset.turns = String(on);
    cancelAnimationFrame(this.frame);
    this.last = 0;
    if (on) this.frame = requestAnimationFrame(this.step);
  }
  private step = (now: number): void => {
    this.frame = requestAnimationFrame(this.step);
    if (!this.map) return;
    if (this.last && now - this.last < IMAGE_MS) return;
    if (this.waits(now)) {
      this.last = 0;
      return;
    }
    // A page slowed down does not jump.
    const ms = this.last ? Math.min(now - this.last, 100) : 0;
    this.last = now;
    this.turning = true;
    this.map.setBearing(this.map.getBearing() - (TURN * ms) / 1000);
    this.turning = false;
  };

  // --- what stands on it ------------------------------------------------------------------

  /** The pins, in place of those before: an element kept is not touched, a finger may be on it. */
  stand(all: Standing[]): void {
    this.standing = all;
    const now = new Set<Element>(all.map((s) => s.el));
    for (const e of [...this.pins.children]) if (!now.has(e)) e.remove();
    for (const s of all) if (s.el.parentElement !== this.pins) this.pins.append(s.el);
    for (const [pin, ring] of this.round)
      if (!now.has(pin)) {
        ring.remove();
        this.round.delete(pin);
      }
    for (const { el: pin, head, pin: is } of all) {
      if (!is || this.round.has(pin)) continue;
      const ring = el("div", "hit");
      ring.setAttribute("aria-hidden", "true");
      ring.dataset.go = "compte.plan-hit";
      ring.dataset.cam = head.dataset.cam;
      // Heard on the ring itself: Safari moves a touch to what it knows to answer a press.
      ring.addEventListener("click", (e) => this.nearest(e.clientX, e.clientY)?.click());
      this.round.set(pin, ring);
      this.rings.append(ring);
    }
    this.measure();
    this.move();
  }

  /** How wide what stands is, kept: read once it is in the page, again when the faces are. */
  private widths = new WeakMap<Element, number>();
  private measure(): void {
    for (const { head } of this.standing) this.widths.set(head, head.offsetWidth);
    const source = this.map?.getSource("standing") as GeoJSONSource | undefined;
    source?.setData(this.stands());
  }
  private wide(s: Standing): number {
    return this.widths.get(s.head) || PIN;
  }

  /** The room each pin takes, for the names on the ground to keep out of it. */
  private stands(): GeoJSON.FeatureCollection {
    return {
      type: "FeatureCollection",
      features: this.standing.map((s) => ({
        type: "Feature",
        properties: { image: `room|${Math.ceil(this.wide(s))}|${Math.ceil(s.height)}` },
        geometry: { type: "Point", coordinates: lngLat(s.at) },
      })),
    };
  }

  /** The pins gather and part at a gesture's end, once no finger is left on the plan: a finger down
   * on a pin that goes is followed no more, and its gesture stops there. */
  private parted(): void {
    if (this.fingers === 0 && this.map && this.place() !== this.gathered) this.regather();
  }
  private place(): string {
    const { center, zoom, bearing } = this.look();
    return [...center, zoom, bearing].join();
  }
  private regather(): void {
    if (!this.map) return;
    this.gathered = this.place();
    this.o.regather();
  }

  /** Where it is looked at from, for the pins to gather by what is seen of them. */
  seat(): Seat {
    const { center, zoom, bearing } = this.look();
    const h = this.canvas.clientHeight;
    return {
      center: world(center),
      zoom,
      turn: (-bearing * Math.PI) / 180,
      eye: this.eye,
      up: h * (0.5 + DROP / 2),
      // A foot under the edge: its frame is still in sight.
      down: h * (0.5 - DROP / 2) + STEM + PIN,
    };
  }

  /** A place on the screen, px from the view's middle. */
  private on(at: Point): [number, number, number] | null {
    const map = this.map as MlMap;
    const c = map.getCenter();
    const [x, y] = world([c.lng, c.lat]);
    const px = sizeAt(map.getZoom());
    const a = (-map.getBearing() * Math.PI) / 180;
    return seen((at[0] - x) * px, (at[1] - y) * px, a, this.eye);
  }

  /** The pins where the ground has them, the nearest in front. */
  private move(): void {
    if (!this.map) return;
    this.approach();
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const [mx, my] = [w / 2, h * (0.5 + DROP / 2)];
    for (const { at, el, height } of this.standing) {
      const p = this.on(at);
      const [x, y] = p ? [mx + p[0], my + p[1]] : [0, 0];
      const out = !p || x < -height || x > w + height || y < 0 || y > h + height;
      if (el.hidden !== out) el.hidden = out;
      const ring = this.round.get(el);
      if (!p || out) {
        if (ring) ring.hidden = true;
        continue;
      }
      const k = grown(p[2]);
      if (ring) {
        ring.hidden = false;
        const up = y - (STEM + PIN / 2) * k;
        ring.style.transform = `translate(${(x - 22).toFixed(1)}px, ${(up - 22).toFixed(1)}px)`;
      }
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(3)})`;
      const z = String(Math.max(1, Math.round(y)));
      if (el.style.zIndex !== z) el.style.zIndex = z;
    }
    const now = performance.now();
    if (now - this.swept > 200) {
      this.swept = now;
      this.clearNames(mx, my, w, h);
    }
  }

  /** A name shows whole or not at all: hidden while the plan's edge or a control cuts it. */
  private clearNames(mx: number, my: number, w: number, h: number): void {
    const map = this.map as MlMap;
    if (!map.getSource("names")) return;
    const o = this.canvas.getBoundingClientRect();
    const fixed = [...this.over()].map((e): Rect => {
      const r = e.getBoundingClientRect();
      return {
        left: r.left - o.left,
        top: r.top - o.top,
        right: r.right - o.left,
        bottom: r.bottom - o.top,
      };
    });
    for (const s of this.standing) {
      const p = this.on(s.at);
      if (!p) continue;
      const half = (this.wide(s) / 2) * p[2];
      const [x, y] = [mx + p[0], my + p[1]];
      fixed.push({ left: x - half, top: y - s.height * p[2], right: x + half, bottom: y });
    }
    for (const { label, width, id } of this.names) {
      const p = this.on(label.at);
      const [x, y, k] = p ?? [0, 0, 0];
      const [dx, dy] = [(width / 2) * k, (NAME.next / 2) * LYING * k];
      // A profile's names stand lower (`names`, icon-offset).
      const at = my + y + (this.o.own ? 0 : NAME.own * LYING * k);
      const r = {
        left: mx + x - dx - CLEAR,
        right: mx + x + dx + CLEAR,
        top: at - dy - CLEAR / 2,
        bottom: at + dy + CLEAR / 2,
      };
      const cut =
        !p ||
        r.left < 0 ||
        r.top < 0 ||
        r.right > w ||
        r.bottom > h ||
        fixed.some((f) => meets(f, r));
      map.setFeatureState({ source: "names", id }, { cut });
    }
  }

  // --- what it draws ----------------------------------------------------------------------

  /** From where the streets take over from the town's ground. */
  private get streets(): number {
    return Math.max(STREETS, this.whole + STREETS_AFTER);
  }

  private style(): StyleSpecification {
    const base = window.location.origin;
    const css = getComputedStyle(document.documentElement);
    const [bg, cam, one, two, three] = ["bg", "cam", "map-ramp-1", "map-ramp-2", "map-ramp-3"].map(
      (n) => token(css, n),
    );
    const town = this.town as Drawn;
    const from = this.streets;
    /** `v` over the town, gone where the streets are. */
    const until = (v: unknown) =>
      ["interpolate", ["linear"], ["zoom"], from, v, from + 1, 0] as unknown as number;
    const own = ["==", ["get", "own"], true];
    const kind = (k: string): FilterSpecification => ["==", ["get", "kind"], k];
    const line = (k: string, colour: string, width: number, opacity = 1): LayerSpecification => ({
      id: `line-${k}`,
      type: "line",
      source: "lines",
      maxzoom: from + 1,
      filter: kind(k),
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": colour, "line-width": width, "line-opacity": until(opacity) },
    });
    const theme = nearer(basemap(), css);
    const near = this.o.own
      ? basemapLayers(theme)
          .filter((l) => l.type !== "background" && (l.maxzoom ?? 24) > from)
          .map((l) => ({ ...l, minzoom: Math.max(from, l.minzoom ?? 0) }) as LayerSpecification)
      : [];
    const buildings = near
      .filter((l) => l.id.startsWith("buildings"))
      .map((l) => ({ ...l, paint: { ...l.paint, "fill-opacity": 1 } }) as LayerSpecification);
    // The streets' names and the houses' numbers (the board's), nothing else: lying on the ground
    // along their street.
    const texts = near
      .filter((l) => /^(roads_labels|address)/.test(l.id))
      .map((l) =>
        l.type === "symbol" && l.layout?.["symbol-placement"] === "line"
          ? {
              ...l,
              layout: {
                ...l.layout,
                "text-size": STREET_NAME,
                // The plan is small: a street says its name more often than on the map.
                "symbol-spacing": 120,
                "text-pitch-alignment": "map" as const,
                "text-rotation-alignment": "map" as const,
              },
            }
          : l,
      );
    const ground = near.filter((l) => l.type !== "symbol" && !l.id.startsWith("buildings"));
    const field = (id: string, source: object, filter: FilterSpecification) =>
      [
        {
          id,
          type: "fill",
          ...source,
          minzoom: FIELDS,
          filter,
          paint: { "fill-color": cam, "fill-opacity": 0.24 },
        },
        {
          id: `${id}-line`,
          type: "line",
          ...source,
          minzoom: FIELDS,
          filter,
          paint: { "line-color": cam, "line-width": 1.2 },
        },
      ] as LayerSpecification[];
    return {
      version: 8,
      glyphs: `${base}/basemap/fonts/{fontstack}/{range}.pbf`,
      sprite: `${base}/basemap/sprites/${theme.sprite}`,
      sources: {
        areas: { type: "geojson", data: town.areas, tolerance: 0.2 },
        lines: { type: "geojson", data: town.lines, tolerance: 0.2 },
        names: { type: "geojson", data: this.written(town.labels) },
        standing: { type: "geojson", data: this.stands() },
        ...(this.o.own && {
          protomaps: { type: "vector", url: `pmtiles://${base}/basemap/basemap.pmtiles` },
          detail: { type: "vector", url: `pmtiles://${base}/tiles/detail.pmtiles` },
          live: { type: "geojson", data: this.changed() },
        }),
      },
      layers: [
        { id: "ground", type: "background", paint: { "background-color": bg } },
        {
          id: "areas",
          type: "fill",
          source: "areas",
          maxzoom: from + 1,
          paint: {
            "fill-color": ["case", own, two, one] as never,
            "fill-opacity": until(["case", own, 1, 0.45]),
            "fill-antialias": false,
          },
        },
        ...ground,
        // The fields over the buildings, as on the map: seen this close, the buildings are opaque.
        ...buildings,
        ...(this.o.own
          ? [
              ...field("field", { source: "detail", "source-layer": "bands" }, this.shown(true)),
              ...field("field-live", { source: "live" }, this.shown(false)),
            ]
          : []),
        line("border", three, 1),
        line("in", cam, 1, 0.45),
        line("edge", cam, 2),
        ...texts,
        {
          id: "names",
          type: "symbol",
          source: "names",
          maxzoom: from + 1,
          layout: {
            "icon-image": ["get", "image"],
            // Lying on the ground, always the right way up.
            "icon-pitch-alignment": "map",
            "icon-rotation-alignment": "viewport",
            "symbol-sort-key": ["get", "after"],
            "icon-padding": 3,
            // A profile's sign stands where its town's name goes: the name before its foot.
            ...(!this.o.own && { "icon-offset": [0, NAME.own] }),
          },
          paint: {
            "icon-opacity": until(["case", ["boolean", ["feature-state", "cut"], false], 0, 1]),
          },
        },
        {
          // What stands keeps the names out of its way: nothing is drawn.
          id: "standing",
          type: "symbol",
          source: "standing",
          layout: {
            "icon-image": ["get", "image"],
            "icon-anchor": "bottom",
            "icon-allow-overlap": true,
            "icon-padding": 0,
          },
        },
      ],
    } as StyleSpecification;
  }

  /** The names that hold in their commune when the town is whole. */
  private written(labels: Label[]): GeoJSON.FeatureCollection {
    const g = this.ruler;
    if (!g) return EMPTY;
    this.names = labels.flatMap((label, i) => {
      const width = write(g, label.text, label.own ? NAME.own : NAME.next);
      return fits(label, width, this.whole) ? [{ label, width, id: i + 1 }] : [];
    });
    return {
      type: "FeatureCollection",
      features: this.names.map(({ label, id }) => ({
        type: "Feature",
        id,
        properties: {
          image: `name|${mode()}|${label.own ? "own" : "next"}|${label.text}`,
          after: label.own ? 0 : 1,
        },
        geometry: { type: "Point", coordinates: lngLat(label.at) },
      })),
    };
  }

  /** The images the style names: a name written in the boards' letters, a pin's empty room; any
   * other (the page's own marks) is an empty one. */
  private async image(id: string): Promise<void> {
    const map = this.map;
    const add = (w: number, h: number, data: ImageData | null, pixelRatio = 1) => {
      if (this.map !== map || !map || map.hasImage(id)) return;
      map.addImage(id, data ?? { width: w, height: h, data: new Uint8Array(w * h * 4) }, {
        pixelRatio,
      });
    };
    const [what, a, b, ...rest] = id.split("|");
    if (what === "room") return add(Number(a), Number(b), null);
    if (what !== "name") return add(1, 1, null);
    const css = getComputedStyle(document.documentElement);
    const own = b === "own";
    const size = own ? NAME.own : NAME.next;
    const text = rest.join("|");
    await document.fonts.load(`400 ${size}px ${token(css, "font-display")}`, text).catch(() => {});
    const c = document.createElement("canvas");
    const g = c.getContext("2d");
    if (!g) return add(1, 1, null);
    const w = Math.ceil(write(g, text, size)) + 2;
    c.width = w * RATIO;
    c.height = size * RATIO;
    g.scale(RATIO, RATIO);
    g.textBaseline = "alphabetic";
    g.fillStyle = token(css, own ? "map-ramp-5" : "map-ramp-3");
    write(g, text, size, [1, size * 0.8]);
    add(c.width, c.height, g.getImageData(0, 0, c.width, c.height), RATIO);
  }

  // --- the fields -------------------------------------------------------------------------

  /** The account's cameras, whose fields are drawn closer. */
  own(ids: string[]): void {
    const now = ids.flatMap((id) => numericId(id) ?? []);
    if (now.join() === this.cameras.join()) return;
    this.cameras = now;
    this.filter();
  }

  /** Her cameras' field, as the map's estimate has it: the tiles', but what changed since. */
  private shown(tiles: boolean): FilterSpecification {
    const hers = [
      "all",
      ["in", ["get", "i"], ["literal", this.cameras]],
      ["==", ["get", "lv"], FIELD_LEVEL],
      ["==", ["get", "b"], this.o.ctx.estimate()],
    ];
    const gone = tiles && this.live ? maskedIds(this.live.state) : [];
    return withMask(hers, ["get", "i"], gone) as FilterSpecification;
  }
  private filter(): void {
    const map = this.map;
    for (const id of ["field", "field-live"])
      for (const l of [id, `${id}-line`])
        if (map?.getLayer(l)) map.setFilter(l, this.shown(id === "field"));
  }
  private changed(): GeoJSON.FeatureCollection {
    return this.live ? living(this.live.state, new Map()).bands : EMPTY;
  }

  /** What contributions changed since the tiles were made, asked for the streets shown. */
  private follow(map: MlMap): void {
    this.live = new LiveClient({
      call: this.o.ctx.call,
      minZoom: FIELDS,
      view: () => {
        const b = map.getBounds();
        return { zoom: map.getZoom(), box: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] };
      },
    });
    this.live.on(() => {
      (map.getSource("live") as GeoJSONSource | undefined)?.setData(this.changed());
      this.filter();
    });
  }

  unmount(): void {
    this.turn(false);
    this.live?.stop();
    this.resizer.disconnect();
    window.removeEventListener("wheel", this.elsewhere, true);
    for (const e of ["pointerup", "pointercancel"] as const)
      window.removeEventListener(e, this.released, true);
    for (const e of ["touchend", "touchcancel"] as const)
      window.removeEventListener(e, this.lifted, true);
    const map = this.map;
    this.map = null;
    for (const h of this.heard) h.unsubscribe();
    this.pins.remove();
    this.rings.remove();
    this.round.clear();
    this.box.remove();
    if (map && spare.has(this.o.own)) map.remove();
    else if (map) {
      map.stop();
      // What it asked of this plan is asked of nobody: kept, it would keep the plan.
      map.setTransformConstrain(null);
      map.setMissingStyleImageResolver(null);
      // Its tiles are let go.
      map.setStyle(NOTHING);
      spare.set(this.o.own, { map, canvas: this.canvas });
    }
    const w = window as unknown as { __plan?: PlanMap };
    if (w.__plan === this) delete w.__plan;
  }
}
