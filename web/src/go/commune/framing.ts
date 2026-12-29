// An open area's framing: whole in the free part of the map, in its middle, over seven tenths of it so
// that its neighbours show all around, moved a little off the legend and the buttons when they would
// hide its edge. From a neighbour the map glides there, its zoom going one way only. Once per
// opening, and again when the window changes size (a phone turned) as long as nobody has moved the
// map. aside.ts, bench/smoke-pose.mjs.
import type { Map as MlMap, PaddingOptions } from "maplibre-gl";
import { BORDERS, parts } from "../../labelroom.ts";
import { DETAIL_MIN } from "../../layers.ts";
import { still as atOnce } from "../../motion.ts";
import { aside, type Box, risen } from "./aside.ts";

type Bounds = [number, number, number, number];
/** The smallest communes stop short of the cameras' level. */
const FRAME_MAX = DETAIL_MIN - 0.5;
/** The part of the free width, and of its height, that an area takes at most, its outline included. */
const FRAME_FILL = 0.69;
/** What stands over the map beside the panel and may hide an area's edge; not the box unfolded on
 * demand, which hides what it likes. */
export const OVER =
  "[data-go='shell.legend']:not([data-fold='open']), [data-go='shell.madd'], [data-go='shell.controls']";

const mercator = (lat: number): number =>
  0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);

/** Where the map goes for `bounds` whole in what `padding` leaves; null in no room at all. */
function target(map: MlMap, bounds: Bounds, padding: Required<PaddingOptions>) {
  const [w, s, e, n] = bounds;
  const [wide, high] = [(e - w) / 360, mercator(s) - mercator(n)];
  const origin = map.getContainer().getBoundingClientRect();
  // The free part itself, the padding's own air taken off (12 px under the bar and over the credit).
  const free: Box = {
    left: 0,
    top: padding.top - 12,
    right: origin.width - padding.right + padding.left,
    bottom: origin.height - padding.bottom + 12,
  };
  const [W, H] = [free.right - free.left, free.bottom - free.top];
  if (W <= 0 || H <= 0) return null;
  const fits = Math.log2((FRAME_FILL * Math.min(W / wide, H / high)) / 512);
  const zoom = Math.min(fits, FRAME_MAX);
  const world = 512 * 2 ** zoom;
  const obstacles = [...document.querySelectorAll(OVER)]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({
      left: r.left - origin.left,
      right: r.right - origin.left,
      top: r.top - origin.top,
      bottom: r.bottom - origin.top,
    }))
    .map((o) => risen(o, free.bottom));
  const by = aside(wide * world, high * world, free, obstacles);
  // The middle set by an offset at that very zoom: MapLibre's cameraForBounds holds the padding's
  // offset at the zoom before a limit, and a capped area stood off by the panel's width
  // (2026-12-22; main.ts knows the same trap).
  return {
    // North up: the area as anyone knows it, and the frame is worked out so.
    bearing: 0,
    center: [(w + e) / 2, (s + n) / 2] as [number, number],
    zoom: zoom + Math.log2(by.scale),
    offset: [
      (padding.left - padding.right) / 2 + by.dx,
      (padding.top - padding.bottom) / 2 + by.dy,
    ] as [number, number],
  };
}

/** How far a glide goes, in views of the wider of its two ends: beyond, the map rises and flies. */
const GLIDE_MAX = 1.5;
const GLIDE_MS = [350, 900] as const;
/** The glide's length in ms from the map's present place to `to`: longer for what is further or of
 * another size; null: too far. */
function glide(map: MlMap, to: NonNullable<ReturnType<typeof target>>): number | null {
  const [now, zoom] = [map.getCenter(), map.getZoom()];
  const world = 512 * 2 ** Math.min(zoom, to.zoom);
  const { clientWidth, clientHeight } = map.getContainer();
  const views =
    (world *
      Math.hypot((to.center[0] - now.lng) / 360, mercator(to.center[1]) - mercator(now.lat))) /
    Math.hypot(clientWidth, clientHeight);
  if (views > GLIDE_MAX) return null;
  const [least, most] = GLIDE_MS;
  return Math.min(most, least + 300 * views + 90 * Math.abs(to.zoom - zoom));
}

/** A wheel's last turns, a trackpad's run after the click that opened the area: held off the map
 * while it flies there, and as long as they go on without a pause; two seconds at most. */
const WHEEL_PAUSE = 150;
const WHEEL_MAX = 2000;

/** « Chargement » is up still (loading.ts). */
export const firstLoading = (): boolean => "loading" in document.documentElement.dataset;

/** Frames `bounds` in what `padding` says is free, until the function given back is called.
 * `opened`: the page was opened on this area by its link. `still`: its panel is given back by ✕ or
 * by Back, the map is where it has to be; it is not framed, nor when the window changes size. */
export function framing(
  map: MlMap,
  bounds: Bounds,
  padding: () => Required<PaddingOptions>,
  opened = false,
  still = false,
): () => void {
  const box = map.getContainer();
  let moved = still;
  let since = 0;
  let last = 0;
  let flying = false;
  let aimed: ReturnType<typeof target> = null;
  const go = (to = target(map, bounds, padding()), straight = false) => {
    if (!to) return;
    aimed = to;
    since = last = performance.now();
    flying = true;
    // Under reduced motion (and in the light map) MapLibre's flyTo jumps, and drops the offset; easeTo keeps it.
    if (atOnce()) map.easeTo(to, { framing: true });
    // A page opened on the area by its link: the map goes straight there, behind « Chargement »
    // or, on a slow network, once the areas' frames are read. It flew from Paris, 3.7 s, reading
    // the tiles of all it crossed (2026-12-23).
    else if (straight || firstLoading()) map.easeTo({ ...to, duration: 0 }, { framing: true });
    else {
      // MapLibre's flyTo rises and comes down again, even to the commune beside.
      const duration = glide(map, to);
      if (duration === null) map.flyTo(to, { framing: true });
      else map.easeTo({ ...to, duration }, { framing: true });
    }
  };
  const wheel = (e: WheelEvent) => {
    const now = performance.now();
    if (now - since > WHEEL_MAX || (!flying && now - last > WHEEL_PAUSE)) return;
    last = now;
    e.preventDefault();
    e.stopPropagation();
  };
  const start = (event: object) => {
    const e = event as { framing?: boolean; originalEvent?: unknown };
    // A change of the window's size says « movestart » too, with no movement of its own.
    if (!e.framing && (e.originalEvent || map.isMoving())) moved = true;
  };
  const end = (e: object) => {
    if ((e as { framing?: boolean }).framing) flying = false;
  };
  let timer = 0;
  const resized = () => {
    window.clearTimeout(timer);
    // The phone's sheet takes 0.3 s to its new height.
    timer = window.setTimeout(() => {
      if (!moved) go();
    }, 400);
  };
  // The legend under a filter is written once the cameras' table is read, the area already flying:
  // it was framed for the box before, lower, and its south stayed 20 px behind (2026-12-23).
  const legend = document.querySelector<HTMLElement>("[data-go='shell.legend']");
  let height = legend?.offsetHeight ?? 0;
  const written = new ResizeObserver(() => {
    const [now, before] = [legend?.offsetHeight ?? 0, height];
    height = now;
    if (moved || legend?.dataset.fold || now === before || (now < before && !flying)) return;
    const to = target(map, bounds, padding());
    if (!to || !aimed) return;
    const off = Math.hypot(to.offset[0] - aimed.offset[0], to.offset[1] - aimed.offset[1]);
    if (off > 1 || Math.abs(to.zoom - aimed.zoom) > 0.005) go(to);
  });
  for (const part of legend ? parts(legend) : []) written.observe(part, BORDERS);
  box.addEventListener("wheel", wheel, { capture: true, passive: false });
  map.on("movestart", start);
  map.on("moveend", end);
  window.addEventListener("resize", resized);
  if (!still) go(undefined, opened);
  return () => {
    window.clearTimeout(timer);
    written.disconnect();
    box.removeEventListener("wheel", wheel, { capture: true });
    map.off("movestart", start);
    map.off("moveend", end);
    window.removeEventListener("resize", resized);
  };
}
