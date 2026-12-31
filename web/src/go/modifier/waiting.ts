// The moves that wait on the device (offline, the day's limit, a session that has ended), their
// sheet closed: the map keeps showing them where they go, as the sheet says it — the camera put
// down on its new place, « pas envoyée » by it, its grey shape and the dashed way left where it
// stands. A press opens its sheet. While the sheet is open the draft's own drawing does it, its
// field with it (standing.ts, carte.ts: `drawsIt`). A camera added that has not left either: no
// map holds it, this drawing is all there is of it, its sheet open or not. Without network
// (offline/), a dashed frame around it and « envoi au retour du réseau » (board G-Sansreseau-tel);
// a visitor's, which waits for somebody to publish it, has the frame too.
import type { Map as MlMap } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { DETAIL_MIN } from "../../layers.ts";
import { offline, onNet } from "../../offline/net.ts";
import { overMap, placeOnMap } from "../../participate/overlay.ts";
import { addedId, type Item, type Queue } from "../../participate/queue.ts";
import { numericId } from "../live.ts";
import { cameraPlace } from "../livelayers.ts";
import { stickerSvg } from "../stickers.ts";
import { el, kindOf, Trail, Unsent } from "./lifted.ts";
import "./carte.css";

/** The cameras drawn by an open sheet, and who is told when that changes. */
const held = new Map<string, number>();
let told = () => {};

/** `camera` is drawn by the caller, until the returned function is called. */
export function drawsIt(camera: string): () => void {
  const add = (n: number) => {
    held.set(camera, (held.get(camera) ?? 0) + n);
    if (!held.get(camera)) held.delete(camera);
    // Once whoever takes over has said so.
    queueMicrotask(told);
  };
  add(1);
  return () => add(-1);
}

/** As its grey shape (lifted.ts Trail). */
const SIZE = 40;

class Waiting {
  private over = el("div", "go go-carte-over");
  private spot = el("div", "ps9");
  private trail: Trail | null;
  private unsent: Unsent;
  private mark: HTMLElement;

  constructor(
    private map: MlMap,
    /** Where it stands on the map (null: a new camera, nowhere yet). */
    from: [number, number] | null,
    readonly at: [number, number],
    kind: string,
    private unclaimed: boolean,
    open: () => void,
  ) {
    this.trail = from ? new Trail(map, this.over, from, kind, false) : null;
    const mark = document.createElement("button");
    mark.type = "button";
    mark.className = "wt9";
    mark.dataset.go = "modifier.waiting";
    mark.setAttribute("aria-label", t("go.modifier.map.waiting"));
    // The map's own sticker, without the corners of the open camera.
    const sticker = el("span", "mk7");
    const sk = stickerSvg(kindOf(kind), { size: SIZE });
    sk.classList.add("sk");
    sticker.append(sk);
    mark.append(sticker);
    mark.addEventListener("click", open);
    this.mark = mark;
    this.spot.append(mark);
    this.over.append(this.spot);
    this.unsent = new Unsent(map, this.over, from ?? at);
    overMap(map, this.over);
    this.place();
  }

  place(): void {
    this.over.hidden = this.map.getZoom() < DETAIL_MIN;
    if (this.over.hidden) return;
    this.mark.classList.toggle("nw9", this.unclaimed || offline());
    placeOnMap(this.map, this.spot, this.at);
    this.trail?.draw(this.at);
    this.unsent.draw(this.at, this.unclaimed);
  }

  remove(): void {
    this.over.remove();
  }
}

let started = false;

/** Draw them on `map` from now on (participate/index.ts, once a move or an add waits). `kinds`: the kind
 * each shape answer makes. */
export function keepWaiting(
  map: MlMap,
  queue: Queue,
  kinds: Record<string, string>,
  open: (camera: string) => void,
): void {
  if (started) return;
  started = true;
  const drawn = new Map<string, { said: string; mark: Waiting }>();
  const kindNow = (id: number | null, sent: Item[]): string => {
    const shape = sent.find((i) => i.body.kind === "shape")?.body.answer;
    const [f] =
      id === null
        ? []
        : map.querySourceFeatures("detail", {
            sourceLayer: "cameras",
            filter: ["==", ["id"], id],
          });
    return kinds[String(shape)] ?? String(f?.properties.k ?? "unknown");
  };
  const draw = () => {
    const now = new Set<string>();
    for (const item of queue.items) {
      const { uuid, body, tries } = item;
      const unclaimed = queue.unclaimed(item);
      const { lon, lat } = body;
      const adds = body.kind === "add";
      const camera = adds ? addedId(uuid) : body.camera;
      if (!(adds || body.kind === "move") || !camera || lon === undefined || lat === undefined)
        continue;
      // An add on its way is on the map in a moment.
      if (
        held.has(camera) ||
        (adds && !(tries || unclaimed || queue.needsLogin || queue.limited || offline()))
      )
        continue;
      now.add(camera);
      const id = numericId(camera);
      // Out of view, or its tiles not in yet: as it was drawn, if it was.
      const from = adds || id === null ? null : cameraPlace(map, id);
      if (!adds && !from) continue;
      const kind = kindNow(id, queue.waiting(camera));
      const said = `${from} ${lon} ${lat} ${kind} ${unclaimed}`;
      if (drawn.get(camera)?.said === said) continue;
      drawn.get(camera)?.mark.remove();
      const mark = new Waiting(map, from, [lon, lat], kind, unclaimed, () => open(camera));
      drawn.set(camera, { said, mark });
    }
    for (const [camera, { mark }] of drawn) {
      if (now.has(camera)) continue;
      mark.remove();
      drawn.delete(camera);
    }
  };
  told = draw;
  queue.onItems(draw);
  map.on("idle", draw);
  const place = () => {
    for (const { mark } of drawn.values()) mark.place();
  };
  map.on("move", place);
  // A turned phone: a map resized while it still glides says « resize » alone.
  map.on("resize", place);
  onNet(() => {
    draw();
    place();
  });
  draw();
}
