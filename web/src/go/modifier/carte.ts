// « Modifier », the lines answered on the map (G-Viser, G-Viser-tel; G-Modif-position, -tel): the
// line opens in the sheet as the others do (li.opn, its `.ged`: the bearing and its word, the
// sentence, « je ne sais pas » / « annuler » and « valider »), and the map does the rest. The
// sheet stays (a phone's at half, the line in view); Escape and the line's own row give it back
// with the draft untouched. What is drawn at a point of the map (the target, its tag, the
// camera's mark, the pin) lives in the map's container, placed from the map's projection alone
// (participate/overlay.ts: never a page rect, never `position: fixed`); a pointer's point is
// read from the canvas's own offset, a drag from the pointer's deltas. The geometry, the
// thresholds and the field asked to the API are the old editor's (participate/modify.ts
// enterAim, aimInput, centredInput, aimBearing, tooClose, preview; DECISIONS 2026-10-09):
// - direction: with a mouse the target follows the pointer until a click poses it, a drag on it
//   moves it; on a phone it stands at the map's free centre and the map slides under it, a tap
//   brings the point tapped there; the arrows on the focused target. The field is drawn live
//   from the camera (where the draft puts it), « valider » waits for a target
//   direction.min_target_px from it on the screen.
// - position: the camera itself is taken up (lifted.ts): with a mouse it is held and put down, or
//   put where one clicks; on a phone it floats at the map's free centre and the map slides under
//   it, a tap brings the point tapped there; the arrows on the focused camera, « Entrée »
//   validates. The point on the ground under it is the point the send carries (`ground`), and
//   its field starts there; always free (no magnet: « Placing a camera is always free… »);
//   « valider » waits only for a move too far (rules/participation.yaml move_max_m), out of the
//   region, or none. Once validated the draft stands on the map until sent or dropped
//   (standing.ts).
// The sheet's side (the draft, the looks, the focus) is modifier.ts's.
import type { Map as MlMap, PaddingOptions } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { isLandscapePhone, isPhone } from "../../layout.ts";
import { blind } from "../../lite.ts";
import type { Preview } from "../../participate/api.ts";
import { bearing } from "../../participate/camera.ts";
import { metresBetween } from "../../participate/onsite.ts";
import { floating, mapWidth, overMap, placeOnMap } from "../../participate/overlay.ts";
import { dimAround, flatten, paddingFollower, slideMode } from "../../participate/slide.ts";
import type { Box } from "../../reachlabels.ts";
import { type Mounted, mount, View } from "../dc.ts";
import { numericId } from "../live.ts";
import type { Draft } from "./draft.ts";
import { type Problem, SAME_M, takeField } from "./field.ts";
import { cameraMark, el, Lifted, lessMotion, svgEl } from "./lifted.ts";
import { keepInView } from "./ligne.ts";
import { clearOf, drift, into, type Reach, roomFor, tagSpot } from "./room.ts";
import { Steps } from "./steps.ts";
import { drawsIt } from "./waiting.ts";
import "./carte.css";
import template from "./carte.html?raw";

/** The one movement of the map a line opens with, or gives way with (ms). */
const GLIDE_MS = 300;
const DEBOUNCE_MS = 150;
/** The target posed by default along a known direction, and its keyboard steps (px). */
const TARGET_M = 20;
const KEY_STEP = 8;
/** A tap or a click on the map: a press that moves less than this and ends sooner. */
const TAP_PX = 8;
const TAP_MS = 600;
/** Two taps this close are one double tap: the second brings nothing. */
const DOUBLE_MS = 350;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** What a hand put back where it was is off by, at most (m). */
const HAIR_M = 0.05;
/** The room the camera held takes over its point on the ground, and under it (px); the least
 * kept under the point where the map's free part is too low for both (a phone lying down). */
const LIFT = { over: 112, under: 14, side: 45 };
/** What it takes over its point: the camera is drawn smaller there (carte.css). */
const overIt = (): number => (isLandscapePhone() ? 70 : LIFT.over);
/** What the target takes around its point (px). */
const AIMED: Reach = { over: 22, under: 22, side: 22 };
/** The sheet says where it is at most this often meanwhile. */
const TELL_MS = 120;

export type MapLine = "direction" | "position";

/** What the map mode asks of the editor. */
export type MapHost = {
  map: MlMap;
  draft: Draft;
  /** The estimate shown (the preview's band). */
  est(): number;
  /** The phone's sheet at half (the map in view above it). */
  half(): void;
  /** The answer kept (or not): back to the sheet, the line closed. */
  done(): void;
  /** The line's value as aimed or placed now changed (the row says it live). */
  changed(): void;
  /** The server has answered for the place the camera rests on (`place`). */
  placed?(): void;
  /** The rules' farthest move (m). */
  moveMax: number;
  /** « rue … · à 6 m »: a move in the sheet's words. */
  moved(at: [number, number], m: number): string;
  /** A new camera, put where the map is: the map does not move for it by a pixel, the camera comes to
   * the middle of what is left free. */
  fresh?: boolean;
  /** Farther than this zoom, a camera is put all the same, to within more than the metre: said
   * (rules/participation.yaml add.min_zoom). */
  fineFrom: number;
  /** Whether it is, for a screen that says it in its own words' place (else the line says it). */
  rough?(on: boolean): void;
};

/** The point `m` metres from `from` towards `deg` (degrees from north). */
function along(from: [number, number], deg: number, m: number): [number, number] {
  const rad = Math.PI / 180;
  const dLat = (m * Math.cos(deg * rad)) / 111_320;
  const dLon = (m * Math.sin(deg * rad)) / (111_320 * Math.cos(from[1] * rad));
  return [from[0] + dLon, from[1] + dLat];
}

/** The bearing in the sheet's words: « 204° », « sud-ouest ». */
export const compassWord = (deg: number): string =>
  t(`go.fiche.compass.${Math.round(deg / 45) % 8}`);

// --- the block in the sheet -----------------------------------------------------------------

class BlockView extends View<{ mode: MapMode }, object> {
  renderVals() {
    const m = this.props.mode;
    const deg = m.bearingNow();
    return {
      info: m.line,
      label: t(`go.fiche.line.${m.line}`),
      mode: m.line,
      aim:
        m.line === "direction"
          ? {
              deg: deg === null ? "" : t("go.modifier.map.deg", { deg }),
              dir: deg === null ? "" : compassWord(deg),
              hint: t("go.modifier.map.hint"),
            }
          : null,
      status: m.statusText(),
      off: !m.ready(),
      back: (e: Event) => {
        e.preventDefault();
        m.back();
      },
      ok: (e: Event) => {
        e.preventDefault();
        m.ok();
      },
      t: {
        back: t(m.line === "direction" ? "go.modifier.dunno" : "go.modifier.map.cancel"),
        ok: t("go.modifier.map.ok"),
      },
    };
  }
}

// --- the map mode ---------------------------------------------------------------------------

type Aim = {
  /** The point aimed (null: none yet, the target at the map's centre). */
  at: [number, number] | null;
  /** Along the direction it has already, where the target stands at first: its field is known. */
  known: [number, number] | null;
  /** A mouse's target following the pointer, not posed yet. */
  following: boolean;
  /** A phone: the target fixed at the free centre, the map sliding. */
  centred: boolean;
};

export class MapMode {
  readonly line: MapLine;
  private map: MlMap;
  private block: Mounted<BlockView>;
  private over: HTMLElement;
  private target: HTMLButtonElement | null = null;
  private tag: HTMLElement | null = null;
  private mark: HTMLElement | null = null;
  private ray = svgEl("line", { class: "aim" });
  private aim: Aim | null = null;
  private field: ReturnType<typeof takeField>["field"];
  private problem: Problem | null = null;
  private timer = 0;
  private alive = true;
  private saved: PaddingOptions;
  /** The place meant where no map is drawn (../nomap.ts): the middle it had, not the one its free
   * part has beside the sheet. */
  private meant: [number, number] | null;
  private undo: (() => void)[] = [];
  private said = "";
  /** A phone: what is chosen stands at the map's free centre, the map slides under it. */
  private centred = isPhone();
  /** Someone has moved something: before, nothing of theirs to remark on. */
  private touched = false;
  /** What the line showed as it opened (the point on the ground, or the target and its bearing):
   * no answer of hers yet. */
  private first: { at: [number, number] | null; deg: number | null } = { at: null, deg: null };

  constructor(
    private host: MapHost,
    line: MapLine,
    private slot: HTMLElement,
  ) {
    this.line = line;
    this.map = host.map;
    this.steps = new Steps(host.map);
    const map = this.map;
    // What still runs (a fling's end) stops here: the map as she sees it.
    map.stop();
    if (this.centred) host.half();
    this.saved = map.getPadding();
    this.meant = blind() ? this.centre() : null;
    const { adding, cam } = host.draft;
    this.undo.push(drawsIt(cam.id));
    this.undo.push(dimAround(map, adding ? null : numericId(cam.id)));
    this.undo.push(flatten(map));
    const taken = takeField(map, {
      draft: () => host.draft,
      est: () => host.est(),
      why: (problem) => this.why(problem),
    });
    this.field = taken.field;
    this.undo.push(taken.release);
    this.over = el("div", "go go-carte-over");
    overMap(map, this.over);
    // The sheet changes height (a phone's brought to half, a status line, a keyboard): the map does
    // not follow it, but where it covers what is held.
    const follow = paddingFollower(
      map,
      () => (this.alive ? this.padding() : null),
      () => this.onMove(),
      () => this.uncover(),
    );
    const panel = this.panel;
    if (panel) {
      // The sheet resized (a phone's brought to half) or the block grown (the bearing, a
      // message): the padding.
      const ro = new ResizeObserver(follow);
      ro.observe(panel);
      ro.observe(slot);
      this.undo.push(() => ro.disconnect());
    }
    map.on("move", this.onMove);
    map.on("resize", this.onMove);
    this.undo.push(() => {
      map.off("move", this.onMove);
      map.off("resize", this.onMove);
    });
    this.block = mount(slot, BlockView, { mode: this as MapMode }, template);
    // Its block drawn, the sheet has its height: the free part's middle, the view as it is.
    this.padUnmoved(this.padding());
    if (line === "direction") this.enterAim();
    else this.enterPlace();
    this.first = { at: this.pointNow(), deg: this.bearingNow() };
    this.undo.push(keepInView(slot, true));
  }

  /** Everything the mode put on the map taken back; the map's padding as it was, the point at
   * its free centre kept where it is on the screen. */
  close(): void {
    if (!this.alive) return;
    this.alive = false;
    clearTimeout(this.timer);
    clearTimeout(this.telling);
    for (const f of this.undo.splice(0).reverse()) f();
    this.over.remove();
    this.block.unmount();
    this.padUnmoved(this.saved);
  }

  /** The sheet, higher, covers what is held (or the bar does, on a phone turned): one glide puts it
   * back in the middle of what is left free. Else nothing moves. */
  private uncover(): void {
    const at = this.held();
    if (!at) return;
    const { clientWidth, clientHeight } = this.map.getContainer();
    const free = this.free();
    const to = this.padding();
    const mid = {
      x: (to.left + clientWidth - to.right) / 2,
      y: (to.top + clientHeight - to.bottom) / 2,
    };
    const room = roomFor(
      {
        left: free.left,
        right: clientWidth - free.right,
        top: free.top,
        bottom: clientHeight - free.bottom,
      },
      this.line === "position" ? this.reach() : AIMED,
    );
    const p = this.map.project(at);
    // A free part too low for it: its middle is as good as it gets.
    const seen = (v: number, m: number, a: number, b: number) =>
      v > Math.min(a, m) - 1 && v < Math.max(b, m) + 1;
    if (seen(p.x, mid.x, room.left, room.right) && seen(p.y, mid.y, room.top, room.bottom)) return;
    this.glide({ center: at, padding: to });
  }

  /** What has to be seen: the point on the ground, or the target (none yet: the camera). */
  private held(): [number, number] | null {
    if (this.line === "position") return this.ground();
    return this.aim?.at ?? this.origin();
  }

  /** Where the map's free middle will be once the glide under way has ended. */
  private arriving: [number, number] | null = null;

  /** The map's one movement: what is held keeps its place on the ground meanwhile. */
  private glide(to: { center: [number, number]; zoom?: number; padding?: PaddingOptions }): void {
    const { map } = this;
    map.stop();
    this.arriving = to.center;
    map.once("moveend", () => {
      this.arriving = null;
    });
    map.easeTo({ ...to, duration: lessMotion() ? 0 : GLIDE_MS });
  }

  /** The map's padding, what it shows staying where it is on the screen. */
  private padUnmoved(padding: PaddingOptions): void {
    const map = this.map;
    const c = map.getContainer();
    const s = { top: 0, bottom: 0, left: 0, right: 0, ...padding };
    const x = s.left + (c.clientWidth - s.left - s.right) / 2;
    const y = s.top + (c.clientHeight - s.top - s.bottom) / 2;
    map.jumpTo({ center: map.unproject([x, y]), padding: s });
  }

  /** The sheet (the shell's panel; on a phone its bottom sheet). */
  private get panel(): HTMLElement | null {
    return this.slot.closest<HTMLElement>("[data-go='shell.panel']");
  }

  /** The padding that has what is held stand at the map's centre, in the middle of the free part. */
  private padding(): Required<PaddingOptions> {
    const free = this.free();
    return { ...free, top: this.lowered(free.top, free.bottom) };
  }

  /** The part of the map the bar and the sheet leave free, as the old editor's padding():
   * from their own layout sizes (offsetHeight, offsetWidth, the sheet's computed bottom),
   * never a page rect (short of the visual viewport's offset on an iPhone's zoomed page). */
  private free(): Required<PaddingOptions> {
    const bar = document.querySelector<HTMLElement>("[data-go='shell.bar']");
    const top = (bar?.offsetHeight ?? 0) + 8;
    const panel = this.panel;
    if (!panel) return { top, bottom: 0, left: 0, right: 0 };
    const width = this.map.getContainer().clientWidth;
    // A sheet across the screen; else a panel, or an add's window (ajouter.css), at the right.
    if (isPhone() && panel.offsetWidth > width / 2) {
      const gap = Number.parseFloat(getComputedStyle(panel).bottom) || 0;
      // The attribution lies on the map, right above the sheet; an add's window stands on it.
      const credit = document.querySelector<HTMLElement>("[data-go='shell.attribution']");
      const over = credit && credit.offsetTop < panel.offsetTop ? credit.offsetHeight : 0;
      const bottom = panel.offsetHeight + gap + over + 8;
      return { top, bottom, left: 0, right: 0 };
    }
    return { top, bottom: 0, left: 0, right: width - panel.offsetLeft + (isPhone() ? 12 : 30) };
  }

  /** The top padding that puts the camera held and its point on the ground, together, at the
   * middle of the free part (the point is the map's centre, the camera floats over it). */
  private lowered(top: number, bottom: number): number {
    if (this.line === "direction") return top;
    const end = this.map.getContainer().clientHeight - bottom;
    const ground = Math.min(end - LIFT.under, (top + end + overIt() - LIFT.under) / 2);
    return Math.max(top, 2 * ground - end);
  }

  // --- what the block reads -------------------------------------------------------------

  bearingNow(): number | null {
    return this.line === "direction" ? this.aimBearing() : null;
  }

  ready(): boolean {
    if (this.line === "position")
      return !this.far() && !this.still() && this.problem !== "outside" && this.problem !== "sea";
    return this.aimPosed();
  }

  statusText(): string {
    return this.said;
  }

  /** « annuler » (the position: nothing kept); « je ne sais pas » (the direction: the
   * draft's not_visible, as the card says). */
  back(): void {
    // Once: the click that closed the block still bubbles to the sheet's root, which would
    // find this handler again on the detached button (dc.ts fire).
    if (!this.alive) return;
    if (this.line === "direction") this.host.draft.setDirection("not_visible");
    this.host.done();
  }

  ok(): void {
    if (this.alive && this.put(this.host.draft)) this.host.done();
  }

  /** The point put or aimed at now (null: a target that follows the mouse, or none yet). */
  private pointNow(): [number, number] | null {
    if (this.line === "position") return this.ground();
    return this.aim && !this.aim.following ? this.aim.at : null;
  }

  /** The line shows an answer it did not open with: the camera put elsewhere, the target aimed
   * elsewhere. « envoyer » sends it as « valider » would keep it: what is seen is what leaves. */
  answered(): boolean {
    const at = this.pointNow();
    if (!at || (this.line === "position" && this.still())) return false;
    const from = this.first.at;
    if (from && metresBetween(from, at) < HAIR_M) return false;
    const deg = this.bearingNow();
    return this.line === "position" || deg === null || deg !== this.first.deg;
  }

  /** What the line shows, written in `d` (« valider », « envoyer », and what the foot counts);
   * false: the line does not take it (too far, out of the region, too close) and says why. */
  put(d: Draft): boolean {
    if (!this.ready()) return false;
    if (this.line === "direction") {
      d.setDirection(this.aimBearing() ?? undefined);
      return true;
    }
    return this.here(d);
  }

  /** « envoyer » on an answer the line does not take: the keyboard back on what it is about, the
   * reason in view beside it. */
  refuse(): void {
    this.touched = true;
    this.status();
    (this.lift?.grip ?? this.target)?.focus({ preventScroll: true });
    this.slot
      .querySelector("[data-go='modifier.map-status']")
      ?.scrollIntoView({ block: "nearest" });
  }

  /** The row's value while the line is open (null: the draft's). */
  live(): string | null {
    if (this.line === "position") {
      const at = this.placedAt();
      return this.host.moved(at, metresBetween(this.host.draft.cam.lngLat, at));
    }
    const deg = this.bearingNow();
    return deg === null ? null : t("go.modifier.map.value", { deg, dir: compassWord(deg) });
  }

  // --- the map ----------------------------------------------------------------------------

  private onMove = (): void => {
    if (!this.alive) return;
    // Under a hand that holds something (the wheel, the map that comes along): still under it.
    this.regrip?.();
    if (this.line === "position") {
      if (!this.regrip) this.placeMoved();
      return;
    }
    this.placeMark();
    this.field.follow(this.origin());
    const a = this.aim;
    if (!a) return;
    if (a.centred) this.aimAt(this.centre());
    else {
      this.drawAim();
      this.aimStatus(); // a zoom changes the target's distance on the screen
    }
  };

  private centre(): [number, number] {
    if (this.arriving) return this.arriving;
    const c = this.map.getCenter();
    return [c.lng, c.lat];
  }

  private origin(): [number, number] {
    return this.host.draft.origin();
  }

  private placeMark(): void {
    if (this.mark) placeOnMap(this.map, this.mark, this.origin(), "translate(-50%, -50%)");
  }

  /** Why there is no field (null: nothing to say), said in the block's status line. */
  private why(problem: Problem | null): void {
    this.problem = problem;
    this.status();
  }

  private status(): void {
    if (this.line === "position") this.placeStatus();
    else this.aimStatus();
  }

  /** The block and the row say what changed (the row only when its words do). */
  private told = "";
  private toldAt = 0;
  private telling = 0;
  private tell(): void {
    clearTimeout(this.telling);
    this.toldAt = performance.now();
    this.block?.update();
    const told = `${this.answered()} ${this.live() ?? ""}`;
    if (told === this.told) return;
    this.told = told;
    this.host.changed();
  }

  /** The same, at most every TELL_MS while something moves (the street's name is looked for
   * among the map's). */
  private tellSoon(): void {
    clearTimeout(this.telling);
    const wait = this.toldAt + TELL_MS - performance.now();
    if (wait <= 0) this.tell();
    else this.telling = window.setTimeout(() => this.alive && this.tell(), wait);
  }

  // --- the pointer and the keys ---------------------------------------------------------

  /** A tap or a click on the map, given as the point there; the second of a double one apart.
   * The arrows and « Entrée » stay `handle`'s, the map dragged or clicked: the press gives the
   * focus to the map, whose own would slide it (a mouse's before it is released, wherever that
   * is; a finger's once it has left: WebKit's mouse events come after the touch). Returns what
   * removes the listeners. */
  private taps(handle: HTMLElement, put: (at: [number, number]) => void): () => void {
    const canvas = this.map.getCanvasContainer();
    let press: { id: number; x: number; y: number; t: number } | null = null;
    let last: { x: number; y: number; t: number } | null = null;
    const focus = () => handle.focus({ preventScroll: true });
    const pressed = (e: PointerEvent) => {
      this.touched = true;
      if (e.pointerType === "mouse") window.addEventListener("pointerup", focus, { once: true });
      // A second finger: a pinch, no tap.
      press = e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    };
    const released = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (!p || p.id !== e.pointerId || e.button > 0) return;
      const near = (a: { x: number; y: number }, px: number) =>
        Math.hypot(e.clientX - a.x, e.clientY - a.y) <= px;
      if (!near(p, TAP_PX) || e.timeStamp - p.t > TAP_MS) return;
      const at = this.canvasPoint(e);
      if (!at) return;
      const again = last !== null && near(last, 3 * TAP_PX) && e.timeStamp - last.t < DOUBLE_MS;
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      if (!again) put(this.toLngLat(at));
    };
    canvas.addEventListener("pointerdown", pressed);
    canvas.addEventListener("pointerup", released);
    canvas.addEventListener("click", focus);
    return () => {
      window.removeEventListener("pointerup", focus);
      canvas.removeEventListener("click", focus);
      canvas.removeEventListener("pointerdown", pressed);
      canvas.removeEventListener("pointerup", released);
    };
  }

  /** While something is held: put again where the hand is (the map has moved under it). */
  private regrip: (() => void) | null = null;

  /** `handle` dragged: `put` gets the container's point where what it holds goes, from where it
   * stood (`from`, given too) by the pointer's deltas. */
  private drags(
    handle: HTMLElement,
    from: () => { x: number; y: number },
    put: (p: { x: number; y: number }, start: { x: number; y: number }) => void,
    held: (on: boolean) => void = () => {},
  ): void {
    let drag: { id: number; x: number; y: number; from: { x: number; y: number } } | null = null;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || drag) return;
      e.preventDefault();
      this.touched = true;
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(e.pointerId);
      const start = from();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: start };
      held(true);
      this.regrip = () => put(start, start);
      this.regrip();
    });
    handle.addEventListener("pointermove", (e) => {
      if (drag?.id !== e.pointerId) return;
      const start = drag.from;
      const p = { x: start.x + e.clientX - drag.x, y: start.y + e.clientY - drag.y };
      this.regrip = () => put(p, start);
      this.regrip();
    });
    const up = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      this.regrip = null;
      held(false);
    };
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
    // Over the handle the wheel is still the map's (it stands beside the canvas, not in it),
    // around the point the handle stands for: it stays where it is, on the ground and on the
    // screen, held or not (around the pointer, over it, the ground would slip under it).
    handle.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const canvas = this.map.getCanvas();
        const { left, top } = canvas.getBoundingClientRect();
        const p = from();
        const at = {
          clientX: left + p.x,
          clientY: top + p.y,
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaMode: e.deltaMode,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
        };
        canvas.dispatchEvent(new WheelEvent("wheel", { ...at, bubbles: true, cancelable: true }));
      },
      { passive: false },
    );
  }

  /** The arrows on the focused `handle`: a step, five with Shift; « Entrée » validates. */
  private keys(handle: HTMLElement, step: (x: number, y: number) => void): void {
    handle.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.repeat) {
        e.preventDefault();
        this.ok();
        return;
      }
      const s = ARROWS[e.key];
      if (!s) return;
      e.preventDefault();
      this.touched = true;
      const n = e.shiftKey ? KEY_STEP * 5 : KEY_STEP;
      step(s[0] * n, s[1] * n);
    });
  }

  /** A pointer event's point in the map's container, read on its canvas (its own offset: no
   * page rect); null elsewhere. */
  private canvasPoint(e: PointerEvent): [number, number] | null {
    return e.target === this.map.getCanvas() ? [e.offsetX, e.offsetY] : null;
  }

  private toLngLat(p: [number, number]): [number, number] {
    const ll = this.map.unproject(p);
    return [ll.lng, ll.lat];
  }

  // --- the position -----------------------------------------------------------------------

  private lift: Lifted | null = null;
  /** With a mouse, where the camera is put (a phone's is the map's free centre). */
  private spot: [number, number] | null = null;
  private wasRough: boolean | null = null;
  /** The point last drawn. */
  private last: [number, number] | null = null;
  /** The server's answer for where the camera rests (null: moving, or not in yet). */
  private placed: Preview | null = null;

  /** The point on the ground under the camera: the one drawn, the one its field starts from,
   * the one sent. */
  private ground(): [number, number] {
    return this.spot ?? this.centre();
  }

  private enterPlace(): void {
    const map = this.map;
    const d = this.host.draft;
    const m = d.changes.move;
    // A new camera comes to the middle of the map as it is; else the map brings the one that stands
    // there to its middle. Neither zooms.
    const { fresh } = this.host;
    const at: [number, number] = fresh
      ? (this.meant ?? this.centre())
      : m
        ? [m.lon, m.lat]
        : d.cam.lngLat;
    const lift = new Lifted(
      map,
      this.over,
      d.adding ? null : { at: d.cam.lngLat, kind: String(d.cam.props.k ?? "unknown") },
      d.kindNow(),
    );
    this.lift = lift;
    const come = () => {
      if (!fresh || this.meant) this.glide({ center: at });
    };
    if (this.centred) {
      this.undo.push(slideMode(map));
      come();
      // A jump: MapLibre stops a camera animation on the touch events that follow.
      this.undo.push(
        this.taps(lift.grip, (to) => {
          map.jumpTo({ center: to });
          lift.land();
          lift.focus();
        }),
      );
      this.keys(lift.grip, (x, y) => this.steps.by(x, y));
      const held = (on: boolean) => () => lift.held(on);
      const [taken, left] = [held(true), held(false)];
      map.on("dragstart", taken);
      map.on("dragend", left);
      this.undo.push(() => map.off("dragstart", taken).off("dragend", left));
    } else {
      this.spot = at;
      const box = map.getContainer();
      box.dataset.goPlacing = "";
      this.undo.push(() => delete box.dataset.goPlacing);
      come();
      const put = (p: { x: number; y: number }, start: { x: number; y: number }) => {
        const room = this.room();
        const { x, y } = into(p, room);
        this.spot = this.toLngLat([x, y]);
        this.placeMoved();
        this.comeAlong(drift(p, start, room));
      };
      this.drags(
        lift.grip,
        () => map.project(this.ground()),
        put,
        (on) => {
          lift.held(on);
          if (on) box.dataset.goPlacing = "held";
          else {
            box.dataset.goPlacing = "";
            this.comeAlong([0, 0]);
            this.steps.end();
            this.keepClear();
          }
        },
      );
      this.undo.push(() => this.comeAlong([0, 0]));
      this.keys(lift.grip, (x, y) => {
        const p = map.project(this.ground());
        this.spot = this.toLngLat([p.x + x, p.y + y]);
        this.placeMoved();
        this.keepClear((dx, dy) => this.steps.to(dx, dy));
      });
      this.undo.push(
        this.taps(lift.grip, (to) => {
          this.spot = to;
          this.placeMoved();
          lift.land();
          lift.focus();
          this.keepClear();
        }),
      );
    }
    this.placeMoved();
    // The tiles of its field may come after it is taken up.
    const bare = () => lift.bare(this.field.empty);
    map.on("idle", bare);
    this.undo.push(() => map.off("idle", bare));
    lift.rise();
    lift.focus();
  }

  /** Where its point on the ground can be: the camera held is wholly in the free part of the map,
   * under neither the sheet nor the bar. */
  private room(): Box {
    const c = this.map.getContainer();
    const p = this.free();
    const free = {
      left: p.left,
      right: c.clientWidth - p.right,
      top: p.top,
      bottom: c.clientHeight - p.bottom,
    };
    return roomFor(free, this.reach());
  }

  private reach(): Reach {
    return { ...LIFT, over: overIt() };
  }

  /** The camera carried to the room's edge: the map comes along under the hand, at `v` (px/s), for
   * as long as the hand is there. */
  private speed: [number, number] = [0, 0];
  private steps: Steps;
  private frame = 0;
  private comeAlong(v: [number, number]): void {
    this.speed = v;
    if (this.frame || !(v[0] || v[1])) return;
    let was = performance.now();
    const step = (now: number) => {
      this.frame = 0;
      const [x, y] = this.speed;
      if (!this.alive || !(x || y)) return;
      const s = Math.min(0.05, Math.max(0, now - was) / 1000);
      was = now;
      this.frame = requestAnimationFrame(step);
      this.steps.by(x * s, y * s); // and the camera with it: onMove, regrip
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Put under a button, or out of the room by the arrows: the map brings it back into view, the
   * camera still on its point. */
  private keepClear(
    pan = (x: number, y: number) => {
      this.map.panBy([x, y], { duration: lessMotion() ? 0 : 250 });
    },
  ): void {
    const p = this.map.project(this.ground());
    const { x, y } = clearOf(p, this.reach(), this.room(), floating(this.map));
    if (Math.hypot(x - p.x, y - p.y) > 0.5) pan(p.x - x, p.y - y);
  }

  /** The server's answer for where the camera rests now; null: not in, or it moves. */
  place(): Preview | null {
    return this.placed;
  }

  /** Where the camera is put: the server's place once in, else the point on the ground. */
  private placedAt(): [number, number] {
    return this.placed?.position ?? this.ground();
  }

  /** How far it is from where it stands today (0 for a new camera, which comes from nowhere). */
  private away(): number {
    const d = this.host.draft;
    return d.adding ? 0 : metresBetween(d.cam.lngLat, this.ground());
  }

  /** A move too far from the camera: none for an add, placed anywhere in the region. */
  private far(): boolean {
    return this.away() > this.host.moveMax;
  }

  /** Not moved: nothing to validate (a move already in the draft may be taken back). */
  private still(): boolean {
    const d = this.host.draft;
    return !d.adding && !d.changes.move && this.away() < SAME_M;
  }

  /** The camera and what it carries drawn on its point; the point changed, its field asked. */
  private placeMoved(): void {
    const at = this.ground();
    this.lift?.draw(at);
    this.field.follow(at);
    const rough = this.rough();
    if (rough !== this.wasRough) {
      this.wasRough = rough;
      this.host.rough?.(rough);
      this.placeStatus();
    }
    if (this.last && this.last[0] === at[0] && this.last[1] === at[1]) return;
    this.last = at;
    this.placed = null;
    this.placeSaid();
    this.tellSoon();
    // The device's own field on its way, the server's once it rests.
    if (this.away() >= SAME_M || this.host.draft.adding) this.field.show(at);
    else this.field.unshow();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.askPlace(at), DEBOUNCE_MS);
  }

  private async askPlace(at: [number, number]): Promise<void> {
    const r = await this.field.ask(at);
    if (!this.alive) return;
    this.lift?.bare(this.field.empty);
    if (!r || this.last !== at) return;
    this.placed = r;
    this.host.placed?.();
    this.tell();
  }

  /** « valider » waits only for a move too far, or out of the region; from afar the camera is put all
   * the same. */
  private placeSaid(): void {
    this.said = this.far()
      ? t("go.modifier.map.too_far", { max: this.host.moveMax })
      : this.problem
        ? t(`go.modifier.map.field.${this.problem}`)
        : this.rough() && !this.host.rough
          ? t("go.modifier.map.zoom")
          : "";
  }

  /** From afar, a finger or a mouse is metres off; nothing of it where no map is drawn. */
  private rough(): boolean {
    return !blind() && this.map.getZoom() < this.host.fineFrom - 0.01;
  }

  private placeStatus(): void {
    this.placeSaid();
    this.tell();
  }

  /** The place in `d` (no move when it stays where it is); false: too far. */
  private here(d: Draft): boolean {
    const [lon, lat] = this.ground();
    const at = this.placed?.position ?? ([lon, lat] as [number, number]);
    // An add keeps its place whatever happens: the send makes the camera from it.
    if (d.adding) {
      d.cam.lngLat = at;
      d.setMove({ lon, lat, at, m: 0 });
      return true;
    }
    const m = metresBetween(d.cam.lngLat, at);
    if (m > this.host.moveMax) return false;
    d.setMove(m < SAME_M ? undefined : { lon, lat, at, m });
    return true;
  }

  // --- the direction ----------------------------------------------------------------------

  private enterAim(): void {
    const map = this.map;
    const centred = this.centred;
    const target = document.createElement("button");
    target.type = "button";
    target.className = "tg9";
    target.dataset.go = "modifier.target";
    target.setAttribute("aria-label", t("go.modifier.map.target"));
    if (centred) target.dataset.centred = "true";
    const s = svgEl("svg", { viewBox: "-22 -22 44 44", "aria-hidden": "true", focusable: "false" });
    s.append(
      svgEl("circle", { cx: 0, cy: 0, r: 13 }),
      svgEl("path", { d: "M0 -20v12M0 8v12M-20 0h12M8 0h12" }),
    );
    target.append(s);
    const tag = el("span", "aimt", "modifier.tag");
    tag.setAttribute("aria-hidden", "true");
    tag.hidden = true;
    this.mark = cameraMark(this.host.draft.kindNow());
    const svg = svgEl("svg", { class: "ln9", "aria-hidden": "true" });
    this.ray.style.display = "none";
    svg.append(this.ray);
    this.over.append(svg, this.mark, target, tag);
    this.target = target;
    this.tag = tag;
    this.aim = { at: null, known: null, following: !centred, centred };
    this.undo.push(centred ? this.centredInput(target) : this.pointerInput(target));
    if (centred) this.undo.push(slideMode(map));
    // A direction already said (the draft's, or the camera's): the target along it; a phone
    // centres the map there, else on the camera (« Visez plus loin… » until it slides).
    const d = this.host.draft;
    const c = d.changes.direction;
    const deg = typeof c === "number" ? c : d.adding ? -1 : Number(d.cam.props.d ?? -1);
    const ahead = deg >= 0 ? along(this.origin(), deg, TARGET_M) : null;
    this.lookAt(ahead);
    this.aim.known = ahead;
    if (centred) this.aim.at = this.centre();
    else if (ahead) {
      this.aim.at = ahead;
      this.aim.following = false;
    }
    this.placeMark();
    this.drawAim();
    this.aimChanged();
    target.focus({ preventScroll: true });
  }

  /** The camera and its target (none known: the camera alone) where both are seen. No zoom but the
   * little the target needs to stand direction.min_target_px from the camera; a phone's target is
   * the map's middle, a wide screen's map moves only for what is out of sight. */
  private lookAt(ahead: [number, number] | null): void {
    const { map } = this;
    const from = this.origin();
    const px = (to: [number, number]) => {
      const [a, b] = [map.project(from), map.project(to)];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    // A hair more: at the very distance, a pixel rounded would say « too close ».
    const least = (this.host.draft.q.min_target_px ?? 48) * 1.02;
    const closer = ahead ? Math.max(0, Math.log2(least / px(ahead))) : 0;
    const zoom = closer ? { zoom: map.getZoom() + closer } : {};
    if (this.centred) {
      this.glide({ center: ahead ?? from, ...zoom });
      return;
    }
    const { clientWidth, clientHeight } = map.getContainer();
    const pad = this.free();
    const seen = [from, ...(ahead ? [ahead] : [])].every((at) => {
      const { x, y } = map.project(at);
      const { side, over, under } = AIMED;
      return (
        x > pad.left + side &&
        x < clientWidth - pad.right - side &&
        y > pad.top + over &&
        y < clientHeight - pad.bottom - under
      );
    });
    if (closer || !seen) this.glide({ center: from, ...zoom });
  }

  /** A mouse: the target follows it until a click poses it; a finger: a tap poses it; a drag
   * on the target moves it; the arrows on the focused target. Returns what removes the
   * listeners. */
  private pointerInput(target: HTMLElement): () => void {
    const map = this.map;
    const canvas = map.getCanvasContainer();
    const from = () => map.project(this.aim?.at ?? this.centre());
    const pose = (at: [number, number]) => {
      if (this.aim) this.aim.following = false;
      this.aimAt(at);
    };
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons || !this.aim?.following) return;
      const p = this.canvasPoint(e);
      if (!p) return;
      this.touched = true;
      this.aimAt(this.toLngLat(p));
    };
    // Off the map before it was posed: no direction said, none shown.
    const box = map.getContainer();
    const off = () => {
      if (!this.aim?.following || !this.aim.at) return;
      this.aim.at = null;
      this.drawAim();
      this.aimChanged();
    };
    canvas.addEventListener("pointermove", hover);
    box.addEventListener("pointerleave", off);
    this.drags(target, from, (p) => pose(this.toLngLat([p.x, p.y])));
    this.keys(target, (x, y) => {
      const p = from();
      pose(this.toLngLat([p.x + x, p.y + y]));
    });
    const taps = this.taps(target, pose);
    return () => {
      canvas.removeEventListener("pointermove", hover);
      box.removeEventListener("pointerleave", off);
      taps();
    };
  }

  /** A phone: the map slides under the fixed target (MapLibre's own pan and pinch); a tap
   * brings the point tapped under it; the arrows on the focused target move the map by a
   * step. Returns what removes the listeners. */
  private centredInput(target: HTMLElement): () => void {
    const map = this.map;
    this.keys(target, (x, y) => this.steps.by(x, y));
    // A jump: MapLibre stops a camera animation on the touch events that follow.
    return this.taps(target, (at) => map.jumpTo({ center: at }));
  }

  /** The target is `at`: drawn, said, the field aimed that way once it stops. */
  private aimAt(at: [number, number]): void {
    if (!this.aim) return;
    const was = this.aim.at;
    this.aim.at = at;
    this.drawAim();
    if (was && was[0] === at[0] && was[1] === at[1]) this.aimStatus();
    else this.aimChanged();
  }

  /** The bearing from the camera to the target; null before it is anywhere, or too close (a
   * finger's error would swing it). */
  private aimBearing(): number | null {
    const at = this.aim?.at;
    if (!at || this.tooClose(at)) return null;
    return bearing(this.origin(), at);
  }

  /** Closer to the camera than direction.min_target_px on the screen, whatever the zoom; a
   * build before it: min_target_m. */
  private tooClose(at: [number, number]): boolean {
    const q = this.host.draft.q;
    const px = q.min_target_px;
    if (px === undefined) return metresBetween(this.origin(), at) < q.min_target_m;
    const a = this.map.project(this.origin());
    const b = this.map.project(at);
    return Math.hypot(a.x - b.x, a.y - b.y) < px;
  }

  /** « valider »: a target posed (not one following the mouse on its way to the button), far
   * enough from the camera. */
  private aimPosed(): boolean {
    return this.aim !== null && !this.aim.following && this.aimBearing() !== null;
  }

  /** The target (the map's centre until posed), the dotted aim from the camera, the tag. */
  private drawAim(): void {
    const a = this.aim;
    if (!a || !this.target || !this.tag) return;
    const at = a.at ?? this.centre();
    const p = placeOnMap(this.map, this.target, at, "translate(-50%, -50%)");
    this.target.dataset.posed = String(a.at !== null);
    if (a.at) {
      const o = this.map.project(this.origin());
      this.ray.setAttribute("x1", String(o.x));
      this.ray.setAttribute("y1", String(o.y));
      this.ray.setAttribute("x2", String(p.x));
      this.ray.setAttribute("y2", String(p.y));
      this.ray.style.display = "";
    } else this.ray.style.display = "none";
    this.placeTag();
  }

  /** The bearing beside the target, on the side away from the camera (room.ts tagSpot). */
  private placeTag(): void {
    const at = this.aim?.at;
    if (!at || !this.tag || this.tag.hidden) return;
    const { map, tag } = this;
    const pad = this.free();
    const spot = tagSpot(
      map.project(at),
      map.project(this.origin()),
      { w: tag.offsetWidth, h: tag.offsetHeight },
      {
        left: pad.left + 4,
        right: mapWidth(map) - pad.right - 4,
        top: pad.top,
        bottom: map.getContainer().clientHeight - pad.bottom,
      },
    );
    tag.dataset.side = spot.side;
    tag.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
  }

  /** The target moved: the status, the field aimed that way once it stops. */
  private aimChanged(): void {
    this.field.abort(); // the field for a target left behind, and what it said
    this.problem = null;
    this.aimStatus();
    clearTimeout(this.timer);
    const asked = (): number | null => {
      const { at, known } = this.aim ?? {};
      const own = at && known && metresBetween(at, known) < SAME_M;
      return own ? null : this.aimBearing();
    };
    // The device's own field on the way, the server's once the target rests.
    const now = asked();
    if (now !== null) this.field.show(undefined, now);
    this.timer = window.setTimeout(() => {
      const deg = asked();
      if (deg !== null) void this.field.ask(undefined, deg);
      else this.field.none(); // no target yet, too close, or where it looks already
    }, DEBOUNCE_MS);
  }

  private aimStatus(): void {
    const a = this.aim;
    if (!a || !this.target || !this.tag) return;
    const deg = this.aimBearing();
    const text = deg === null ? "" : t("go.modifier.map.tag", { deg, dir: compassWord(deg) });
    this.tag.textContent = text;
    this.tag.hidden = deg === null;
    this.placeTag();
    // Too close: « valider » waits; else what the last answer said (« valider » does not).
    const why = deg === null ? (a.at && this.touched ? "closer" : "") : (this.problem ?? "");
    this.said = !why
      ? ""
      : why === "closer"
        ? t("go.modifier.map.closer")
        : t(`go.modifier.map.field.${why}`);
    this.target.setAttribute(
      "aria-label",
      deg === null
        ? t("go.modifier.map.target")
        : `${t("go.modifier.map.target")} ${t("go.modifier.map.value", { deg, dir: compassWord(deg) })}`,
    );
    this.tell();
  }
}
