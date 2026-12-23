// The draft at rest on the map: once a line is answered, the camera is drawn as the send makes it
// (its place, its shape, its field), no longer as the tiles have it; moved, its grey shape and the
// dashed way stay where it stands today. Sent, it stays so until the map shows it, however long
// the send waits on the device (offline, the day's limit, a session that has ended): « pas
// envoyée » then stands by it, as on its line of the sheet. A new camera (« + ajouter ») is drawn
// the same way from its place on. While a line is answered on the map (carte.ts), that line's own
// drawing takes over; its sheet closed, waiting.ts's.
import type { Map as MlMap } from "maplibre-gl";
import { overMap, placeOnMap } from "../../participate/overlay.ts";
import { dimAround } from "../../participate/slide.ts";
import { numericId } from "../live.ts";
import type { Changes, Draft } from "./draft.ts";
import { takeField } from "./field.ts";
import { cameraMark, el, Lifted, lessMotion, Trail, Unsent } from "./lifted.ts";
import { drawsIt } from "./waiting.ts";

/** A choice made right after another asks for one field. */
const DEBOUNCE_MS = 150;

/** What of the draft changes the camera's drawing or its field, its place apart (undefined:
 * nothing). */
function answers(c: Changes): string | undefined {
  const said = [
    ...[c.shape, c.height, c.tilt].map((v) => (v === "unknown" ? undefined : v)),
    typeof c.direction === "number" ? c.direction : undefined,
  ];
  return said.some((v) => v !== undefined) ? JSON.stringify(said) : undefined;
}

/** Whether the map has something of the draft to show. */
export const stands = (d: Draft): boolean =>
  Boolean(d.adding) || d.drawn().move !== undefined || answers(d.drawn()) !== undefined;

export class Standing {
  private over = el("div", "go go-carte-over");
  private undim: () => void;
  private field: ReturnType<typeof takeField>["field"];
  private release: () => void;
  private spot: HTMLElement | null = null;
  private mark: HTMLElement | null = null;
  private trail: Trail | null = null;
  private unsent: Unsent | null = null;
  private mine: () => void;
  private lift: Lifted | null = null;
  private told = "";
  private timer = 0;

  constructor(
    private map: MlMap,
    private draft: Draft,
    est: () => number,
    /** Still held over its point (« déjà sur la carte ? »: put down, it would hide the cameras
     * it is compared with). */
    up = false,
    unsent = false,
  ) {
    this.mine = drawsIt(draft.cam.id);
    this.undim = dimAround(map, draft.adding ? null : numericId(draft.cam.id));
    const taken = takeField(map, { draft: () => this.draft, est });
    this.field = taken.field;
    this.release = taken.release;
    overMap(map, this.over);
    map.on("move", this.place);
    map.on("resize", this.place);
    this.show(draft, up, unsent);
  }

  /** The draft as it is now; `unsent`: it was sent and has not left the device. */
  show(draft: Draft, up = false, unsent = false): void {
    this.draft = draft;
    const said = answers(draft.drawn());
    const moved = Boolean(draft.adding) || draft.drawn().move !== undefined;
    const now = `${up} ${draft.kindNow()} ${said} ${draft.origin()} ${moved && draft.cam.lngLat}`;
    if (now === this.told) {
      this.say(unsent);
      return;
    }
    this.told = now;
    this.over.replaceChildren();
    this.unsent = null;
    this.trail =
      moved && !draft.adding
        ? new Trail(this.map, this.over, draft.cam.lngLat, String(draft.cam.props.k), false)
        : null;
    this.spot = this.mark = this.lift = null;
    if (up) {
      this.lift = new Lifted(this.map, this.over, null, draft.kindNow());
      this.lift.root.inert = true;
    } else {
      // Put down on its new place: the object of the move, its point on the ground its middle.
      this.mark = cameraMark(draft.kindNow(), moved ? "modifier.pin" : "modifier.map-camera");
      if (moved) this.mark.append(el("i", "tip", "modifier.pin-tip"));
      this.spot = el("div", "ps9");
      this.spot.append(this.mark);
      this.over.append(this.spot);
    }
    this.say(unsent);
    this.place();
    clearTimeout(this.timer);
    this.field.abort();
    // A new camera nothing is known of has no field to show.
    if (draft.adding && said === undefined) this.field.none();
    else this.timer = window.setTimeout(() => void this.field.ask(), DEBOUNCE_MS);
  }

  private say(unsent: boolean): void {
    if (unsent === (this.unsent !== null)) return;
    this.unsent?.tag.remove();
    this.unsent = unsent ? new Unsent(this.map, this.over, this.draft.cam.lngLat) : null;
    this.unsent?.draw(this.draft.origin());
  }

  /** The camera comes down on its place (« valider » of a move). */
  land(): void {
    if (lessMotion()) return;
    this.mark?.animate(
      [
        { translate: "0 -65px", scale: "1.22" },
        { translate: "0 0", scale: "1" },
      ],
      { duration: 200, easing: "cubic-bezier(0.4, 0, 0.8, 1)" },
    );
  }

  remove(): void {
    clearTimeout(this.timer);
    this.map.off("move", this.place);
    this.map.off("resize", this.place);
    this.release();
    this.over.remove();
    this.undim();
    this.mine();
  }

  private place = (): void => {
    const at = this.draft.origin();
    if (this.spot) placeOnMap(this.map, this.spot, at);
    this.lift?.draw(at);
    this.trail?.draw(at);
    this.unsent?.draw(at);
    this.field.follow(at);
  };
}
