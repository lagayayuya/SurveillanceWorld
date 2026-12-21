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
// - position: the map slides under the pin, fixed at the map's free centre (the point the send
//   carries: the map's centre with the sheet's padding, as the old editor's); the server's
//   place asked as soon as it stops; always free (no magnet: « Placing a camera is always
//   free… »); « valider » waits only for a move too far (rules/participation.yaml move_max_m)
//   or out of the region. Once validated the pin stays on the proposed place until the draft
//   is sent or dropped (ProposedPin).
// The sheet's side (the draft, the looks, the focus) is modifier.ts's.
import type { GeoJSONSource, LayerSpecification, Map as MlMap, PaddingOptions } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { KINDS, type Kind } from "../../icons.ts";
import { isPhone } from "../../layout.ts";
import { ApiError, call, isNetworkError, type Preview } from "../../participate/api.ts";
import { bearing } from "../../participate/complete.ts";
import { metresBetween } from "../../participate/onsite.ts";
import { mapWidth, overMap, placeOnMap } from "../../participate/overlay.ts";
import { dimAround, paddingFollower, slideMode } from "../../participate/slide.ts";
import { palette } from "../../theme.ts";
import { type Mounted, mount, View } from "../dc.ts";
import { stickerSvg } from "../stickers.ts";
import type { Draft } from "./draft.ts";
import "./carte.css";
import template from "./carte.html?raw";

// The old editor's (participate/modify.ts), kept as they are.
const MAP_ZOOM = 19;
const DEBOUNCE_MS = 150;
/** The target posed by default along a known direction, and its keyboard steps (px). */
const TARGET_M = 20;
const KEY_STEP = 8;
/** A tap or a click on the map: a press that moves less than this and ends sooner. */
const TAP_PX = 8;
const TAP_MS = 600;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** The room the bearing's tag needs on the target's right (px). */
const TAG_ROOM = 170;
/** A field asked this long ago is said slow (the answer is still drawn when it comes). */
const SLOW_MS = 3000;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const FIELD = "go-carte-field";
const POSSIBLE = "go-carte-possible";
const LEVELS = [1, 2, 3] as const;
/** The levels' outlines: détecte dotted, reconnaît dashed, identifie solid. */
const DASH: Record<1 | 2 | 3, number[] | null> = { 1: [0, 2], 2: [3, 2], 3: null };
/** The field goes under the first of these the style has (the streets and their names). */
const UNDER = ["buildings", "streets", "portions"];
const FILL_OPACITY = 0.55;
const POSSIBLE_OPACITY = 0.1;
const POSSIBLE_WIDTH = 1.5;
const POSSIBLE_DASH = [0, 2.5];
/** A position less than this from the served one is no move. */
const SAME_M = 0.1;
const SVG = "http://www.w3.org/2000/svg";

/** Why no field is drawn (fr.json go.modifier.map.field.*). */
type Problem = "outside" | "offline" | "error" | "busy" | "slow" | "blocked" | "inside";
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
  /** The rules' farthest move (m). */
  moveMax: number;
  /** « rue … · à 6 m »: a move in the sheet's words. */
  moved(at: [number, number], m: number): string;
};

const known = <T>(v: T | "unknown" | undefined): T | undefined => (v === "unknown" ? undefined : v);

/** The point `m` metres from `from` towards `deg` (degrees from north). */
function along(from: [number, number], deg: number, m: number): [number, number] {
  const rad = Math.PI / 180;
  const dLat = (m * Math.cos(deg * rad)) / 111_320;
  const dLon = (m * Math.sin(deg * rad)) / (111_320 * Math.cos(from[1] * rad));
  return [from[0] + dLon, from[1] + dLat];
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function el(tag: string, cls: string, go?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (go) e.dataset.go = go;
  return e;
}

/** The bearing in the sheet's words: « 204° », « sud-ouest ». */
export const compassWord = (deg: number): string =>
  t(`go.fiche.compass.${Math.round(deg / 45) % 8}`);

/** The camera's mark where the field starts (G-Viser `.mk7.sel`: its sticker, four corners). */
/** The pin (G-Modif-position .pin7), its tip on its point; a 2 px mark there (the benches'
 * measure). */
function pinMark(): HTMLElement {
  const pin = el("span", "pin7", "modifier.pin");
  pin.setAttribute("aria-hidden", "true");
  const s = svgEl("svg", { viewBox: "0 0 34 46", width: 34, height: 46 });
  s.append(
    svgEl("path", { d: "M17 44C7 30 2 23 2 16a15 15 0 0130 0c0 7-5 14-15 28z" }),
    svgEl("circle", { cx: 17, cy: 16, r: 5 }),
  );
  pin.append(s, el("i", "tip", "modifier.pin-tip"));
  return pin;
}

/** The place a validated move proposes, on the map until the draft is sent or dropped. */
export class ProposedPin {
  private over = el("div", "go go-carte-over");
  private pin = pinMark();
  private at: [number, number] | null = null;
  constructor(private map: MlMap) {
    this.over.append(this.pin);
    this.over.hidden = true;
    overMap(map, this.over);
    map.on("move", this.place);
  }
  /** Shown at `at` (null: hidden). */
  show(at: [number, number] | null): void {
    this.at = at;
    this.over.hidden = at === null;
    this.place();
  }
  remove(): void {
    this.map.off("move", this.place);
    this.over.remove();
  }
  private place = (): void => {
    if (this.at) placeOnMap(this.map, this.pin, this.at);
  };
}

function cameraMark(kind: string): HTMLElement {
  const mark = el("span", "mk7 sel", "modifier.map-camera");
  mark.setAttribute("aria-hidden", "true");
  const k = (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "unknown";
  const sk = stickerSvg(k, { size: 54 });
  sk.classList.add("sk");
  mark.append(sk);
  for (const c of ["tl", "tr", "bl", "br"]) mark.append(el("i", `c ${c}`));
  return mark;
}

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
  private lineSvg: SVGSVGElement;
  private ray: SVGLineElement;
  private target: HTMLButtonElement | null = null;
  private tag: HTMLElement | null = null;
  private mark: HTMLElement | null = null;
  private aim: Aim | null = null;
  private problem: Problem | null = null;
  private field: GeoJSON.FeatureCollection = EMPTY;
  private possible: GeoJSON.FeatureCollection = EMPTY;
  private inflight: AbortController | null = null;
  private timer = 0;
  private alive = true;
  private saved: PaddingOptions;
  private undo: (() => void)[] = [];
  private said = "";

  constructor(
    private host: MapHost,
    line: MapLine,
    private slot: HTMLElement,
  ) {
    this.line = line;
    this.map = host.map;
    const map = this.map;
    if (isPhone()) host.half();
    this.saved = map.getPadding();
    this.undo.push(dimAround(map));
    this.addLayers();
    this.over = el("div", "go go-carte-over");
    this.lineSvg = svgEl("svg", { class: "ln9", "aria-hidden": "true" });
    this.ray = svgEl("line", { class: line === "direction" ? "aim" : "mv" });
    this.ray.style.display = "none";
    this.lineSvg.append(this.ray);
    this.over.append(this.lineSvg);
    overMap(map, this.over);
    // The padding follows the sheet (a phone's moves to half, a status line appears).
    const follow = paddingFollower(
      map,
      () => (this.alive ? this.padding() : null),
      () => this.onMove(),
    );
    const panel = this.panel;
    if (panel) {
      // The sheet resized (a phone's brought to half): the padding, and the block in view.
      const ro = new ResizeObserver(() => {
        follow();
        this.reveal();
      });
      ro.observe(panel);
      this.undo.push(() => ro.disconnect());
    }
    map.setPadding(this.padding());
    map.on("move", this.onMove);
    this.undo.push(() => map.off("move", this.onMove));
    this.block = mount(slot, BlockView, { mode: this as MapMode }, template);
    if (line === "direction") this.enterAim();
    else this.enterPlace();
    this.reveal();
  }

  /** The line and its block in view in the sheet (a phone's half): its buttons on the screen. */
  private reveal(): void {
    if (!this.alive) return;
    this.slot.closest("li")?.scrollIntoView({ block: "nearest" });
    this.slot.scrollIntoView({ block: "nearest" });
  }

  /** Everything the mode put on the map taken back; the map's padding as it was, the point at
   * its free centre kept where it is on the screen. */
  close(): void {
    if (!this.alive) return;
    this.alive = false;
    clearTimeout(this.timer);
    this.inflight?.abort();
    for (const f of this.undo.splice(0).reverse()) f();
    const map = this.map;
    for (const id of this.layerIds()) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of [FIELD, POSSIBLE]) if (map.getSource(id)) map.removeSource(id);
    this.over.remove();
    this.block.unmount();
    const c = map.getContainer();
    const s = { top: 0, bottom: 0, left: 0, right: 0, ...this.saved };
    const x = s.left + (c.clientWidth - s.left - s.right) / 2;
    const y = s.top + (c.clientHeight - s.top - s.bottom) / 2;
    map.jumpTo({ center: map.unproject([x, y]), padding: s });
  }

  /** The sheet (the shell's panel; on a phone its bottom sheet). */
  private get panel(): HTMLElement | null {
    return this.slot.closest<HTMLElement>("[data-go='shell.panel']");
  }

  /** The part of the map the bar and the sheet leave free, as the old editor's padding():
   * from their own layout sizes (offsetHeight, offsetWidth, the sheet's computed bottom),
   * never a page rect (short of the visual viewport's offset on an iPhone's zoomed page). */
  private padding(): PaddingOptions {
    const bar = document.querySelector<HTMLElement>("[data-go='shell.bar']");
    const top = (bar?.offsetHeight ?? 0) + 8;
    const panel = this.panel;
    if (!panel) return { top, bottom: 0, left: 0, right: 0 };
    if (isPhone()) {
      const gap = Number.parseFloat(getComputedStyle(panel).bottom) || 0;
      return { top, bottom: panel.offsetHeight + gap + 8, left: 0, right: 0 };
    }
    return { top, bottom: 0, left: 0, right: panel.offsetWidth + 30 };
  }

  // --- what the block reads -------------------------------------------------------------

  bearingNow(): number | null {
    return this.line === "direction" ? this.aimBearing() : null;
  }

  ready(): boolean {
    if (this.line === "position") return !this.far() && this.problem !== "outside";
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
    if (!this.alive) return;
    if (this.line === "position") {
      this.here();
      return;
    }
    const deg = this.aimBearing();
    if (deg === null || !this.aimPosed()) return;
    this.host.draft.setDirection(deg);
    this.host.done();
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
    if (this.line === "position") {
      this.placeMoved();
      return;
    }
    this.placeMark();
    const a = this.aim;
    if (!a) return;
    if (a.centred) this.aimAt(this.centre());
    else {
      this.drawAim();
      this.aimStatus(); // a zoom changes the target's distance on the screen
    }
  };

  private centre(): [number, number] {
    const c = this.map.getCenter();
    return [c.lng, c.lat];
  }

  private origin(): [number, number] {
    return this.host.draft.origin();
  }

  private placeMark(): void {
    if (this.mark) placeOnMap(this.map, this.mark, this.origin(), "translate(-50%, -50%)");
  }

  /** The field the send gives, by level as the map draws it, under the streets and their
   * names; the possible field (no direction known yet) dotted and light. */
  private addLayers(): void {
    const map = this.map;
    for (const id of [FIELD, POSSIBLE])
      if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
    const p = palette();
    const below =
      UNDER.find((id) => map.getLayer(id)) ??
      map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    const style = getComputedStyle(document.documentElement);
    for (const lv of LEVELS) {
      const dash = DASH[lv];
      map.addLayer(
        {
          id: `${FIELD}-${lv}-line`,
          type: "line",
          source: FIELD,
          filter: ["==", ["get", "lv"], lv],
          layout: { "line-join": "round", "line-cap": dash?.[0] === 0 ? "round" : "butt" },
          paint: {
            "line-color": p.fieldLine,
            "line-width": 3.2,
            ...(dash ? { "line-dasharray": ["literal", dash] } : {}),
          },
        } as LayerSpecification,
        below,
      );
      const pattern = `punk-field-${lv}`;
      const ground = style.getPropertyValue(`--map-field-${lv}`).trim();
      const paint = map.hasImage(pattern)
        ? { "fill-pattern": pattern, "fill-opacity": FILL_OPACITY }
        : ground
          ? { "fill-color": ground, "fill-opacity": FILL_OPACITY }
          : { "fill-color": p.field, "fill-opacity": 0.1 + 0.04 * lv };
      map.addLayer(
        {
          id: `${FIELD}-${lv}`,
          type: "fill",
          source: FIELD,
          filter: ["==", ["get", "lv"], lv],
          paint,
        } as LayerSpecification,
        below,
      );
    }
    map.addLayer(
      {
        id: POSSIBLE,
        type: "fill",
        source: POSSIBLE,
        paint: { "fill-color": p.field, "fill-opacity": POSSIBLE_OPACITY },
      },
      below,
    );
    map.addLayer(
      {
        id: `${POSSIBLE}-line`,
        type: "line",
        source: POSSIBLE,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": p.fieldLine,
          "line-width": POSSIBLE_WIDTH,
          "line-dasharray": ["literal", POSSIBLE_DASH],
        },
      } as LayerSpecification,
      below,
    );
  }

  private layerIds(): string[] {
    return [
      ...LEVELS.flatMap((lv) => [`${FIELD}-${lv}-line`, `${FIELD}-${lv}`]),
      POSSIBLE,
      `${POSSIBLE}-line`,
    ];
  }

  private set(id: string, data: GeoJSON.FeatureCollection): void {
    (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }

  /** The body /api/modify/preview reads: the camera, where the draft puts it (`at`: the pin
   * being placed), its answers (`direction`: the one being aimed). */
  private previewBody(at?: [number, number], direction?: number) {
    const c = this.host.draft.changes;
    const where = at ?? (c.move ? ([c.move.lon, c.move.lat] as [number, number]) : null);
    // An add: the camera does not exist yet, the point alone (the old editor's body).
    if (this.host.draft.adding) {
      const [lon, lat] = where ?? this.host.draft.cam.lngLat;
      return {
        add: true,
        lon,
        lat,
        shape: known(c.shape),
        direction: direction ?? (typeof c.direction === "number" ? c.direction : undefined),
        height: known(c.height),
        tilt: known(c.tilt),
      };
    }
    return {
      camera: this.host.draft.cam.id,
      ...(where ? { lon: where[0], lat: where[1], placement: "free" } : {}),
      shape: known(c.shape),
      direction: direction ?? (typeof c.direction === "number" ? c.direction : undefined),
      height: known(c.height),
      tilt: known(c.tilt),
    };
  }

  /** Whether the field is drawn: its direction known (the one being aimed; else the draft's,
   * or the camera's own), or none asked of its kind. Else the possible field. */
  private aimed(aiming?: number): boolean {
    const d = this.host.draft;
    if (aiming !== undefined || !d.aims()) return true;
    const c = d.changes.direction;
    if (c !== undefined) return c !== "not_visible";
    return !d.adding && Number(d.cam.props.d ?? -1) >= 0;
  }

  /** The field the send gives, as the build would draw it once validated. */
  protected async preview(at?: [number, number], direction?: number): Promise<Preview | null> {
    this.inflight?.abort();
    const ctrl = new AbortController();
    this.inflight = ctrl;
    const slow = window.setTimeout(() => this.why("slow"), SLOW_MS);
    try {
      const r = await call<Preview>(
        "POST",
        "/api/modify/preview",
        this.previewBody(at, direction),
        ctrl.signal,
      );
      if (ctrl.signal.aborted || !this.alive) return null;
      const est = this.host.est();
      this.field = {
        type: "FeatureCollection",
        features: (r.bands?.features ?? []).filter((f) => f.properties?.b === est),
      };
      const shown = this.aimed(direction);
      this.set(FIELD, shown ? this.field : EMPTY);
      if (!shown)
        this.possible = {
          type: "FeatureCollection",
          features: this.field.features.filter((f) => f.properties?.lv === 1),
        };
      this.set(POSSIBLE, shown ? EMPTY : this.possible);
      // Aimed, and nothing to draw: a wall in the way, or the camera inside a building.
      const none = shown && !this.field.features.length;
      this.why(none ? (r.inside_footprint ? "inside" : "blocked") : null);
      return r;
    } catch (e) {
      if (ctrl.signal.aborted || !this.alive) return null;
      this.set(FIELD, EMPTY);
      this.set(POSSIBLE, EMPTY);
      const code = e instanceof ApiError ? e.code : "";
      // Too far: the position's own check says it (the move's rule, the same on both sides).
      if (code === "too_far") {
        this.why(null);
        return null;
      }
      this.why(
        code === "outside_region"
          ? "outside"
          : e instanceof ApiError && e.status === 429
            ? "busy"
            : isNetworkError(e)
              ? "offline"
              : "error",
      );
      return null;
    } finally {
      clearTimeout(slow);
    }
  }

  /** Why there is no field (null: nothing to say), said in the block's status line. */
  private why(problem: Problem | null): void {
    this.problem = problem;
    this.status();
  }

  protected status(): void {
    if (this.line === "position") this.placeStatus();
    else this.aimStatus();
  }

  /** The block and the row say what changed (the row only when its words do). */
  private told = "";
  private tell(): void {
    this.block?.update();
    const live = this.live() ?? "";
    if (live === this.told) return;
    this.told = live;
    this.host.changed();
  }

  // --- the position -----------------------------------------------------------------------

  private pin: HTMLElement | null = null;
  /** The server's answer for where the pin rests (null: moving, or not in yet). */
  private placed: Preview | null = null;

  private enterPlace(): void {
    const map = this.map;
    this.undo.push(slideMode(map));
    const m = this.host.draft.changes.move;
    const at: [number, number] = m ? [m.lon, m.lat] : this.host.draft.cam.lngLat;
    map.jumpTo({ center: at, zoom: Math.max(map.getZoom(), MAP_ZOOM) });
    this.pin = pinMark();
    this.over.append(this.pin);
    this.placeMoved();
    this.slot.querySelector<HTMLElement>("[data-go='modifier.map-ok']")?.focus({
      preventScroll: true,
    });
  }

  /** Where the pin stands: the server's place once in, else the map's free centre. */
  private placedAt(): [number, number] {
    return this.placed?.position ?? this.centre();
  }

  /** A move too far from the camera: none for an add, placed anywhere in the region. */
  private far(): boolean {
    if (this.host.draft.adding) return false;
    return metresBetween(this.host.draft.cam.lngLat, this.centre()) > this.host.moveMax;
  }

  /** The pin follows the map; once it stops, the server places it and draws the field. */
  private placeMoved(): void {
    // An answer still on its way is about a point the pin has left.
    this.inflight?.abort();
    this.placed = null;
    this.drawPin(this.centre());
    this.placeStatus();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(async () => {
      const r = await this.preview(this.centre());
      if (!r || !this.alive) return;
      this.placed = r;
      if (r.position) this.drawPin(r.position);
      this.tell();
    }, DEBOUNCE_MS);
  }

  /** The pin on `at`, the dashed move from where the camera is. */
  private drawPin(at: [number, number]): void {
    if (!this.pin) return;
    const p = placeOnMap(this.map, this.pin, at);
    this.pin.dataset.lng = String(at[0]);
    this.pin.dataset.lat = String(at[1]);
    const o = this.map.project(this.host.draft.cam.lngLat);
    this.ray.setAttribute("x1", String(o.x));
    this.ray.setAttribute("y1", String(o.y));
    this.ray.setAttribute("x2", String(p.x));
    this.ray.setAttribute("y2", String(p.y));
    // An add moves from nowhere: no dashed line.
    this.ray.style.display = this.host.draft.adding ? "none" : "";
  }

  /** « valider » waits only for a move too far, or out of the region. */
  private placeStatus(): void {
    this.said = this.far()
      ? t("go.modifier.map.too_far", { max: this.host.moveMax })
      : this.problem
        ? t(`go.modifier.map.field.${this.problem}`)
        : "";
    this.tell();
  }

  /** « valider »: the move kept in the draft (none when it stays where it is). */
  private here(): void {
    if (!this.ready()) return;
    const [lon, lat] = this.centre();
    const at = this.placed?.position ?? ([lon, lat] as [number, number]);
    const d = this.host.draft;
    // An add keeps its place whatever happens: the send makes the camera from it.
    if (d.adding) {
      d.cam.lngLat = at;
      d.setMove({ lon, lat, at, m: 0 });
      this.host.done();
      return;
    }
    const m = metresBetween(d.cam.lngLat, at);
    if (m > this.host.moveMax) return;
    d.setMove(m < SAME_M ? undefined : { lon, lat, at, m });
    this.host.done();
  }

  // --- the direction ----------------------------------------------------------------------

  private enterAim(): void {
    const map = this.map;
    const centred = isPhone();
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
    this.over.append(this.mark, target, tag);
    this.target = target;
    this.tag = tag;
    this.aim = { at: null, following: !centred, centred };
    this.undo.push(centred ? this.centredInput(target) : this.pointerInput(target));
    if (centred) this.undo.push(slideMode(map));
    // A direction already said (the draft's, or the camera's): the target along it; a phone
    // centres the map there, else on the camera (« Visez plus loin… » until it slides).
    const d = this.host.draft;
    const c = d.changes.direction;
    const deg = typeof c === "number" ? c : d.adding ? -1 : Number(d.cam.props.d ?? -1);
    const ahead = deg >= 0 ? along(this.origin(), deg, TARGET_M) : null;
    const zoom = Math.max(map.getZoom(), MAP_ZOOM);
    map.jumpTo({ center: centred ? (ahead ?? this.origin()) : this.origin(), zoom });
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

  /** The container's point of a pointer event on the map's canvas (its own offset: no page
   * rect); null elsewhere. */
  private canvasPoint(e: PointerEvent): [number, number] | null {
    return e.target === this.map.getCanvas() ? [e.offsetX, e.offsetY] : null;
  }

  private toLngLat(p: [number, number]): [number, number] {
    const ll = this.map.unproject(p);
    return [ll.lng, ll.lat];
  }

  /** A mouse: the target follows it until a click poses it; a finger: a tap poses it; a drag
   * on the target moves it (by the pointer's deltas from where it stood); the arrows on the
   * focused target. Returns what removes the listeners. */
  private pointerInput(target: HTMLElement): () => void {
    const map = this.map;
    const canvas = map.getCanvasContainer();
    let press: { id: number; x: number; y: number; t: number } | null = null;
    const pose = (at: [number, number]) => this.aimAt(at);
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.buttons || !this.aim?.following) return;
      const p = this.canvasPoint(e);
      if (p) pose(this.toLngLat(p));
    };
    const pressed = (e: PointerEvent) => {
      if (e.isPrimary) press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    };
    const released = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (!p || p.id !== e.pointerId || !this.aim) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_PX || e.timeStamp - p.t > TAP_MS)
        return;
      const at = this.canvasPoint(e);
      if (!at) return;
      this.aim.following = false;
      pose(this.toLngLat(at));
    };
    let drag: { id: number; x: number; y: number; from: { x: number; y: number } } | null = null;
    const down = (e: PointerEvent) => {
      if (!this.aim) return;
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      const from = map.project(this.aim.at ?? this.centre());
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from };
      this.aim.following = false;
      pose(this.toLngLat([from.x, from.y]));
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id || !this.aim) return;
      pose(this.toLngLat([drag.from.x + e.clientX - drag.x, drag.from.y + e.clientY - drag.y]));
    };
    const up = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
    };
    const key = (e: KeyboardEvent) => {
      const s = ARROWS[e.key];
      if (!s || !this.aim) return;
      e.preventDefault();
      const n = e.shiftKey ? KEY_STEP * 5 : KEY_STEP;
      const from = map.project(this.aim.at ?? this.centre());
      this.aim.following = false;
      pose(this.toLngLat([from.x + s[0] * n, from.y + s[1] * n]));
    };
    canvas.addEventListener("pointermove", hover);
    canvas.addEventListener("pointerdown", pressed);
    canvas.addEventListener("pointerup", released);
    target.addEventListener("pointerdown", down);
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
    target.addEventListener("keydown", key);
    return () => {
      canvas.removeEventListener("pointermove", hover);
      canvas.removeEventListener("pointerdown", pressed);
      canvas.removeEventListener("pointerup", released);
    };
  }

  /** A phone: the map slides under the fixed target (MapLibre's own pan and pinch); a tap
   * brings the point tapped under it; the arrows on the focused target move the map by a
   * step. Returns what removes the listeners. */
  private centredInput(target: HTMLElement): () => void {
    const map = this.map;
    const canvas = map.getCanvasContainer();
    let press: { id: number; x: number; y: number; t: number } | null = null;
    const pressed = (e: PointerEvent) => {
      if (e.isPrimary) press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    };
    const released = (e: PointerEvent) => {
      const p = press;
      press = null;
      if (!p || p.id !== e.pointerId || !this.aim) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_PX || e.timeStamp - p.t > TAP_MS)
        return;
      const at = this.canvasPoint(e);
      // A jump: MapLibre stops a camera animation on the touch events that follow.
      if (at) map.jumpTo({ center: this.toLngLat(at) });
    };
    const key = (e: KeyboardEvent) => {
      const s = ARROWS[e.key];
      if (!s) return;
      e.preventDefault();
      const n = e.shiftKey ? KEY_STEP * 5 : KEY_STEP;
      map.panBy([s[0] * n, s[1] * n], { duration: 0 });
    };
    canvas.addEventListener("pointerdown", pressed);
    canvas.addEventListener("pointerup", released);
    target.addEventListener("keydown", key);
    return () => {
      canvas.removeEventListener("pointerdown", pressed);
      canvas.removeEventListener("pointerup", released);
    };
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
    const left = p.x > mapWidth(this.map) - TAG_ROOM;
    this.tag.dataset.side = left ? "left" : "right";
    placeOnMap(
      this.map,
      this.tag,
      at,
      left ? "translate(-100%, -50%) translateX(-22px)" : "translate(22px, -50%)",
    );
    if (a.at) {
      const o = this.map.project(this.origin());
      this.ray.setAttribute("x1", String(o.x));
      this.ray.setAttribute("y1", String(o.y));
      this.ray.setAttribute("x2", String(p.x));
      this.ray.setAttribute("y2", String(p.y));
      this.ray.style.display = "";
    } else this.ray.style.display = "none";
  }

  /** The target moved: the status, the field aimed that way once it stops. */
  private aimChanged(): void {
    this.inflight?.abort(); // the field for a target left behind, and what it said
    this.problem = null;
    this.aimStatus();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      const deg = this.aimBearing();
      if (deg !== null) void this.preview(undefined, deg);
      else {
        // No target yet, or too close: the possible field while no direction is chosen.
        this.set(FIELD, EMPTY);
        this.set(POSSIBLE, this.aimed() ? EMPTY : this.possible);
      }
    }, DEBOUNCE_MS);
  }

  private aimStatus(): void {
    const a = this.aim;
    if (!a || !this.target || !this.tag) return;
    const deg = this.aimBearing();
    const text = deg === null ? "" : t("go.modifier.map.tag", { deg, dir: compassWord(deg) });
    this.tag.textContent = text;
    this.tag.hidden = deg === null;
    // Too close: « valider » waits; else what the last answer said (« valider » does not).
    const why = deg === null ? (a.at ? "closer" : "") : (this.problem ?? "");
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
