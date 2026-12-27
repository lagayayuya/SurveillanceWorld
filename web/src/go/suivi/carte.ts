// The map at the top of a sheet of the suivi (boards V-Suivi-*, .mp9): the public map's own
// tiles, streets, buildings and stickers, still (« ouvrir sur la carte » moves about), and over
// them what the line is about — each camera at its point, what it films before and after, or
// the two answers side by side. A field is told by its pattern, never by its colour alone:
// dots, hatching, a second hatching, a grid; what was there before is a grey dashed outline.
// One map for the page, created with it and drawn again for each line: a scene asked for a
// line since left is not drawn (`draw` counts them).
import { type GeoJSONSource, LngLat, LngLatBounds, Map as MlMap } from "maplibre-gl";
import { basemap, basemapLayers } from "../../basemap";
import { t } from "../../i18n";
import type { Kind } from "../../icons";
import { token } from "../../theme";
import { stickerSvg } from "../stickers.ts";
import { levelOf, rings, shown } from "./field.ts";
import {
  type Box,
  distance,
  type Mark,
  type Rings,
  STICKER,
  spread,
  tagPlace,
  type XY,
} from "./place.ts";

export type At = [number, number];
export type Bands = GeoJSON.FeatureCollection | null;
/** before: the grey dashed outline; 1 to 4: dots, hatching, the other hatching, a grid. */
export type Look = 0 | 1 | 2 | 3 | 4;
export type Pin = {
  at: At;
  kind: string;
  /** Read aloud: the camera's name, its letter before it. */
  label: string;
  letter?: string;
  /** sel: in its four corners; far: another camera, or where this one stood; gone: in its
   * corners, grey, deleted. */
  look?: "sel" | "far" | "gone";
};
export type Scene = {
  key: string;
  /** What the map shows, read aloud. */
  say: string;
  fields: { bands: Bands; look: Look; tag?: string }[];
  pins: Pin[];
  /** A distance: a dashed line between two pins, its metres on it. */
  gap?: { from: At; to: At; text: string };
  /** An account's cameras: on the map, confirmed by someone else, undone. */
  dots?: { at: At; state: "on" | "ok" | "off" }[];
};

/** Zooms by quarters: a pattern's image is made for each, so that its dots keep their size. */
const QUARTERS = [0, 1, 2, 3];
const TILE = 10;
const RATIO = 2;
const LINE = 2.2;
const CLOSEST = 19.5;

function pattern(look: 1 | 2 | 3 | 4, colour: string): ImageData {
  const c = document.createElement("canvas");
  c.width = c.height = TILE * RATIO;
  const g = c.getContext("2d") as CanvasRenderingContext2D;
  g.scale(RATIO, RATIO);
  g.fillStyle = g.strokeStyle = colour;
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  if (look === 1)
    for (const [x, y] of [
      [2.5, 2.5],
      [7.5, 7.5],
    ]) {
      g.beginPath();
      g.arc(x, y, 1.75, 0, 7);
      g.fill();
    }
  else if (look === 4) {
    g.lineWidth = 1.4;
    line(0, 5, TILE, 5);
    line(5, 0, 5, TILE);
  } else {
    g.lineWidth = 1.6;
    // Drawn past the tile's edges, so that a line goes on in the next one.
    for (const k of [-1, 0, 1])
      if (look === 2) line(k * TILE - 1, TILE + 1, (k + 1) * TILE + 1, -1);
      else line(k * TILE - 1, -1, (k + 1) * TILE + 1, TILE + 1);
  }
  return g.getImageData(0, 0, c.width, c.height);
}

const el = (tag: string, cls: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
};
/** A path in pixels of the frame, over the map. */
function path(cls: string, d: string): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", d);
  svg.append(p);
  return svg;
}
const put = (e: HTMLElement, at: XY): HTMLElement => {
  e.style.left = `${at.x.toFixed(1)}px`;
  e.style.top = `${at.y.toFixed(1)}px`;
  return e;
};

export class SheetMap {
  /** The map and its marks, moved into the sheet that is open. */
  readonly box = el("div", "mk9");
  private canvas = el("div", "mc9");
  private marks = el("div", "ms9");
  private map: MlMap | null = null;
  private ready: Promise<void> | null = null;
  private scene: Scene | null = null;
  private asked = 0;
  private quarter = -1;

  constructor() {
    this.canvas.setAttribute("aria-hidden", "true");
    // The tiles are OpenStreetMap's: said where they are shown (ODbL).
    const credit = el("span", "osm9");
    credit.textContent = "© OpenStreetMap";
    this.box.append(this.canvas, this.marks, credit);
    this.box.dataset.go = "suivi.map-box";
  }

  /** Into `host`, the frame of the open sheet; the map is made the first time. */
  mount(host: Element): void {
    if (this.box.parentElement === host) return;
    host.replaceChildren(this.box);
    if (!this.ready) this.create();
    else this.map?.resize();
  }

  private create(): void {
    const base = window.location.origin;
    const theme = basemap();
    const css = getComputedStyle(document.documentElement);
    const [cam, grey, bg] = ["cam", "text-2", "bg"].map((n) => token(css, n));
    const layers = basemapLayers(theme);
    const labels = layers.filter((l) => l.type === "symbol");
    const over = layers.filter((l) => l.id.startsWith("buildings"));
    const ground = layers.filter((l) => l.type !== "symbol" && !over.includes(l));
    let map: MlMap;
    try {
      map = new MlMap({
        container: this.canvas,
        // Still: the arrow keys and the finger belong to the page.
        interactive: false,
        center: [2.35, 48.86],
        zoom: 17,
        maxZoom: 21,
        fadeDuration: 0,
        attributionControl: false,
        style: {
          version: 8,
          glyphs: `${base}/basemap/fonts/{fontstack}/{range}.pbf`,
          sprite: `${base}/basemap/sprites/${theme.sprite}`,
          sources: {
            protomaps: { type: "vector", url: `pmtiles://${base}/basemap/basemap.pmtiles` },
            field: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
            dots: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
          },
          layers: [
            ...ground,
            {
              id: "field-fill",
              type: "fill",
              source: "field",
              filter: [">", ["get", "look"], 0],
              paint: { "fill-pattern": ["get", "image"], "fill-antialias": false },
            },
            ...([1, 2, 0] as const).flatMap((kind) => [
              // What was, over what is: its dashes on a ground of their own, or dots drown them.
              ...(kind
                ? []
                : [
                    {
                      id: "field-under",
                      type: "line" as const,
                      source: "field",
                      filter: ["==", ["get", "look"], 0] as never,
                      paint: { "line-color": bg, "line-width": LINE + 3 },
                    },
                  ]),
              {
                id: `field-line-${kind}`,
                type: "line" as const,
                source: "field",
                // before, dots, and the solid edge of the others
                filter: ["==", ["min", ["get", "look"], 2], kind] as never,
                layout: { "line-cap": kind === 1 ? ("round" as const) : ("butt" as const) },
                paint: { "line-color": kind ? cam : grey, "line-width": LINE },
              },
            ]),
            ...over,
            ...labels,
            {
              id: "dots-off",
              type: "circle",
              source: "dots",
              filter: ["==", ["get", "state"], "off"],
              paint: {
                "circle-radius": 3,
                "circle-color": bg,
                "circle-stroke-width": 1.5,
                "circle-stroke-color": grey,
              },
            },
            {
              id: "dots-on",
              type: "circle",
              source: "dots",
              filter: ["==", ["get", "state"], "on"],
              paint: {
                "circle-radius": 6,
                "circle-color": cam,
                "circle-stroke-width": 2,
                "circle-stroke-color": bg,
              },
            },
            {
              id: "dots-ok",
              type: "circle",
              source: "dots",
              filter: ["==", ["get", "state"], "ok"],
              paint: {
                "circle-radius": 6,
                "circle-color": bg,
                "circle-stroke-width": 3,
                "circle-stroke-color": cam,
              },
            },
          ],
        },
      });
    } catch {
      // No WebGL: the sheet stays, its words say everything the map does.
      this.box.replaceChildren(el("p", "mn9"));
      (this.box.firstChild as HTMLElement).textContent = t("go.suivi.map.none");
      this.ready = Promise.reject(new Error("no map"));
      this.ready.catch(() => {});
      return;
    }
    // An image a basemap layer names and only the map's page adds: an empty one here.
    map.setMissingStyleImageResolver((id: string) => {
      if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    this.map = map;
    this.ready = new Promise((ok) => {
      map.once("style.load", () => {
        for (const look of [1, 2, 3, 4] as const)
          for (const q of QUARTERS)
            map.addImage(`f${look}-${q}`, pattern(look, cam), {
              pixelRatio: RATIO * 2 ** (q / 4),
            });
        ok();
      });
    });
    new ResizeObserver(() => {
      map.resize();
      if (this.scene) this.lay(this.scene);
    }).observe(this.canvas);
    // The benches read what the map draws.
    (window as unknown as { __suiviMap: MlMap }).__suiviMap = map;
  }

  /** Nothing drawn: the line's sheet is on its way. What was asked before is not drawn. */
  clear(): void {
    this.asked++;
    this.scene = null;
    this.marks.replaceChildren();
    delete this.box.dataset.drawn;
    delete this.box.dataset.field;
    this.box.classList.add("wait");
  }

  /** The line's scene, framed. */
  async draw(scene: Scene): Promise<void> {
    const ask = ++this.asked;
    this.scene = scene;
    delete this.box.dataset.drawn;
    delete this.box.dataset.field;
    this.marks.setAttribute("role", "group");
    this.marks.setAttribute("aria-label", scene.say);
    try {
      await this.ready;
    } catch {
      return;
    }
    const map = this.map;
    if (!map || ask !== this.asked) return;
    this.box.classList.remove("wait");
    this.lay(scene);
    const told = () => {
      if (ask !== this.asked) return map.off("render", told);
      if (this.box.dataset.field !== scene.key && map.isSourceLoaded("field"))
        this.box.dataset.field = scene.key;
    };
    map.on("render", told);
    map.once("idle", () => {
      map.off("render", told);
      if (ask !== this.asked) return;
      this.box.dataset.field = scene.key;
      this.box.dataset.drawn = scene.key;
    });
    map.triggerRepaint();
  }

  /** The frame around everything the scene shows, then each mark at its place in it. */
  private lay(scene: Scene): void {
    const map = this.map as MlMap;
    const size = map.getContainer();
    const [w, h] = [size.clientWidth, size.clientHeight];
    if (!w || !h) return;
    const bounds = new LngLatBounds();
    const level = levelOf(scene.fields.map((f) => f.bands));
    for (const p of scene.pins) bounds.extend(p.at);
    for (const d of scene.dots ?? []) bounds.extend(d.at);
    if (scene.gap) bounds.extend(scene.gap.from).extend(scene.gap.to);
    for (const f of scene.fields)
      for (const s of shown(f.bands, level))
        for (const r of rings(s.geometry)) for (const p of r) bounds.extend(p as At);
    if (bounds.isEmpty()) return;
    const frame = (top: number) => {
      const padding = scene.dots ? 22 : { top, bottom: 26, left: 40, right: 40 };
      const cam = map.cameraForBounds(bounds, { padding, maxZoom: scene.dots ? 17.5 : CLOSEST });
      const zoom = Math.floor((cam?.zoom ?? 16) * 4) / 4;
      map.jumpTo({ center: cam?.center ?? bounds.getCenter(), zoom });
      return zoom;
    };
    let zoom = frame(30);
    // A camera under « ouvrir sur la carte → », in the corner: all of it lower.
    const link = this.link();
    const hidden = scene.pins.some((p) => {
      const at = map.project(new LngLat(p.at[0], p.at[1]));
      return at.x > w - link.w - STICKER / 2 && at.y < link.h + STICKER / 2;
    });
    if (hidden && link.w) zoom = frame(link.h + STICKER / 2 + 4);
    this.fields(scene, Math.round((zoom - Math.floor(zoom)) * 4));
    (map.getSource("dots") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: (scene.dots ?? []).map((d) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: d.at },
        properties: { state: d.state },
      })),
    });
    this.place(scene, { x: 0, y: 0, w, h });
  }

  private fields(scene: Scene, quarter: number): void {
    const map = this.map as MlMap;
    if (quarter !== this.quarter) {
      this.quarter = quarter;
      // MapLibre draws a dash for the whole zoom and stretches it up to the next.
      const f = 2 ** (quarter / 4);
      const dash = (a: number, b: number) => [a / f, b / f];
      map.setPaintProperty("field-line-0", "line-dasharray", dash(3, 2.4));
      map.setPaintProperty("field-line-1", "line-dasharray", dash(0, 2.2));
    }
    const level = levelOf(scene.fields.map((f) => f.bands));
    (map.getSource("field") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: scene.fields.flatMap((f) =>
        shown(f.bands, level).map((s) => ({
          type: "Feature" as const,
          geometry: s.geometry,
          properties: { look: f.look, image: `f${f.look}-${quarter}` },
        })),
      ),
    });
  }

  /** « ouvrir sur la carte → », in the frame's corner: its size. */
  private link(): { w: number; h: number } {
    const a = this.box.parentElement?.parentElement?.querySelector<HTMLElement>(".big");
    return { w: a?.offsetWidth ?? 0, h: a?.offsetHeight ?? 0 };
  }

  private place(scene: Scene, frame: Box): void {
    const map = this.map as MlMap;
    const px = (at: GeoJSON.Position): XY => {
      const p = map.project(new LngLat(at[0], at[1]));
      return { x: p.x, y: p.y };
    };
    const out: Element[] = [];
    const link = this.link();
    const corner: Box | undefined = link.w ? { x: frame.w - link.w, y: 0, ...link } : undefined;
    const level = levelOf(scene.fields.map((f) => f.bands));
    const drawn: Rings[] = scene.fields.map((f) =>
      shown(f.bands, level).flatMap((s) => rings(s.geometry).map((r) => r.map(px))),
    );
    const at = scene.pins.map((p) => px(p.at));
    const off = at.map(() => ({ x: 0, y: 0 }));
    if (at.length === 2) [off[0], off[1]] = spread(at[0], at[1], frame, drawn, corner);
    if (scene.gap) {
      const [a, b] = [px(scene.gap.from), px(scene.gap.to)];
      out.push(path("ov9 ds9", `M${a.x} ${a.y}L${b.x} ${b.y}`));
    }
    const taken: Mark[] = [];
    scene.pins.forEach((p, i) => {
      const [o, q] = [at[i], off[i]];
      const moved = q.x !== 0 || q.y !== 0;
      const here = { x: o.x + q.x, y: o.y + q.y };
      if (moved) {
        out.push(path("ov9 ld", `M${o.x} ${o.y}L${here.x} ${here.y}`), put(el("i", "pt"), o));
        taken.push({ at: o, w: 5, h: 5 });
      }
      const pin = put(el("span", `cm ${p.look === "gone" ? "sel gone" : (p.look ?? "")}`), here);
      pin.setAttribute("role", "img");
      pin.setAttribute("aria-label", p.label);
      pin.append(stickerSvg(p.kind as Kind, { size: p.look === "far" ? 40 : 52, framed: true }));
      if (p.letter) {
        const b = el("b", "");
        b.textContent = p.letter;
        pin.append(b);
      }
      out.push(pin);
      taken.push({ at: here, w: STICKER / 2, h: STICKER / 2 });
    });
    if (scene.gap) {
      const [a, b] = [px(scene.gap.from), px(scene.gap.to)];
      // On the middle of the line; beside it when the two stickers leave it no room.
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const free = distance(a, b) > 110;
      const tag = put(
        el("span", "tag9"),
        free ? mid : { x: mid.x, y: Math.min(mid.y + 62, frame.h - 16) },
      );
      tag.textContent = scene.gap.text;
      out.push(tag);
      taken.push({ at: free ? mid : { x: mid.x, y: mid.y + 62 }, w: 32, h: 13 });
    }
    // What was is named last: what is has the better place.
    const named = scene.fields.map((f, i) => ({ f, i })).filter(({ f }) => f.tag);
    named.sort((a, b) => Number(a.f.look === 0) - Number(b.f.look === 0));
    for (const { f, i } of named) {
      const others = drawn.filter((_, j) => j !== i);
      const number = /^\d$/.test(f.tag ?? "");
      const own = number ? { w: 14, h: 14 } : { w: 30, h: 13 };
      const p = tagPlace(drawn[i], frame, others, taken, own, corner, f.look === 0);
      if (!p) continue;
      const tag = put(el("span", `tag9 ${f.look === 0 ? "o" : number ? "n" : ""}`), p);
      tag.textContent = f.tag ?? "";
      out.push(tag);
      taken.push({ at: p, ...own });
    }
    this.marks.replaceChildren(...out);
  }
}
