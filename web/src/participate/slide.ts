// What « Modifier » and the add do to the map while something of theirs is drawn on it
// (go/modifier/carte.ts, standing.ts): on a phone the map slides under a fixed point (pan and
// pinch stay the map's own, without inertia, no rotation); it lies flat; every other camera's
// field and street highlight is dimmed, since it would read as the one at hand, and the camera
// at hand is no longer drawn where it was (its sticker, its field, its streets): the draft's is.
import type { AllPaintProperties, ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { Map as MlMap, PaddingOptions } from "maplibre-gl";
import { BUILDINGS_3D, is3d, PITCH_3D } from "../go/map3d.ts";
import { fieldPaint, focusedPortionColour, NO_CAMERA, opacities, stickerImage } from "../layers";
import { colourMap, onTheme, palette } from "../theme.ts";

type PaintName = keyof AllPaintProperties;
type Saved = [string, PaintName, AllPaintProperties[PaintName]][];

/** The proposals: a pending ghost, its move or its field. */
const PROPOSALS = ["proposals", "proposal-moves", "proposal-field"];

/** The open camera's own field as it stands: its levels, its streets, its reaches in words (and
 * their twins of the living layer). Left on while its direction or its place is chosen, they lay
 * in full colour over the field computed for the new one, which could not be made out. */
const OPEN_CAMERA = /^focus-(zone|field|streets|labels)/;

/** Every layer `of` holds drawn at 0; returns what was there. */
function zero(map: MlMap, of: (layer: { id: string; source: string }) => boolean): Saved {
  const props: Record<string, PaintName[]> = {
    fill: ["fill-opacity"],
    line: ["line-opacity"],
    circle: ["circle-opacity", "circle-stroke-opacity"],
    symbol: ["icon-opacity", "text-opacity"],
  };
  const hidden: Saved = [];
  for (const layer of map.getStyle().layers) {
    const source = "source" in layer ? String(layer.source) : "";
    if (!of({ id: layer.id, source })) continue;
    for (const prop of props[layer.type] ?? [])
      hidden.push([layer.id, prop, map.getPaintProperty(layer.id, prop)]);
  }
  // All read before any is set: setting a layer sets its living twin too (go/livelayers.ts),
  // whose own value read after it was the 0, and the field sent never came back.
  put(
    map,
    hidden.map(([id, prop]) => [id, prop, 0]),
  );
  return hidden;
}

const put = (map: MlMap, saved: Saved) => {
  for (const [id, prop, v] of saved) if (map.getLayer(id)) map.setPaintProperty(id, prop, v);
};

/** The layers that draw a camera where the tiles say it is (their living twins follow them,
 * go/livelayers.ts). */
const CAMERA_LAYERS = ["cameras", "camera-selected", "camera-gone"];

/** `v` with its colours changed as `pairs` says (a paint expression kept over a change of mode). */
export function recolour<T>(v: T, pairs: Map<string, string>): T {
  if (typeof v === "string") return (pairs.get(v) ?? v) as T;
  if (Array.isArray(v)) return v.map((x) => recolour(x, pairs)) as T;
  return v;
}

let held: { count: number; undo: () => void } | null = null;

/** While adding or modifying (DECISIONS 2026-10-09, « « Je ne sais pas » comes first… »): the
 * cameras, their fields and the filmed streets around stay, dimmed as the map dims them around a
 * camera in focus (filters.ts apply), no camera in focus: the one at hand is the draft's own
 * drawing, so `camera` (its feature id) is not drawn where the tiles have it, nor its field; the
 * proposals hidden (a pending ghost or field would read as the one at hand). Kept on every idle:
 * the filters may set the map's own paint meanwhile (setting an equal value is a no-op,
 * MapLibre's Style.setPaintProperty). The colours are the mode's at that moment, and what is put
 * back is in the mode of the closing. Held once however many ask (a line opened on the map over
 * the draft already drawn): the last to let go puts the map back. */
export function dimAround(map: MlMap, camera: number | null = null): () => void {
  held ??= { count: 0, undo: dim(map, camera) };
  const mine = held;
  mine.count += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    mine.count -= 1;
    if (mine.count) return;
    held = null;
    mine.undo();
  };
}

function dim(map: MlMap, camera: number | null): () => void {
  const dims = () =>
    (
      [
        ...opacities(NO_CAMERA, null).filter(([id]) => id === "streets"),
        ...fieldPaint(NO_CAMERA),
        ["portions", "line-color", focusedPortionColour(null, false)],
      ] as Saved
    ).filter(([id]) => map.getLayer(id));
  let saved: Saved = dims().map(([id, prop]) => [id, prop, map.getPaintProperty(id, prop)]);
  const cameras = map.getLayer("cameras") !== undefined;
  const image = cameras ? map.getLayoutProperty("cameras", "icon-image") : undefined;
  const dimImage: ExpressionSpecification = stickerImage(NO_CAMERA);
  const mine = CAMERA_LAYERS.filter((id) => camera !== null && map.getLayer(id));
  const own = mine.map((id) => [id, "icon-opacity", map.getPaintProperty(id, "icon-opacity")]);
  const apply = () => {
    put(map, dims());
    if (cameras && map.getLayer("cameras"))
      map.setLayoutProperty("cameras", "icon-image", dimImage);
    put(
      map,
      mine.map((id) => [id, "icon-opacity", ["case", ["==", ["id"], camera], 0, 1]]) as Saved,
    );
  };
  apply();
  const hidden = zero(map, (l) => PROPOSALS.includes(l.source) || OPEN_CAMERA.test(l.id));
  map.on("idle", apply);
  // The mode changed meanwhile: what is put back is said in the new one's colours.
  let colours = palette();
  let on = true;
  onTheme(
    () => {
      const pairs = colourMap(colours, palette());
      colours = palette();
      saved = saved.map(([id, prop, v]) => [id, prop, recolour(v, pairs)]);
    },
    () => on,
  );
  return () => {
    on = false;
    map.off("idle", apply);
    put(map, saved);
    put(map, own as Saved);
    if (cameras && map.getLayer("cameras")) map.setLayoutProperty("cameras", "icon-image", image);
    put(map, hidden);
  };
}

/** The map flat, its raised buildings away, while a place or a direction is chosen on it: tilted,
 * a building hid the field and the point aimed at fell on its roof. No tilt nor rotation by
 * gesture meanwhile. Returns the undo: the 3D view back if it is still on (go/map3d.ts). */
export function flatten(map: MlMap): () => void {
  const max = map.getMaxPitch();
  const show = (v: "visible" | "none") => {
    if (map.getLayer(BUILDINGS_3D)) map.setLayoutProperty(BUILDINGS_3D, "visibility", v);
  };
  show("none");
  map.setMaxPitch(0);
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();
  return () => {
    map.setMaxPitch(max);
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
    show("visible");
    if (is3d(map)) map.jumpTo({ pitch: PITCH_3D });
  };
}

/** What follows a panel's size: `padding()` set on the map, then `after()` — never under a
 * finger. MapLibre's setPadding is a jumpTo, and jumpTo stops every gesture handler before
 * anything else (Camera.jumpTo → stop → HandlerManager.stop: each handler reset), so a
 * panel growing mid-drag (a status line appearing) dropped the rest of the drag: the map
 * stopped following the finger. While a finger is down or the map moves, it looks again
 * on the next frame; an unchanged padding is not set again. Returns the scheduler (one
 * pending application at a time), for the panel's ResizeObserver. */
export function paddingFollower(
  map: MlMap,
  padding: () => PaddingOptions | null,
  after: () => void = () => {},
): () => void {
  let pending = false;
  const apply = () => {
    if (map.dragPan.isActive() || map.touchZoomRotate.isActive() || map.isMoving()) {
      requestAnimationFrame(apply);
      return;
    }
    pending = false;
    const p = padding();
    if (!p) return;
    const now = map.getPadding();
    if (
      p.top !== now.top ||
      p.bottom !== now.bottom ||
      p.left !== now.left ||
      p.right !== now.right
    )
      map.setPadding(p);
    after();
  };
  return () => {
    if (pending) return;
    pending = true;
    // A frame later: the padding moves the map, whose "move" can rewrite a status line and
    // change the panel's height within the observer's own notification (WebKit:
    // "ResizeObserver loop completed with undelivered notifications").
    requestAnimationFrame(apply);
  };
}

/** The map slides under a fixed point: no inertia, a pinch around that point (two fingers zoom
 * without moving what stands there), no zoom by a double tap (each tap brings its point there).
 * Returns the undo. */
export function slideMode(map: MlMap): () => void {
  map.dragPan.enable({ maxSpeed: 0, deceleration: 1e6 });
  map.touchZoomRotate.enable({ around: "center" });
  map.touchZoomRotate.disableRotation();
  map.doubleClickZoom.disable();
  return () => {
    map.dragPan.enable();
    map.touchZoomRotate.enable();
    map.doubleClickZoom.enable();
  };
}
