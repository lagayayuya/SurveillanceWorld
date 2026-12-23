// The map taken along step after step (the edge under the hand, an arrow held down) as one movement:
// one « movestart », one « moveend » once the steps are over. A jump at each frame is a whole
// movement each time, and what follows the map (its address, the proposals asked) ran as often.
import type { Map as MlMap } from "maplibre-gl";

type Taken = Pick<MlMap, "getCenter" | "panBy" | "stop">;

/** No step for this long: the movement is over. A key held down repeats sooner. */
const REST_MS = 400;
/** MapLibre links the eases of one name (its keyboard's, its wheel's do the same). */
const NAME = "go-steps";

export class Steps {
  private map: Taken;
  /** Where the map was at the last step, and what it was asked from there. */
  private last: { lng: number; lat: number; x: number; y: number; at: number } | null = null;

  constructor(map: Taken) {
    this.map = map;
  }

  /** `x`, `y` px farther than the last step, whether the map has drawn it yet or not. */
  by(x: number, y: number): void {
    const { lng, lat } = this.map.getCenter();
    const l = this.last;
    const left = l && l.lng === lng && l.lat === lat && this.on ? l : { x: 0, y: 0 };
    this.to(left.x + x, left.y + y);
  }

  /** `x`, `y` px from where the map is drawn now. */
  to(x: number, y: number): void {
    const { lng, lat } = this.map.getCenter();
    this.last = { lng, lat, x, y, at: performance.now() };
    // There at its first frame, then still until the next step. Under reduced motion too: a jump.
    this.map.panBy([x, y], { duration: REST_MS, easing: () => 1, essential: true, easeId: NAME });
  }

  /** The steps are over: the map stays as it is drawn. */
  end(): void {
    if (this.on) this.map.stop();
    this.last = null;
  }

  private get on(): boolean {
    return this.last !== null && performance.now() - this.last.at < REST_MS;
  }
}
