// The basemap's names clear of what the page lays over the map (its buttons, the legend, the
// credit, a panel's edge): « Mitry-Mory » showed on both sides of « + » (2026-12-22). MapLibre knows
// nothing of the page's own boxes; it places its names from the top layer down, each clear of those
// before it. So a layer of blank squares above all the names, lined up under those boxes' edges,
// placed before any name. A name wholly inside a box is not seen: its middle is left alone.
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";

export type Box = { left: number; right: number; top: number; bottom: number };

/** What MapLibre reads of a source at each frame to choose its tiles. */
type Held = { tileSize: number; hasTile?: (id: { key: string }) => boolean };

/** A blank square's side, in CSS px. */
export const CELL = 32;
const ID = "label-room";

/** The squares' centres that cover the edges of `boxes`, within `size` (the map's): whole squares
 * from one side to the other, never past it by more than half of one. */
export function edges(boxes: Box[], [width, height]: [number, number]): [number, number][] {
  const out: [number, number][] = [];
  const steps = (from: number, to: number) => {
    const length = to - from;
    if (length <= CELL) return [(from + to) / 2];
    const n = Math.ceil(length / CELL);
    return Array.from({ length: n }, (_, i) => from + CELL / 2 + (i * (length - CELL)) / (n - 1));
  };
  for (const box of boxes) {
    const left = Math.max(0, box.left);
    const right = Math.min(width, box.right);
    const top = Math.max(0, box.top);
    const bottom = Math.min(height, box.bottom);
    if (right <= left || bottom <= top) continue;
    const xs = steps(left, right);
    const ys = steps(top, bottom);
    xs.forEach((x, i) => {
      ys.forEach((y, j) => {
        if (i === 0 || j === 0 || i === xs.length - 1 || j === ys.length - 1) out.push([x, y]);
      });
    });
  }
  return out;
}

/** What to watch of a page's box to know its size: the legend's title line and body, not the legend.
 * WebKit reads a box that unfolds twice in one frame (40 px, then 81), and a second size at the
 * depth of the other boxes watched is an error on the page, « ResizeObserver loop completed with
 * undelivered notifications »; deeper, it is delivered (2026-12-23). */
export function parts(box: Element): Element[] {
  const inner = [...box.querySelectorAll(":scope > :is(.fh, .fb)")];
  return inner.length ? inner : [box];
}

/** Their padding counts: a title line folded has none. */
export const BORDERS: ResizeObserverOptions = { box: "border-box" };

/** Keeps the names of `map` clear of `boxes()`, read again when the map comes to rest and when
 * `watched` change size. While the map moves the squares go with it: a name does not come out from
 * under a button for the time of a gesture. */
export function keepLabelsClear(map: MlMap, boxes: () => Box[], watched: Element[]): void {
  map.addImage(ID, { width: 2, height: 2, data: new Uint8Array(16) }, { pixelRatio: 2 / CELL });
  map.addSource(ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer(
    {
      id: ID,
      type: "symbol",
      source: ID,
      layout: { "icon-image": ID, "icon-allow-overlap": true, "icon-padding": 0 },
    },
    // The camera in focus stays the last layer.
    map.getLayer("camera-selected") ? "camera-selected" : undefined,
  );
  // Every square is in the view at rest, so in its tiles. In a movement those stay, at their own
  // level: MapLibre asked for them all again at each zoom crossed, among the communes' in the one
  // worker (36 tiles from the country to a département, 6 since; 2026-12-22).
  const own = new Set<string>();
  let level = Math.floor(map.getZoom());
  const hold = () => {
    const source = map.getSource(ID) as Held | undefined;
    if (!source) return;
    const moving = map.isMoving();
    source.tileSize = moving ? 512 * 2 ** (Math.floor(map.getZoom()) - level) : 512;
    source.hasTile = ({ key }) => {
      if (!moving) own.add(key);
      return own.has(key);
    };
  };
  map.on("movestart", hold);
  map.on("zoom", hold);
  let last = "";
  const place = () => {
    if (map.isMoving()) return;
    if (Math.floor(map.getZoom()) !== level) own.clear();
    level = Math.floor(map.getZoom());
    hold();
    const canvas = map.getCanvas();
    const cells = edges(boxes(), [canvas.clientWidth, canvas.clientHeight]).map(([x, y]) =>
      map.unproject([x, y]).toArray(),
    );
    const now = JSON.stringify(cells);
    if (now === last) return;
    last = now;
    (map.getSource(ID) as GeoJSONSource | undefined)?.setData({
      type: "Feature",
      properties: {},
      geometry: { type: "MultiPoint", coordinates: cells },
    });
  };
  map.on("moveend", place);
  const sizes = new ResizeObserver(() => requestAnimationFrame(place));
  for (const e of watched.flatMap(parts)) sizes.observe(e, BORDERS);
  place();
}
