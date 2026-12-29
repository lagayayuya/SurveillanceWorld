// Surveillance Go's camera stickers and the map's own marks. The boards' stickers are the punk
// drawings of stickers.ts in the go inks, pixel for pixel (their 184 px images are
// stickerCanvas(kind, inks, "full", 2): the text's ink cut out of the page's ground, the ramp's
// class 3 as the offset shadow, the camera's green in the eye), but the LAPI, which the boards
// draw as its own SVG: a tube over a road, two dashed sight lines. One geometry, two outputs:
//   - stickerSvg(kind, …), an inline <svg> for the views (sheet gauge, list rows, inventory,
//     shape choices), its colours CSS variables (theme/go/map.css), so that it follows the mode;
//   - addGoImages(map, …) (icons.ts, the go theme), the map's images in the mode's colours,
//     under the names the layers ask for.
// The SVG is the canvas drawing recorded (SvgRecorder: the few canvas calls stickers.ts makes,
// written as SVG paths), so that both outputs draw the same shapes.
import type { Map as MlMap } from "maplibre-gl";
import type { Kind } from "../icons";
import {
  BOX,
  type Inks,
  type MarkInks,
  maybeGone,
  mix,
  PAD,
  paintSticker,
  pendingMark,
  type ThemeInks,
  tape,
  type Variant,
  variantInks,
} from "../stickers.ts";

// --- the sticker as SVG ------------------------------------------------------------------

/** One painted shape: an SVG path and how it is painted (colours as given to the drawing). */
export type Shape = {
  d: string;
  fill?: string;
  stroke?: string;
  width?: number;
  cap?: CanvasLineCap;
  join?: CanvasLineJoin;
  dash?: number[];
  alpha?: number;
};

type Matrix = [number, number, number, number, number, number];
const TAU = 2 * Math.PI;
const n = (v: number) => String(Math.round(v * 1000) / 1000);

/** The canvas calls stickers.ts makes, recorded as SVG paths in the drawing's units. Uniform
 * scales and rotations only (a circle stays a circle). */
export class SvgRecorder {
  shapes: Shape[] = [];
  fillStyle: unknown = "#000000";
  strokeStyle: unknown = "#000000";
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  lineJoin: CanvasLineJoin = "miter";
  globalAlpha = 1;
  private m: Matrix = [1, 0, 0, 1, 0, 0];
  private stack: {
    m: Matrix;
    fill: unknown;
    stroke: unknown;
    width: number;
    cap: CanvasLineCap;
    join: CanvasLineJoin;
    alpha: number;
    dash: number[];
  }[] = [];
  private d = "";
  private cur: [number, number] | null = null;
  private start: [number, number] | null = null;
  private pending: [number, number] | null = null;
  private dash: number[] = [];

  private t(x: number, y: number): [number, number] {
    const [a, b, c, d, e, f] = this.m;
    return [a * x + c * y + e, b * x + d * y + f];
  }
  private get unit(): number {
    return Math.hypot(this.m[0], this.m[1]);
  }
  private get turn(): number {
    return Math.atan2(this.m[1], this.m[0]);
  }
  private open(p: [number, number]): void {
    this.d += `M${n(p[0])} ${n(p[1])}`;
    this.cur = this.start = p;
    this.pending = null;
  }
  /** The point a line or an arc starts from: the current one, a subpath started by rect or
   * roundRect, or none (the shape then starts at `p`). */
  private reach(p: [number, number]): void {
    if (this.pending) this.open(this.pending);
    if (this.cur) this.d += `L${n(p[0])} ${n(p[1])}`;
    else this.open(p);
    this.cur = p;
  }

  save(): void {
    this.stack.push({
      m: [...this.m],
      fill: this.fillStyle,
      stroke: this.strokeStyle,
      width: this.lineWidth,
      cap: this.lineCap,
      join: this.lineJoin,
      alpha: this.globalAlpha,
      dash: this.dash,
    });
  }
  restore(): void {
    const s = this.stack.pop();
    if (!s) return;
    this.m = s.m;
    this.fillStyle = s.fill;
    this.strokeStyle = s.stroke;
    this.lineWidth = s.width;
    this.lineCap = s.cap;
    this.lineJoin = s.join;
    this.globalAlpha = s.alpha;
    this.dash = s.dash;
  }
  translate(x: number, y: number): void {
    const [a, b, c, d, e, f] = this.m;
    this.m = [a, b, c, d, e + a * x + c * y, f + b * x + d * y];
  }
  rotate(r: number): void {
    const [a, b, c, d, e, f] = this.m;
    const [cos, sin] = [Math.cos(r), Math.sin(r)];
    this.m = [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, e, f];
  }
  scale(s: number, t = s): void {
    if (s !== t) throw new Error("SvgRecorder: uniform scales only");
    this.m = this.m.map((v, i) => (i < 4 ? v * s : v)) as Matrix;
  }
  setLineDash(d: number[]): void {
    this.dash = d;
  }
  beginPath(): void {
    this.d = "";
    this.cur = this.start = this.pending = null;
  }
  moveTo(x: number, y: number): void {
    this.open(this.t(x, y));
  }
  lineTo(x: number, y: number): void {
    this.reach(this.t(x, y));
  }
  closePath(): void {
    if (!this.cur) return;
    this.d += "Z";
    this.cur = this.start;
  }
  arc(x: number, y: number, r: number, a0: number, a1: number, ccw = false): void {
    let delta = ccw ? a0 - a1 : a1 - a0;
    const full = delta >= TAU;
    if (!full) delta = ((delta % TAU) + TAU) % TAU;
    const at = (a: number) => this.t(x + r * Math.cos(a), y + r * Math.sin(a));
    this.reach(at(a0));
    const R = n(r * this.unit);
    const sweep = ccw ? 0 : 1;
    const arcTo = (a: number, large: number) => {
      const p = at(a);
      this.d += `A${R} ${R} 0 ${large} ${sweep} ${n(p[0])} ${n(p[1])}`;
      this.cur = p;
    };
    const dir = ccw ? -1 : 1;
    if (full) {
      arcTo(a0 + dir * Math.PI, 0);
      arcTo(a0, 0);
    } else if (delta > 0) arcTo(a0 + dir * delta, delta > Math.PI ? 1 : 0);
  }
  rect(x: number, y: number, w: number, h: number): void {
    this.open(this.t(x, y));
    for (const [px, py] of [
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ])
      this.lineTo(px, py);
    this.closePath();
    this.pending = this.t(x, y);
    this.cur = null;
  }
  roundRect(x: number, y: number, w: number, h: number, radius: number): void {
    const r = Math.min(radius, w / 2, h / 2);
    this.open(this.t(x + r, y));
    const corner = (cx: number, cy: number, from: number) =>
      this.arc(cx, cy, r, from, from + Math.PI / 2);
    this.lineTo(x + w - r, y);
    corner(x + w - r, y + r, -Math.PI / 2);
    this.lineTo(x + w, y + h - r);
    corner(x + w - r, y + h - r, 0);
    this.lineTo(x + r, y + h);
    corner(x + r, y + h - r, Math.PI / 2);
    this.lineTo(x, y + r);
    corner(x + r, y + r, Math.PI);
    this.closePath();
    this.pending = this.t(x, y);
    this.cur = null;
  }
  fill(): void {
    if (this.d) this.shapes.push({ d: this.d, fill: String(this.fillStyle), ...this.alpha() });
  }
  stroke(): void {
    if (!this.d) return;
    this.shapes.push({
      d: this.d,
      stroke: String(this.strokeStyle),
      width: Math.round(this.lineWidth * this.unit * 1000) / 1000,
      cap: this.lineCap,
      join: this.lineJoin,
      ...(this.dash.length ? { dash: this.dash.map((v) => v * this.unit) } : {}),
      ...this.alpha(),
    });
  }
  fillRect(x: number, y: number, w: number, h: number): void {
    const keep = this.d;
    const [cur, start, pending] = [this.cur, this.start, this.pending];
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
    this.d = keep;
    [this.cur, this.start, this.pending] = [cur, start, pending];
  }
  private alpha(): { alpha?: number } {
    return this.globalAlpha < 1 ? { alpha: this.globalAlpha } : {};
  }
  /** The rotation in force (degrees), for a check in the tests. */
  get degrees(): number {
    return (this.turn * 180) / Math.PI;
  }
}

/** The SVG stickers' inks: the map's own names (theme/go/map.css), so that a sticker drawn in
 * a view follows the mode as the map does. The only colours a sticker carries. */
export const SVG_INKS: Inks = {
  body: "var(--map-picto)",
  outline: "var(--map-halo)",
  shadow: "var(--map-ramp-3)",
  iris: "var(--map-field)",
  eye: "var(--map-eye)",
  pupil: "var(--map-pupil)",
};
/** A camera verified gone (the sheet of one, a list): the grey body, no green, crossed eyes;
 * its shadow toward the ground as stickers.ts variantInks makes it. */
const SVG_GONE: Inks = {
  ...SVG_INKS,
  body: "var(--map-gone)",
  shadow: "color-mix(in srgb, var(--map-ramp-3) 40%, var(--map-halo))",
  iris: "var(--map-eye)",
};

/** The LAPI as the boards draw it (their « gs lapi » SVG, 100 units): a road seen at an angle
 * (the text's ink edged with the ground, its lanes dashed in the ground, its offset shadow a
 * checker of the ramp's class 3), two dashed sight lines in the camera's green, and the tube's
 * sticker over it at 58 units. `shadow` paints the road's shadow (a pattern's name in SVG, a
 * canvas pattern on the map). */
const LAPI_ROAD: [number, number][] = [
  [-2, 70],
  [102, 58],
  [102, 78],
  [-2, 92],
];
type LapiInks = Inks & { sight: string; roadShadow: unknown };
function paintLapi(c: CanvasLike, ink: LapiInks, variant: Variant): void {
  const road = () => {
    c.beginPath();
    for (const [i, [x, y]] of LAPI_ROAD.entries()) {
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  };
  c.beginPath();
  c.moveTo(50, 30);
  c.lineTo(30, 67);
  c.moveTo(50, 30);
  c.lineTo(84, 61);
  c.strokeStyle = ink.sight;
  c.lineWidth = 2.2;
  c.lineCap = "butt";
  c.setLineDash([3, 3]);
  c.stroke();
  c.setLineDash([]);
  c.save();
  c.translate(4, 4);
  road();
  c.fillStyle = ink.roadShadow;
  c.fill();
  c.restore();
  road();
  c.fillStyle = ink.body;
  c.fill();
  c.lineWidth = 3;
  c.lineJoin = "round";
  c.strokeStyle = ink.outline;
  c.stroke();
  c.beginPath();
  for (const [x0, y0, x1, y1] of [
    [4, 80, 18, 78],
    [30, 77, 44, 75],
    [56, 74, 70, 72],
    [82, 71, 96, 69],
  ]) {
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
  }
  c.lineCap = "butt";
  c.stroke();
  // The tube's sticker, its box (BOX units) drawn 58 units wide at the corner.
  c.save();
  c.scale(58 / BOX, 58 / BOX);
  c.translate(PAD, PAD);
  paintSticker(c as unknown as CanvasRenderingContext2D, "fixed", ink, variant);
  c.restore();
}
/** The LAPI drawing's box: 100 units, as the boards' viewBox (their stickers' 92). */
const LAPI_BOX = 100;

type CanvasLike = Pick<
  CanvasRenderingContext2D,
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "closePath"
  | "fill"
  | "stroke"
  | "save"
  | "restore"
  | "translate"
  | "setLineDash"
> & {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  scale(s: number, t: number): void;
};

/** A sticker's shapes in its box's units (BOX, 92; the LAPI's 100), from the drawing of the
 * map: what stickerSvg writes, and what the tests read. */
export function stickerShapes(
  kind: Kind,
  variant: "full" | "gone" = "full",
): { box: number; shapes: Shape[] } {
  const r = new SvgRecorder();
  const ink = variant === "gone" ? SVG_GONE : SVG_INKS;
  if (kind === "alpr") {
    paintLapi(
      r,
      {
        ...ink,
        sight: variant === "gone" ? ink.iris : "var(--map-field)",
        roadShadow: "url(#go-lapi-shadow)",
      },
      variant,
    );
    return { box: LAPI_BOX, shapes: r.shapes };
  }
  r.translate(PAD, PAD);
  paintSticker(r as unknown as CanvasRenderingContext2D, kind, ink, variant);
  return { box: BOX, shapes: r.shapes };
}

/** The sticker's size in the sheet's gauge, above its « n / 6 »: the LAPI's drawing (its road
 * under it) fills its box where the others leave its margins. */
export const gaugeSticker = (kind: string): number => (kind === "alpr" ? 90 : 116);

const SVG_NS = "http://www.w3.org/2000/svg";
let lapiIds = 0;

export type StickerOptions = {
  /** Its width and height in CSS px (the boards: 116 the sheet's gauge, 54 / 44 the map,
   * 42 the inventory, 40 / 34 the filters' shapes, 36 the add's shape choice, 34 the nearby
   * cameras, 28 the search's rows). */
  size: number;
  /** A camera verified gone: grey, its eyes crossed. */
  variant?: "full" | "gone";
  /** Alone in a frame (« à faire ici », the nearby cameras, the plan's pins): the drawing in
   * the middle of its box. The map's drawing keeps its place (its foot is the camera's point),
   * high in the box for a dome, which hangs from a ceiling. */
  framed?: boolean;
};

/** How far each drawing, its shadow with it, stands from the middle of its box, in the box's
 * units (measured by the browser; bench/smoke-pose.mjs holds the framed ones centred). */
const OFF_CENTRE: Partial<Record<Kind, [number, number]>> = {
  dome: [1.5, -4.5],
  fixed: [0, -2.9],
  ptz: [1.5, -1],
  unknown: [1.3, 1.8],
  panorama: [1.5, 1.5],
  multidome: [1.5, -7.8],
  alpr: [1.3, 3.6],
  doorbell: [1.5, 1.5],
};

/** A camera's sticker as an inline SVG element, decorative (aria-hidden: its sense is said in
 * text, regles §8), its colours the map's tokens through the CSSOM (no style attribute). */
export function stickerSvg(
  kind: Kind,
  { size, variant = "full", framed = false }: StickerOptions,
): SVGSVGElement {
  const { box, shapes } = stickerShapes(kind, variant);
  const svg = document.createElementNS(SVG_NS, "svg");
  const [dx, dy] = (framed && OFF_CENTRE[kind]) || [0, 0];
  svg.setAttribute("viewBox", `${dx} ${dy} ${box} ${box}`);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("overflow", "visible");
  svg.dataset.go = `sticker.${kind}`;
  let patternId = "";
  if (kind === "alpr") {
    // The road's shadow: 1.5-unit squares in a checker, as the boards' « lp40 » pattern.
    patternId = `go-lapi-shadow-${++lapiIds}`;
    const defs = document.createElementNS(SVG_NS, "defs");
    const pattern = document.createElementNS(SVG_NS, "pattern");
    pattern.setAttribute("id", patternId);
    for (const [k, v] of [
      ["width", "3"],
      ["height", "3"],
      ["patternUnits", "userSpaceOnUse"],
    ])
      pattern.setAttribute(k, v);
    for (const [x, y] of [
      [0, 0],
      [1.5, 1.5],
    ]) {
      const sq = document.createElementNS(SVG_NS, "rect");
      for (const [k, v] of [
        ["x", x],
        ["y", y],
        ["width", 1.5],
        ["height", 1.5],
      ])
        sq.setAttribute(String(k), String(v));
      sq.style.setProperty("fill", "var(--map-ramp-3)");
      pattern.append(sq);
    }
    defs.append(pattern);
    svg.append(defs);
  }
  for (const s of shapes) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", s.d);
    const fill = s.fill?.replace("url(#go-lapi-shadow)", `url(#${patternId})`);
    path.style.setProperty("fill", fill ?? "none");
    if (s.stroke) {
      path.style.setProperty("stroke", s.stroke);
      path.style.setProperty("stroke-width", String(s.width));
      path.style.setProperty("stroke-linecap", s.cap ?? "butt");
      path.style.setProperty("stroke-linejoin", s.join ?? "miter");
      if (s.dash) path.style.setProperty("stroke-dasharray", s.dash.join(" "));
    }
    if (s.alpha !== undefined) path.style.setProperty("opacity", String(s.alpha));
    svg.append(path);
  }
  return svg;
}

// --- the map's images (icons.ts registers them under the layers' names) ----------------------

/** The go map's inks, read by icons.ts from the tokens (theme/go/map.css) in the mode in force. */
export type GoInks = {
  /** The sticker's (stickers.ts themeInks: --map-picto, --map-halo, the shadow, --map-field). */
  sticker: ThemeInks;
  /** The punk marks' (maybe gone, tape, pending), in go's names. */
  marks: MarkInks & { ink: string };
  /** The page's ground, the camera's green, the identify level's dots (--map-zone-ink), the
   * other fields' (--map-field-dim-line), the « 0 » hatching's line and ground, the tag's
   * ground and text, fuchsia (the selected camera's frame). */
  bg: string;
  cam: string;
  zoneInk: string;
  dim: string;
  hatchLine: string;
  hatchGround: string;
  tag: string;
  tagInk: string;
  action: string;
};

/** The boards' sizes on the map, in CSS px: a camera's sticker 44, the selected one's 54 in
 * its fuchsia frame of 62 (the frame's corners 14 px long, 3 px thick: .mk7.sel). */
export const MAP_STICKER = 44;
export const MAP_SELECTED = 54;
export const MAP_FRAME = 62;
const FRAME_ARM = 14;
const FRAME_LINE = 3;
/** The other cameras while one is open: the boards' `.dim7 .mk7.o`, 0.45 opaque. */
const DIM_OPACITY = 0.45;
/** Device pixels a CSS pixel for the map's images (a phone's 3, as stickers.ts MAP_SCALE). */
const MAP_RATIO = 3;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = Math.round(w);
  el.height = Math.round(h);
  const c = el.getContext("2d");
  if (!c) throw new Error("no 2d context");
  return [el, c];
}
const pixels = (el: HTMLCanvasElement) =>
  (el.getContext("2d") as CanvasRenderingContext2D).getImageData(0, 0, el.width, el.height);

/** The go variants' inks: the board's full sticker; dimmed, every ink 0.45 over the ground
 * (`.dim7 .mk7.o`); verified gone and a proposal's ghost as punk's (stickers.ts variantInks). */
export function goVariantInks(t: ThemeInks, variant: Variant): Inks {
  if (variant !== "dim") return variantInks(t, variant);
  const toward = (c: string) => mix(c, t.outline, 1 - DIM_OPACITY);
  return {
    body: toward(t.body),
    outline: t.outline,
    shadow: toward(t.shadow),
    iris: toward(t.iris),
    eye: toward(t.eye),
    pupil: toward(t.pupil),
  };
}

/** One sticker on a canvas `css` CSS px wide (its BOX, or the LAPI's 100 units), at `ratio`
 * device pixels a CSS pixel; `frame`: the selected camera's fuchsia corners around it, the
 * canvas then MAP_FRAME wide. */
export function goStickerCanvas(
  kind: Kind,
  ink: Inks,
  variant: Variant,
  css: number,
  ratio: number,
  frame?: string,
  tapeInk?: string,
): HTMLCanvasElement {
  const side = frame ? MAP_FRAME : css;
  const [el, c] = canvas(side * ratio, side * ratio);
  c.scale(ratio, ratio);
  c.save();
  c.translate((side - css) / 2, (side - css) / 2);
  if (kind === "alpr") {
    const [p, pc] = canvas(3 * ratio, 3 * ratio);
    pc.fillStyle = ink.shadow;
    pc.fillRect(0, 0, 1.5 * ratio, 1.5 * ratio);
    pc.fillRect(1.5 * ratio, 1.5 * ratio, 1.5 * ratio, 1.5 * ratio);
    c.scale(css / LAPI_BOX, css / LAPI_BOX);
    const pattern = c.createPattern(p, "repeat");
    pattern?.setTransform(new DOMMatrix().scale(1 / ratio / (css / LAPI_BOX)));
    paintLapi(
      c as unknown as CanvasLike,
      { ...ink, sight: variant === "gone" ? ink.eye : ink.iris, roadShadow: pattern },
      variant,
    );
  } else {
    c.scale(css / BOX, css / BOX);
    c.translate(PAD, PAD);
    paintSticker(c, kind, ink, variant, tapeInk);
  }
  c.restore();
  if (frame) {
    c.strokeStyle = frame;
    c.lineWidth = FRAME_LINE;
    c.lineCap = "butt";
    const [a, b] = [FRAME_LINE / 2, side - FRAME_LINE / 2];
    c.beginPath();
    for (const [x, y, dx, dy] of [
      [a, a, 1, 1],
      [b, a, -1, 1],
      [a, b, 1, -1],
      [b, b, -1, -1],
    ]) {
      c.moveTo(x, y + dy * (FRAME_ARM - a));
      c.lineTo(x, y);
      c.lineTo(x + dx * (FRAME_ARM - a), y);
    }
    c.stroke();
  }
  return el;
}

/** The fields' tile in CSS px, a power of two as the style specification asks of a pattern:
 * 8 for reconnaît and identifie, 16 for détecte and the other fields (the boards' 7, 5 and
 * 10 px, détecte's density kept: a dot every 8 px, as their 10 px tile's two). */
export const GO_FIELD_TILE = 8;
const SPARSE_TILE = 16;
/** Each level's dots in one tile, [x, y, radius, opacity] in CSS px: the boards' z1 (dots on
 * a diagonal lattice, one in two at 0.6), z2 (two a tile, larger), z3 (one every 4 px, the
 * zone's ink). */
const GO_FIELD_DOTS: Record<1 | 2 | 3, [number, number, number, number][]> = {
  1: [
    [2, 2, 1.4, 1],
    [10, 10, 1.4, 1],
    [10, 2, 1.4, 0.6],
    [2, 10, 1.4, 0.6],
  ],
  2: [
    [2, 2, 1.6, 1],
    [6, 6, 1.6, 1],
  ],
  3: [
    [2, 2, 1.5, 1],
    [6, 2, 1.5, 1],
    [2, 6, 1.5, 1],
    [6, 6, 1.5, 1],
  ],
};
const tileOf = (lv: 1 | 2 | 3) => (lv === 1 ? SPARSE_TILE : GO_FIELD_TILE);

function dots(
  c: CanvasRenderingContext2D,
  ratio: number,
  list: [number, number, number, number][],
  colour: string,
) {
  for (const [x, y, r, a] of list) {
    c.globalAlpha = a;
    c.beginPath();
    c.arc(x * ratio, y * ratio, r * ratio, 0, TAU);
    c.fillStyle = colour;
    c.fill();
  }
  c.globalAlpha = 1;
}

/** A level's pattern: its ground (opaque: the boards' --cam at 0.10, 0.28, 0.55 over the
 * ground, --map-field-1…3) and its dots; `flat` (the light map), its ground alone: the outlines,
 * dotted, dashed and solid, tell the levels apart (layers.ts FIELD_DASH). */
export function goFieldPattern(ratio: number, g: GoInks, lv: 1 | 2 | 3, flat = false): ImageData {
  const [el, c] = canvas(tileOf(lv) * ratio, tileOf(lv) * ratio);
  c.fillStyle = g.marks.fields[lv - 1];
  c.fillRect(0, 0, el.width, el.height);
  if (!flat) dots(c, ratio, GO_FIELD_DOTS[lv], lv === 3 ? g.zoneInk : g.cam);
  return pixels(el);
}

/** The other fields while a camera is open: the boards' `dim` pattern, dots of
 * --map-field-dim-line on the ground, as sparse as détecte's. */
export function goDimFieldPattern(ratio: number, g: GoInks, flat = false): ImageData {
  const [el, c] = canvas(SPARSE_TILE * ratio, SPARSE_TILE * ratio);
  c.fillStyle = g.bg;
  c.fillRect(0, 0, el.width, el.height);
  if (flat) return pixels(el);
  dots(
    c,
    ratio,
    [
      [2, 2, 1.3, 1],
      [10, 10, 1.3, 1],
      [10, 2, 1.3, 1],
      [2, 10, 1.3, 1],
    ],
    g.dim,
  );
  return pixels(el);
}

/** « 0 »: the boards' hatching (`hatch0`: its ground, a 1.6 px line at 45°), opaque, on an
 * 8 px tile (their 7). */
export function goHatch(ratio: number, g: GoInks, flat = false): ImageData {
  const s = GO_FIELD_TILE * ratio;
  const [el, c] = canvas(s, s);
  c.fillStyle = g.hatchGround;
  c.fillRect(0, 0, s, s);
  if (flat) return pixels(el);
  c.strokeStyle = g.hatchLine;
  c.lineWidth = 1.6 * ratio;
  c.beginPath();
  for (const k of [-1, 0, 1]) {
    c.moveTo(k * s, s);
    c.lineTo(k * s + s, 0);
  }
  c.stroke();
  return pixels(el);
}

/** The boards' reach tag (`.ztag`: « IDENTIFIE 6 M »): VT323 15 px in capitals, 0.06 em apart,
 * the level in the text's ink and the metres in the camera's green, on the field's ground
 * edged 1 px in green, padded 3 / 7 / 2 px. `text` is « level|metres » (layers.ts). */
export function goTag(ratio: number, g: GoInks, text: string, font: string): ImageData {
  const [word, metres] = text.split("|");
  const parts: [string, string][] = [
    [`${word.toLocaleUpperCase("fr")} `, g.tagInk],
    [(metres ?? "").toLocaleUpperCase("fr"), g.cam],
  ];
  const probe = canvas(1, 1)[1];
  probe.font = font;
  const spacing = 0.06 * 15;
  const chars = parts.flatMap(([s, colour]) => [...s].map((ch) => [ch, colour] as const));
  const widths = chars.map(([ch]) => probe.measureText(ch).width + spacing);
  const textW = widths.reduce((a, b) => a + b, 0) - spacing;
  const [padX, top, bottom, line, border] = [7, 3, 2, 16.5, 1];
  const w = Math.ceil(textW + 2 * padX + 2 * border);
  const h = Math.ceil(top + line + bottom + 2 * border);
  const [el, c] = canvas(w * ratio, h * ratio);
  c.scale(ratio, ratio);
  c.fillStyle = g.cam;
  c.fillRect(0, 0, w, h);
  c.fillStyle = g.tag;
  c.fillRect(border, border, w - 2 * border, h - 2 * border);
  c.font = font;
  c.textBaseline = "middle";
  let x = border + padX;
  for (const [i, [ch, colour]] of chars.entries()) {
    c.fillStyle = colour;
    c.fillText(ch, x, border + top + line / 2 + 0.5);
    x += widths[i];
  }
  return pixels(el);
}
export const GO_TAG_FONT = '400 15px VT323, "JetBrains Mono", monospace';

/** What the go map's images need from the page (icons.ts): the names the layers ask for. */
export type GoWiring = {
  kinds: readonly Kind[];
  inks: () => GoInks;
  name: (kind: Kind, state: "full" | "dim" | "gone", big?: boolean) => string;
  ghost: (kind: Kind) => string;
  /** The light map (lite.ts): no pattern. */
  flat?: boolean;
  markNames: Record<"maybeGone" | "tape" | "pending" | "fieldDim" | "hatchNone", string> & {
    fields: [string, string, string];
  };
};

/** The « 0 » hatching of layers.ts « near-none ». */
const HATCH_NEAR = "hatch-near";

/** Every image of the go map, added or drawn again in the mode's colours (main.ts restyle):
 * the stickers at the boards' sizes (44 px; the selected camera's 54 px in its frame), the
 * fields' patterns, the « 0 » hatching, and punk's marks in go's inks. */
export function addGoImages(map: MlMap, w: GoWiring): void {
  const g = w.inks();
  // A sticker, drawn again in place on a change of mode; replaced when its size differs (punk's image
  // of the same name, the page having changed its design).
  const image = (name: string, data: ImageData, pixelRatio: number) => {
    const old = map.hasImage(name) ? map.getImage(name) : null;
    if (old && old.data.width === data.width && old.data.height === data.height)
      map.updateImage(name, data);
    else {
      if (old) map.removeImage(name);
      map.addImage(name, data, { pixelRatio });
    }
  };
  // A pattern is taken away and put back, for the tiles that have it to be read again: MapLibre
  // draws an image changed in place over the one a tile holds, but not over the edge it keeps
  // round a pattern, where the colours before stayed as a line at each of its repeats.
  const pattern = (name: string, data: ImageData, pixelRatio: number) => {
    if (map.hasImage(name)) map.removeImage(name);
    map.addImage(name, data, { pixelRatio });
  };
  const sticker = (name: string, el: HTMLCanvasElement) => image(name, pixels(el), MAP_RATIO);
  for (const kind of w.kinds) {
    for (const state of ["full", "dim", "gone"] as const)
      sticker(
        w.name(kind, state),
        goStickerCanvas(kind, goVariantInks(g.sticker, state), state, MAP_STICKER, MAP_RATIO),
      );
    for (const state of ["full", "gone"] as const)
      sticker(
        w.name(kind, state, true),
        goStickerCanvas(
          kind,
          goVariantInks(g.sticker, state),
          state,
          MAP_SELECTED,
          MAP_RATIO,
          g.action,
        ),
      );
    sticker(
      w.ghost(kind),
      goStickerCanvas(
        kind,
        goVariantInks(g.sticker, "ghost"),
        "ghost",
        MAP_STICKER,
        MAP_RATIO,
        undefined,
        g.marks.tape,
      ),
    );
  }
  const n = w.markNames;
  image(n.maybeGone, maybeGone(MAP_RATIO, g.marks), MAP_RATIO);
  image(n.tape, tape(MAP_RATIO, g.marks), MAP_RATIO);
  image(n.pending, pendingMark(MAP_RATIO, g.marks, g.marks.ink), MAP_RATIO);
  // The patterns at 4 device pixels a CSS pixel: an 8 px tile is 32 px, a power of two.
  const FIELD_RATIO = 4;
  for (const lv of [1, 2, 3] as const)
    pattern(n.fields[lv - 1], goFieldPattern(FIELD_RATIO, g, lv, w.flat), FIELD_RATIO);
  pattern(n.fieldDim, goDimFieldPattern(FIELD_RATIO, g, w.flat), FIELD_RATIO);
  pattern(n.hatchNone, goHatch(FIELD_RATIO, g, w.flat), FIELD_RATIO);
  // The same for « admin-near », which draws its patterns larger (layers.ts NEAR_SCALE).
  pattern(HATCH_NEAR, goHatch(FIELD_RATIO, g, w.flat), FIELD_RATIO * 4);
}
