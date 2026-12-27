// The camera the sheet is about, kept where it is seen: in the part of the map the bar and the
// sheet leave free, under none of the map's buttons. The map is framed on its field as the sheet
// opens; since then a draft may have put the camera elsewhere, or the phone been turned (the map
// keeps its middle, which the sheet or the bar may cover).
import type { Map as MlMap, PaddingOptions } from "maplibre-gl";
import { floating } from "../../participate/overlay.ts";
import { lessMotion } from "./lifted.ts";
import { FRAME, stepIn, toMiddle } from "./room.ts";

type OnMap = { map: MlMap; freePadding(): Required<PaddingOptions> };
/** Where the camera is drawn, and the place it leaves when a draft or a send moves it. */
export type Seen = { to: [number, number]; from?: [number, number] };

/** The camera brought in, where `now` says it is (null: nothing to bring any more), once the map is
 * at rest; `soon`: at the next frame. */
export function bringIn({ map, freePadding }: OnMap, now: () => Seen | null, soon = false): void {
  const look = () => {
    const seen = now();
    if (!seen) return;
    const c = map.getContainer();
    const pad = freePadding();
    const free = {
      left: pad.left,
      right: c.clientWidth - pad.right,
      top: pad.top,
      bottom: c.clientHeight - pad.bottom,
    };
    // The sheet over the whole screen: nothing of the map to bring it to.
    const strip = free.bottom - free.top;
    if (strip <= 0) return;
    const to = map.project(seen.to);
    const from = seen.from ? map.project(seen.from) : null;
    const [x, whole] = stepIn(to, from, free, floating(map));
    // A strip lower than half its frame (the smallest phone lying down): the camera in its middle.
    const y = strip < FRAME.over ? to.y - (free.top + free.bottom) / 2 : whole;
    if (Math.hypot(x, y) > 0.5) map.panBy([x, y], { duration: lessMotion() ? 0 : 300 });
  };
  if (soon) requestAnimationFrame(look);
  else if (map.isMoving() || !map.loaded()) map.once("idle", look);
  else look();
}

/** The same of a camera nothing else is drawn for: seen whole, the map does not move by a pixel; under
 * the sheet, the bar or a button, one glide puts it in the middle of the strip left free. */
export function intoMiddle({ map, freePadding }: OnMap, at: [number, number]): void {
  const { clientWidth, clientHeight } = map.getContainer();
  const pad = freePadding();
  const p = map.project(at);
  const [x, y] = toMiddle(
    p,
    {
      left: pad.left,
      right: clientWidth - pad.right,
      top: pad.top,
      bottom: clientHeight - pad.bottom,
    },
    floating(map),
  );
  if (Math.hypot(x, y) > 0.5) map.panBy([x, y], { duration: lessMotion() ? 0 : 300 });
}

/** The phone turned (or a window resized): the camera, on the screen before, is brought back into
 * view. Returns what stops it. */
export function keepSeen(on: OnMap, now: () => Seen | null): () => void {
  const { map } = on;
  let width = window.innerWidth;
  const sized = () => bringIn(on, now, true);
  const turned = () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    const seen = now();
    if (!seen) return;
    // The map has still its size of before the turn.
    const p = map.project(seen.to);
    const { clientWidth, clientHeight } = map.getCanvas();
    if (p.x < 0 || p.y < 0 || p.x > clientWidth || p.y > clientHeight) return;
    map.off("resize", sized);
    map.once("resize", sized);
  };
  window.addEventListener("resize", turned);
  return () => {
    window.removeEventListener("resize", turned);
    map.off("resize", sized);
  };
}
