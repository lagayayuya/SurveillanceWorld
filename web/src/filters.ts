// The filters' state and what it does to the map: who films, the shapes, the advanced rows
// (advanced.ts: freshness, what is missing, what a camera can do, the operator), « mes
// caméras », and the reach estimate. It follows the zoom and counts what is on screen; its
// drawing is a skin's (go/filtres/: the filters' panel ?filtres and the map's legend), told
// at each render.
//
// What a filter shows, by zoom. From the street level (DETAIL_MIN): the tiles' cameras and the
// streets they film, exactly. Below it: each camera kept is a dot (go/filtres/points.ts, from
// cameratable.ts), the areas lose their colours, which count every camera — « publiques » alone
// recolours them from their precomputed public shares instead; a street stays when its filter
// bits answer exactly (one group of choices), else none is shown and the panel says to zoom.
// The numbers are counted camera by camera, or not given (Counted).
//
// One rule everywhere: the choices of one question add up (publiques, inconnu: either), the
// questions cross (publiques, and of these the domes).

import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MlMap,
} from "maplibre-gl";
import { AdvancedFilters, type FilterMeta } from "./advanced";
import { setAreaFilter } from "./areafilter";
import { type CameraProps, type Cameras, inside, mercator, readCameras } from "./cameratable";
import { type Focus, type LabelRoom, NO_POINTS, reachLabelPoints } from "./focus";
import { type Box, meets } from "./go/filmed";
import { FAR_STREETS, type Field, FilmedStreets, LIVE_STREETS, piecesOf } from "./go/filmedstreets";
import { drawKept, keptAt, leftOf, paintKept } from "./go/filtres/points";
import { franceUnder } from "./go/france";
import { numericId } from "./go/live";
import {
  cameraBands,
  cameraNumber,
  cameraPlace,
  isLive,
  LIVE_CAMERAS,
  liveFields,
  liveSince,
  onLiveSince,
} from "./go/livelayers";
import { type Asked, bareCameras, drawnFar, streetlessUnder } from "./go/streetless";
import { t } from "./i18n";
import { KINDS, type Kind, MARKS } from "./icons";
import {
  AREA_BORDERS,
  anyBit,
  areaColour,
  areaCountKey,
  areaKey,
  areasEmpty,
  areasMapped,
  CITY_FADE,
  DEFAULT_LEVEL,
  DETAIL_MIN,
  detailFilters,
  FAR_LAYER,
  FIELD_DASH,
  FIELD_LEVELS,
  FOCUS_CAMERA,
  FOCUS_FIELD,
  FOCUS_ZONE,
  FRANCE,
  fieldPaint,
  filteredPortionColour,
  focusedPortionColour,
  focusFieldFilter,
  focusPortionFilter,
  type Level,
  levelColour,
  MAYBE_GONE,
  type Mode,
  NO_CAMERA,
  opacities,
  PROPOSAL_HIT,
  PROPOSAL_LINK_HALO,
  PROPOSAL_TAPE,
  pictoColour,
  portionColour,
  portionFilter,
  portionOpacity,
  selectedFilter,
} from "./layers";
import type { ParticipationMeta } from "./participate";
import { StreetFilter } from "./streetfilter";
import { palette, ui } from "./theme";
import { need, needsChanged } from "./tilewatch";
import { readParam, writeParams } from "./url";

export const OPERATORS = ["pub", "pro", "pri", "unk"] as const;
type Op = (typeof OPERATORS)[number];
export type Meta = FilterMeta &
  ParticipationMeta & {
    /** Every estimate computed, by band index; the shown ones' indices. */
    estimates: string[];
    shown_estimates: number[];
    /** The pipeline's reference estimate (colour breaks); the map opens on another one. */
    default_estimate: number;
    opening_estimate: number;
    /** Cameras of these kinds without a direction are drawn light (rules/direction.yaml). */
    unknown_direction: { kinds: string[] };
    /** Farthest filled field (m). */
    max_range_m: number;
    /** Median wide field of view of PTZ cameras (catalogue), for their sheet. */
    ptz_hfov_p50: number;
    /** The region's extent [west, south, east, north] (bounds.ts); older builds lack it. */
    bounds?: [number, number, number, number];
    communes: Record<string, { breaks: number[]; max: number }>;
    /** The punk map's fixed classes, in % (rules/admin.yaml area_class_breaks_pct). */
    area_classes?: number[];
  };

// Names in links: none for "Standard" (the map opens on it), ?est=prudent for "Prudent"
// (the pipeline's `cautious`). Older links open the estimate that took their place:
// typical, probable, certain -> Standard; cautious, possible -> Prudent.
const URL_NAME: Record<string, string> = { cautious: "prudent" };
const URL_ALIAS: Record<string, string> = {
  standard: "probable",
  typical: "probable",
  certain: "probable",
  prudent: "cautious",
  possible: "cautious",
};

/** The ?est= value of estimate `i`, null for the one the map opens on. */
export function estimateParam(meta: Meta, i: number): string | null {
  if (i === meta.opening_estimate) return null;
  const name = meta.estimates[i];
  return URL_NAME[name] ?? name;
}

/** Reach estimate index from the URL (?est=probable), else the one the map opens on. */
export function initialEstimate(meta: Meta): number {
  const value = readParam("est") ?? "";
  const i = meta.estimates.indexOf(URL_ALIAS[value] ?? value);
  return meta.shown_estimates.includes(i) ? i : meta.opening_estimate;
}

/** A camera without a surveyed direction, drawn light (rules/direction.yaml). */
export function withoutDirection(meta: Meta, p: Record<string, unknown>): boolean {
  return Number(p.d ?? -1) < 0 && meta.unknown_direction.kinds.includes(String(p.k));
}

/** Are the cameras in view counted? `ok`; `wait` (the tables or the tiles are coming); `failed`
 * (they did not come: retry()); `zoom`: « mes caméras » below the street level, whose cameras no
 * table lists. A count that is not `ok` is not given. */
export type Counted = "ok" | "wait" | "failed" | "zoom";
/** The filmed streets shown: `all` (no filter), `kept` (those the kept cameras film), `zoom`
 * (none: which they are is known from the street level only). */
export type StreetsShown = "all" | "kept" | "zoom";

type Counts = {
  byOp: Record<string, number>;
  byKind: Record<string, number>;
  byRow: Record<string, number>;
  /** Cameras in view, and those the filters keep. */
  total: number;
  shown: number;
};

export type PanelElements = { estimate: HTMLElement };

/** What the filters' skins (go/filtres/) are given at each render: the counts in view and the
 * state of every filter. */
export type FilterView = {
  /** The map's zoom; `street`: the street level, whose tiles hold the cameras. */
  zoom: number;
  street: boolean;
  counted: Counted;
  streets: StreetsShown;
  /** The areas keep their colours: no filter, or « publiques » alone (its own shares). */
  areas: boolean;
  publicOnly: boolean;
  ops: { op: string; n: number | null; on: boolean }[];
  kinds: { kind: Kind; n: number | null; on: boolean }[];
  adv: { id: string; group: string; n: number | null; on: boolean }[];
  operatorQuery: string;
  operators: string[];
  /** A name typed that no operator's holds. */
  operatorUnknown: boolean;
  /** « Seulement mes caméras » on. */
  mine: boolean;
  shown: number | null;
  total: number | null;
  /** Active restrictions, whatever draws them (an old link's rows included). */
  active: number;
};

/** A drawing of the filters (go/filtres/), told at each render; `counts`: it shows the numbers
 * (they are counted only then). */
export type Skin = { counts?: boolean; render(view: FilterView): void };
/** One of the account's cameras, where its contribution placed it. */
export type MyCamera = { id: string; at: [number, number] | null };
/** « État de la fiche » (punk, mockup 20a): what a key hides when released. */
type SheetState = "maybe_gone" | "pending";
const MAYBE_GONE_BIT = 4;
const maybeGone = (fl: number) => Math.floor(fl / MAYBE_GONE_BIT) % 2 === 1;

/** The filters of a map (main.ts makes one per map): a screen reaches them by its map. */
const panels = new WeakMap<MlMap, FilterPanel>();
export const filtersOf = (map: MlMap): FilterPanel | undefined => panels.get(map);

export class FilterPanel {
  private ops = new Set<Op>(OPERATORS);
  private kinds = new Set<Kind>(KINDS);
  private est: number;
  /** The estimate shown (an index in meta.estimates). */
  get estimate(): number {
    return this.est;
  }
  /** Called after the estimate changed (the sheet shows it). */
  onEstimate: () => void = () => {};
  private streets: StreetFilter;
  readonly adv: AdvancedFilters;
  /** Camera in focus (clicked): feature id, compact number (`n`) and position, or null. */
  focus: Focus | null = null;
  /** Punk: the focused camera's level the map shows, chosen by the sheet's tickets
   * (DECISIONS 2026-10-08, « Punk focus… »); identifie when a camera comes into focus. */
  level: Level = DEFAULT_LEVEL;
  /** The drawings told at each render (go/filtres/: the map's legend, the open panel). */
  private skins = new Set<Skin>();
  /** « État de la fiche » (punk): the states whose cameras are hidden. */
  private hiddenStates = new Set<SheetState>();
  /** Cameras with a pending proposal in the loaded tiles: feature ids and compact numbers. */
  private pendingIds: number[] = [];
  private pendingNs = new Set<number>();
  /** « Seulement mes caméras »: the account's camera ids (null: off), their feature ids (the
   * tiles' and the living layer's), and their places. */
  private mine: Set<string> | null = null;
  private mineIds: number[] = [];
  private mineAt: { id: string; at: [number, number] }[] = [];
  /** Every camera of the build, placed: read when a filter or a count below the street level
   * needs it; null: not yet, "failed": it did not come. */
  private cameras: Cameras | null | "failed" = null;

  constructor(
    private map: MlMap,
    private els: PanelElements,
    private meta: Meta,
  ) {
    this.streets = new StreetFilter(map, () => {
      this.apply();
      this.render();
    });
    panels.set(map, this);
    this.est = initialEstimate(meta);
    this.adv = new AdvancedFilters(meta);
    this.adv.fromParams(readParam("f"), readParam("op"));
    const listed = (name: string) => (readParam(name) ?? "").split(",");
    this.keep(listed("qui"), listed("forme"));
    // A camera deleted, restored, added or moved since the build: its dot, the numbers, and its
    // streets with its field.
    onLiveSince(() => {
      this.applyKept();
      this.drawSince();
      this.render();
    });
    map.on("idle", () => this.render());
    map.on("zoomend", () => this.render());
    // A field that comes into view has its streets with it, before the map rests: once a frame,
    // and only when the cameras in view are others.
    map.on("move", () => {
      if (this.keyOfSeen() !== this.sinceKey) this.drawSince();
    });
  }

  /** A drawing told at each render, until the returned function is called. */
  addSkin(skin: Skin): () => void {
    this.skins.add(skin);
    this.render();
    return () => {
      this.skins.delete(skin);
    };
  }

  setEstimate(i: number): void {
    this.est = i;
    this.apply();
    this.render();
    this.onEstimate();
  }

  /** Whether a camera passes every active filter (who, type, advanced, operator, « mes
   * caméras » by its id; punk: the sheet's state, a pending correction known by the camera's
   * compact number `n`). */
  passes(
    p: { o: string; k: string; fl: number; op?: number; n?: number; id?: unknown },
    opIds = new Set(this.adv.operatorIds()),
  ): boolean {
    return (
      this.ops.has(p.o as Op) &&
      this.kinds.has(p.k as Kind) &&
      this.adv.matches(p, this.est, opIds) &&
      !(this.hiddenStates.has("maybe_gone") && maybeGone(Number(p.fl ?? 0))) &&
      !(this.hiddenStates.has("pending") && p.n !== undefined && this.pendingNs.has(Number(p.n))) &&
      (this.mine === null || this.mine.has(String(p.id)))
    );
  }

  // --- what the filters' panel does (go/filtres/) -----------------------------------------
  /** Who films: the operators' classes kept (none or every one: no restriction). */
  setOps(ops: readonly string[]): void {
    this.keep(ops, null);
    this.changed();
  }
  /** The shapes kept (none or every one: no restriction). */
  setKinds(kinds: readonly string[]): void {
    this.keep(null, kinds);
    this.changed();
  }
  private keep(ops: readonly string[] | null, kinds: readonly string[] | null): void {
    const some = <T extends string>(all: readonly T[], list: readonly string[]) => {
      const kept = all.filter((x) => list.includes(x));
      return new Set(kept.length ? kept : all);
    };
    if (ops) this.ops = some(OPERATORS, ops);
    if (kinds) this.kinds = some(KINDS, kinds);
  }
  /** « Seulement mes caméras »: the account's cameras, null for every camera. */
  setMine(mine: readonly MyCamera[] | null): void {
    this.mine = mine ? new Set(mine.map((c) => c.id)) : null;
    this.mineIds = (mine ?? []).flatMap((c) => numericId(c.id) ?? []);
    this.mineAt = (mine ?? []).flatMap((c) => (c.at ? [{ id: c.id, at: c.at }] : []));
    this.changed();
  }
  /** A state's key pressed (`on`: its cameras shown) or released (hidden). */
  toggleState(id: SheetState, on: boolean): void {
    if (on) this.hiddenStates.delete(id);
    else this.hiddenStates.add(id);
    this.findPending();
    this.changed();
  }
  toggleAdv(id: string, on: boolean): void {
    if (on) this.adv.active.add(id);
    else this.adv.active.delete(id);
    this.changed();
  }
  setOperator(query: string): void {
    this.adv.operatorQuery = query;
    this.changed();
  }
  /** « Tout réafficher », « tout effacer »: every filter off. */
  reset(): void {
    this.ops = new Set(OPERATORS);
    this.kinds = new Set(KINDS);
    this.adv.active.clear();
    this.adv.operatorQuery = "";
    this.hiddenStates.clear();
    this.mine = null;
    this.mineIds = [];
    this.mineAt = [];
    this.changed();
  }
  /** The tables asked again after a failure. */
  retry(): void {
    if (this.cameras === "failed") this.cameras = null;
    this.changed();
    this.read(true);
  }
  private changed(): void {
    this.apply();
    needsChanged();
    this.render();
  }

  /** Cameras of the loaded tiles with a pending proposal (participation's source
   * "proposals": moves and « introuvable »), when their key is released; true when the set
   * changed. */
  private findPending(): boolean {
    const ids: number[] = [];
    const ns = new Set<number>();
    if (this.hiddenStates.has("pending") && this.map.getSource("proposals")) {
      const wanted = new Set(
        this.map
          .querySourceFeatures("proposals")
          .filter((f) => f.properties.k !== "add")
          .map((f) => String(f.properties.c)),
      );
      for (const f of this.map.querySourceFeatures("detail", { sourceLayer: "cameras" })) {
        if (f.id === undefined || !wanted.has(String(f.properties.id))) continue;
        if (!ids.includes(Number(f.id))) ids.push(Number(f.id));
        ns.add(Number(f.properties.n));
      }
    }
    ids.sort((a, b) => a - b);
    const same =
      ids.length === this.pendingIds.length && ids.every((v, i) => v === this.pendingIds[i]);
    this.pendingIds = ids;
    this.pendingNs = ns;
    return !same;
  }

  /** The active criteria as segment-bit names, a list per question: who, shape, then advanced.ts's
   * (not the operator search). */
  private bitGroups(): string[][] {
    const groups: string[][] = [];
    if (this.ops.size < OPERATORS.length) groups.push([...this.ops].map((o) => `op:${o}`));
    if (this.kinds.size < KINDS.length) groups.push([...this.kinds].map((k) => `kind:${k}`));
    return [...groups, ...this.adv.bitGroups(this.est)];
  }

  /** Merged portions (z12-14) kept by the filters: the bits of a portion say that a camera of
   * a category films it (portions are cut where camera profiles change). They answer exactly
   * for one question; for two, one camera may answer the first and another the second,
   * and no bit knows an operator or the account's cameras: no portion then, rather than wrong
   * ones (StreetsShown "zoom"). null: no filter. */
  private lowKept(): ExpressionSpecification | null {
    const groups = this.bitGroups();
    if (!this.activeCount) return null;
    if (this.streetsShown(0) === "zoom") return ["literal", false];
    const bits = this.meta.segment_bits;
    const key = "fb";
    // A criterion without a segment bit (verified gone: films nothing) keeps no street.
    const tests = groups.map((g): ExpressionSpecification => {
      const ids = g.map((name) => bits[name]).filter((b) => b !== undefined);
      return ids.length ? anyBit(key, ids) : ["literal", false];
    });
    return tests[0];
  }

  /** The filmed streets shown at zoom `z` (StreetsShown). */
  private streetsShown(z: number): StreetsShown {
    if (!this.activeCount) return "all";
    if (z >= DETAIL_MIN) return "kept";
    const one =
      this.bitGroups().length === 1 &&
      !this.adv.operatorQuery.trim() &&
      !this.mine &&
      !this.hiddenStates.size;
    return one ? "kept" : "zoom";
  }

  /** « Publiques » and nothing else: the areas have their public shares. */
  private get areasKnow(): boolean {
    return !this.activeCount || (this.activeCount === 1 && this.mode.publicOnly);
  }

  /** Number of active restrictions (who, type, advanced), for the button label. */
  get activeCount(): number {
    return (
      (this.ops.size < OPERATORS.length ? 1 : 0) +
      (this.kinds.size < KINDS.length ? 1 : 0) +
      this.adv.active.size +
      (this.adv.operatorQuery.trim() ? 1 : 0) +
      this.hiddenStates.size +
      (this.mine ? 1 : 0)
    );
  }

  get mode(): Mode {
    return { publicOnly: this.ops.size === 1 && this.ops.has("pub"), est: this.est };
  }

  get estimateName(): string {
    return this.meta.estimates[this.est];
  }

  /** Push the current state into the map style. */
  apply(): void {
    const m = this.map;
    const mode = this.mode;
    const ck = areaCountKey(mode);
    // A filter the areas do not know: no colour and no hatching, still there to be opened.
    const known = this.areasKnow;
    const colour = known ? areaColour(areaKey(mode), this.breaks()) : noAreaColour(areaKey(mode));
    for (const id of ["communes", "near", FRANCE, FAR_LAYER]) {
      setAreaFilter(m, id, known ? areasMapped(ck) : [">=", ["get", ck], 0]);
      m.setPaintProperty(id, "fill-color", colour);
    }
    for (const id of ["communes-none", "near-none"])
      setAreaFilter(m, id, known ? areasEmpty(ck) : ["<", ["get", ck], 0]);
    // Their borders in the ground's own line then: green, they read as the streets filmed, and the
    // dots were lost among them.
    const border = known ? palette().areaBorder : palette().areaPlain;
    for (const id of AREA_BORDERS) m.setPaintProperty(id, "line-color", border);
    franceUnder(m, { publicOnly: mode.publicOnly && known, coloured: known });
    this.applyKept();
    this.applyStreetless();
    // Filmed portions follow every filter, "public only" included: from their filter bits at
    // z12-14, from the exact marks from z15 once cameras.json is in (streetfilter.ts).
    const opIds = new Set(this.adv.operatorIds());
    this.streets.set(this.activeCount ? (p) => this.passes(p, opIds) : null, this.est);
    const marked = this.streets.ready;
    const lowKept = this.lowKept();
    const filtered = marked || lowKept !== null;
    const portions = filtered || !known ? portionOpacity(lowKept, marked, !known) : null;
    // The rest of the map is dimmed only where the focused field is drawn.
    for (const [id, prop, value] of opacities(this.focus?.id ?? null, portions)) {
      m.setPaintProperty(id, prop, value);
    }
    // Focus by style (id in filters and paint): it holds for tiles loaded later. A focused
    // camera the filters hide loses its outlines and highlight too.
    const shownFocus = this.focus && this.passes(this.focus.props) ? this.focus : null;
    this.applyLevel(shownFocus?.id ?? NO_CAMERA);
    for (const [id, prop, value] of fieldPaint(shownFocus?.id ?? null))
      m.setPaintProperty(id, prop, value);
    m.setFilter("camera-selected", selectedFilter(shownFocus?.id ?? NO_CAMERA));
    m.setPaintProperty("cameras", "icon-color", pictoColour(this.focus?.id ?? null));
    this.refreshFocus();
    // Reach labels (GeoJSON) only while a camera is focused, the chosen level's, on every
    // screen: a source with no visible layer is "unused" and loads no tiles (maplibre-gl
    // style.ts, tile_manager.ts).
    m.setLayoutProperty("focus-labels", "visibility", this.focus ? "visible" : "none");
    m.setFilter("focus-labels", this.labelFilter());
    m.setFilter("portions", portionFilter(this.est));
    m.setPaintProperty(
      "portions",
      "line-color",
      shownFocus
        ? focusedPortionColour(lowKept, marked)
        : filtered
          ? filteredPortionColour(lowKept, marked)
          : portionColour(),
    );
    const advanced = this.adv.expression(this.est);
    // Punk « État de la fiche »: a released key hides its cameras (the « maybe gone » flag,
    // on cameras and bands alike; a pending correction by the camera's feature id, which
    // the bands carry as `i`).
    const states = (bands: boolean): ExpressionSpecification[] => [
      ...(this.hiddenStates.has("maybe_gone")
        ? [["!", MAYBE_GONE] as ExpressionSpecification]
        : []),
      ...(this.hiddenStates.has("pending")
        ? [
            [
              "!",
              ["in", bands ? ["get", "i"] : ["id"], ["literal", this.pendingIds]],
            ] as ExpressionSpecification,
          ]
        : []),
    ];
    const byOpKind = (bands: boolean): FilterSpecification =>
      [
        "all",
        ["in", ["get", "o"], ["literal", [...this.ops]]],
        ["in", ["get", "k"], ["literal", [...this.kinds]]],
        ...(advanced ? [advanced] : []),
        ...states(bands),
        ...(this.mine ? [["in", bands ? ["get", "i"] : ["id"], ["literal", this.mineIds]]] : []),
      ] as FilterSpecification;
    for (const [id, base] of Object.entries(detailFilters(this.est, this.adv.active.has("gone")))) {
      const own = byOpKind(id.startsWith("bands") || id.startsWith("field"));
      const filter = base ? (["all", base, own] as unknown as FilterSpecification) : own;
      m.setFilter(id, filter);
    }
    // The proposals' marks and ghosts follow « Correction en attente ».
    const shown = this.hiddenStates.has("pending") ? "none" : "visible";
    for (const id of [
      "proposal-ghost",
      "proposal-link",
      PROPOSAL_LINK_HALO,
      PROPOSAL_TAPE,
      PROPOSAL_HIT,
    ])
      if (m.getLayer(id) && m.getLayoutProperty(id, "visibility") !== shown)
        m.setLayoutProperty(id, "visibility", shown);
    this.writeAddress();
  }

  /** The filters in the address, so that a link or a reload keeps them; again after each change
   * of screen (main.ts): closing one steps back to an address written before the choice. « Mes
   * caméras » is not a link's: it depends on who is signed in. */
  writeAddress(): void {
    const some = <T>(kept: ReadonlySet<T>, all: readonly T[]) =>
      kept.size < all.length ? [...kept].join(",") : null;
    writeParams({
      est: estimateParam(this.meta, this.est),
      qui: some(this.ops, OPERATORS),
      forme: some(this.kinds, KINDS),
      ...this.adv.toParams(),
    });
  }

  private keptKey = "";
  /** The dots of the kept cameras, below the street level (go/filtres/points.ts). */
  private applyKept(): void {
    const others = this.activeCount - (this.mine ? 1 : 0);
    if (this.activeCount) this.read();
    const cams = this.cameras === "failed" ? null : this.cameras;
    // « Mes caméras » with another choice: which of them it keeps, no table says.
    const which = !this.activeCount || (this.mine && others) || (!this.mine && !cams);
    const key = which
      ? ""
      : JSON.stringify([
          [...this.ops],
          [...this.kinds],
          this.adv.toParams(),
          [...this.hiddenStates],
          this.adv.active.has("identifies_far") ? this.est : 0,
          this.mineAt,
          liveSince(),
        ]);
    if (key !== this.keptKey) {
      this.keptKey = key;
      const opIds = new Set(this.adv.operatorIds());
      const gone = new Set(liveSince().left.flatMap((c) => (c.removed ? [c.id] : [])));
      let at: [number, number][] = [];
      if (key && this.mine) at = this.mineAt.flatMap((c) => (gone.has(c.id) ? [] : [c.at]));
      else if (key && cams) at = keptAt(cams, (p) => this.keeps(p, opIds), liveSince());
      drawKept(this.map, key ? at : null, this.areasKnow ? CITY_FADE[1] : 0);
    } else paintKept(this.map);
  }

  /** What the cameras that colour no street film, those the filters keep (go/streetless.ts). */
  private applyStreetless(): void {
    const cams = this.cameras === "failed" ? null : this.cameras;
    const opIds = new Set(this.adv.operatorIds());
    // The account's alone: known by their ids, with no table.
    const mineOnly = this.mine && this.activeCount === 1;
    const keeps: NonNullable<Asked["keeps"]> = (d) => {
      if (mineOnly) return this.mine?.has(d.id) ?? false;
      const p = cams?.props(d.n);
      return !!p && this.keeps(Object.assign(p, { id: d.id }), opIds);
    };
    streetlessUnder(this.map, {
      est: this.est,
      keeps: this.activeCount ? keeps : null,
      focus: this.focus && this.passes(this.focus.props) ? this.focus.n : null,
    });
  }

  /** passes(), and the camera is drawn: one verified gone only with its own row. */
  private keeps(p: CameraProps, opIds: Set<number>): boolean {
    return (p.gm === undefined || this.adv.active.has("gone")) && this.passes(p, opIds);
  }

  /** The build's cameras, asked for once; said and asked again while they miss (tilewatch.ts).
   * `now`: at once, all the same. */
  private read(now = false): void {
    if (this.cameras && this.cameras !== "failed") return;
    const file = {
      ask: async () => {
        const c = await readCameras();
        this.cameras = c ?? "failed";
        this.changed();
        return c !== null;
      },
      // The dots of the cameras kept, from afar; « mes caméras » alone needs no table. The panel's
      // numbers without a filter have their own « réessayer ».
      wanted: () =>
        this.activeCount > (this.mine ? 1 : 0) &&
        this.map.getZoom() < DETAIL_MIN &&
        !(this.areasKnow && this.map.getZoom() < CITY_FADE[1]),
    };
    void need("cameras", file, now);
  }

  /** The chosen level's reach label alone. */
  /** The focused camera's reach tags: punk's chosen level alone; Surveillance Go's boards
   * show its three (« IDENTIFIE 6 M », « RECONNAÎT 12 M », « DÉTECTE 56 M »). */
  private labelFilter(): FilterSpecification {
    return ui() === "go" ? ["has", "lv"] : ["==", ["get", "lv"], this.level];
  }

  /** Show the focused camera's level `lv` alone (the sheet's tickets). */
  setLevel(lv: Level): void {
    if (lv === this.level) return;
    this.level = lv;
    const shown = this.focus && this.passes(this.focus.props) ? this.focus : null;
    this.applyLevel(shown?.id ?? NO_CAMERA);
    this.map.setFilter("focus-labels", this.labelFilter());
  }

  /** The focused camera's whole zone, and its chosen level on top: its pattern and its
   * outline's dash (punk). */
  private applyLevel(id: number): void {
    const m = this.map;
    for (const zone of FIELD_LEVELS) {
      const f = focusFieldFilter(id, this.est, zone);
      m.setFilter(`${FOCUS_ZONE}-${zone}`, f);
      m.setFilter(`${FOCUS_ZONE}-${zone}-line`, f);
    }
    const lv = this.level;
    const filter = focusFieldFilter(id, this.est, lv);
    m.setFilter(FOCUS_FIELD, filter);
    m.setFilter("bands-fan", filter);
    m.setPaintProperty(FOCUS_FIELD, "fill-pattern", MARKS.fields[lv - 1]);
    const dash = FIELD_DASH[lv];
    m.setPaintProperty("bands-fan", "line-dasharray", dash ? ["literal", dash] : undefined);
    m.setLayoutProperty("bands-fan", "line-cap", dash?.[0] === 0 ? "round" : "butt");
  }

  /** Where the level's label may go (main.ts: the free part of the map, minus the
   * floating buttons); null: at the farthest vertex wherever it is. */
  labelRoom: (() => LabelRoom) | null = null;

  private focusData: Record<string, string> = {};
  private focusStreets = "";
  /** The streets of a camera changed since the build (one, for the camera in focus). */
  private filmed: FilmedStreets | null = null;
  /** Those of every one of them in view. */
  private since: FilmedStreets | null = null;
  /** The camera in focus last drawn by the living layer (its feature id). */
  private focusMoved: number | null = null;
  /** Reach label points of the focused camera, and its marker below the street level (a
   * source of the punk interface only); set only when they change (called on every idle:
   * setting unchanged data would re-render and fire idle again). */
  refreshFocus(): void {
    const f = this.focus;
    // Moved while its sheet is open (sent, or taken back): its reaches, its framing and its marker
    // go from where it is drawn now, not from where it was taken up.
    if (f && (isLive(f.id) || this.focusMoved === f.id)) {
      f.lngLat = cameraPlace(this.map, f.id) ?? f.lngLat;
      this.focusMoved = isLive(f.id) ? f.id : null;
    }
    // Taken up as the living layer has it, then its change taken back: the tiles' again, its streets
    // are found by the number they give it.
    if (f && !(f.n >= 0) && !isLive(f.id)) f.n = cameraNumber(this.map, f.id) ?? f.n;
    // Its streets are the build's; those of a camera changed since, whose field is elsewhere now,
    // are worked out in the field it has (at once when its change comes, as after a reload).
    const seen = f && this.passes(f.props) ? f : null;
    const live = seen !== null && isLive(seen.id);
    if (live) this.filmed ??= new FilmedStreets(this.map, "focus-streets-live");
    this.filmed?.draw(
      live
        ? piecesOf(
            cameraBands(this.map, seen.id, [
              "all",
              ["==", ["get", "i"], seen.id],
              ["==", ["get", "b"], this.est],
              ["==", ["get", "lv"], 1],
            ]),
          )
        : [],
    );
    this.drawSince();
    const n = seen && !live ? seen.n : NO_CAMERA;
    const streets = `${n} ${this.est}`;
    if (streets !== this.focusStreets && this.map.getLayer("focus-streets")) {
      this.focusStreets = streets;
      this.map.setFilter("focus-streets", focusPortionFilter(n, this.est));
    }
    const put = (source: string, data: object) => {
      const target = this.map.getSource(source) as GeoJSONSource | undefined;
      const json = JSON.stringify(data);
      if (!target || json === this.focusData[source]) return;
      this.focusData[source] = json;
      target.setData(data as Parameters<GeoJSONSource["setData"]>[0]);
    };
    put(
      "focus-points",
      seen ? reachLabelPoints(this.map, seen, this.est, this.labelRoom?.()) : NO_POINTS,
    );
    // Like its outlines, its reaches and the marker of a camera the filters hide are not drawn.
    put(FOCUS_CAMERA, {
      type: "FeatureCollection",
      features: seen
        ? [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: seen.lngLat },
              properties: { k: seen.props.k },
            },
          ]
        : [],
    });
  }

  /** The streets of the cameras added or changed since the build, in view, that the filters keep:
   * the build has none for them. Under its own (go/filmedstreets.ts), from the streets' first zoom;
   * below the cameras' own, a dot for those that meet none (go/streetless.ts). */
  private drawSince(): void {
    const m = this.map;
    const z = m.getZoom();
    const b = z >= CITY_FADE[1] ? m.getBounds() : null;
    const opIds = new Set(this.adv.operatorIds());
    const drawn = z < DETAIL_MIN ? drawnFar(m) : () => true;
    const here = b
      ? this.sinceSeen().filter((f) => drawn(f.at) && this.passes(f.props, opIds))
      : [];
    this.sinceKey = this.keyOfSeen();
    const levels = here.flatMap((f) =>
      FIELD_LEVELS.map((lv) => ({
        id: f.props.id,
        lv,
        bands: f.bands.filter((x) => x.properties?.lv === lv && x.properties.b === this.est),
      })).filter((x) => x.bands.length),
    );
    if (!this.since && !here.length) return;
    this.since ??= new FilmedStreets(m, LIVE_STREETS, () => this.drawBare());
    this.since.drawAll(
      levels.map(({ id, lv, bands }): Field => ({ id, lv, pieces: piecesOf(bands) })),
    );
    // A field too small to say what the camera films says nothing from afar, as the build's.
    this.bare = here
      .filter((f) => !f.unread.includes(this.est))
      .map((f) => ({ id: f.props.id, at: f.at }));
    this.drawBare();
    // In focus as the build's others are (focusedPortionColour).
    const colours = [
      [LIVE_STREETS, this.focus ? palette().level[0] : levelColour()],
      [FAR_STREETS, this.activeCount ? palette().kept : levelColour()],
    ] as const;
    // Only when it changes: called at rest, the same colour set again would draw the map for good.
    for (const [id, colour] of colours)
      if (
        m.getLayer(id) &&
        JSON.stringify(m.getPaintProperty(id, "line-color")) !== JSON.stringify(colour)
      )
        m.setPaintProperty(id, "line-color", colour);
  }

  /** Those whose field meets no way: a dot, below the cameras' own zoom. */
  private bare: { id: string; at: [number, number] }[] = [];
  private drawBare(): void {
    bareCameras(
      this.map,
      this.bare.filter(({ id }) => this.since?.missed(id)),
    );
  }

  /** The living layer's cameras whose field, or whose place, is in view or about to be: its streets
   * are drawn a frame or two after they are asked for. */
  private sinceSeen(): ReturnType<typeof liveFields> {
    const b = this.map.getBounds();
    const [w, s, e, n] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const [dx, dy] = [(e - w) / 4, (n - s) / 4];
    const view: Box = [w - dx, s - dy, e + dx, n + dy];
    return liveFields().filter((f) => f.bands.length && meets(f.box, view));
  }
  private sinceKey = "";
  private keyOfSeen(): string {
    const z = this.map.getZoom();
    if (z < CITY_FADE[1]) return "";
    return `${z < DETAIL_MIN} ${this.sinceSeen().map((f) => f.props.id)}`;
  }

  /** Colour breaks of one kind of area: on the high end of its "between X % and Y %",
   * whatever the estimate chosen: fixed classes, the same for both kinds of area and for
   * « Publiques » (DECISIONS 2026-10-09, « Fixed classes… »); a build without them, its
   * quantiles (tiles.share_breaks). */
  breaks(): number[] {
    if (this.meta.area_classes) return this.meta.area_classes;
    return this.meta.communes?.[this.mode.publicOnly ? "hi_pub" : "hi"]?.breaks ?? [];
  }

  /** The part of the map the bar, the credit and the open panel leave free (a phone's sheet closes
   * to show it whole), a convex outline in cameratable.ts's unit square. */
  private outline(): [number, number][] {
    const box = this.map.getContainer().getBoundingClientRect();
    const height = (sel: string) =>
      document.querySelector<HTMLElement>(`.go-shell ${sel}`)?.offsetHeight ?? 0;
    const top = height(".osd3");
    const foot = box.height - height(".attr");
    const panel = document.querySelector(".go-panel")?.getBoundingClientRect();
    const beside = panel && panel.width > 0 && panel.left > box.left + 1 ? panel.left : box.right;
    const w = Math.min(box.right, beside) - box.left;
    const at = (x: number, y: number) => {
      const p = this.map.unproject([x, y]);
      return mercator(p.lng, p.lat);
    };
    return [at(0, top), at(w, top), at(w, foot), at(0, foot)];
  }

  /** The cameras last counted at the street level, and where. A choice has MapLibre read the tiles
   * again: the view has the same cameras meanwhile, counted from here (the numbers went and came
   * back, and the chips with them). */
  private seen: { at: string; cameras: CameraProps[] } | null = null;

  /** The cameras in view: the chips count those having the property whatever the filters, the
   * counter those the filters keep. */
  private counts(): Counts | Exclude<Counted, "ok"> {
    const m = this.map;
    const street = m.getZoom() >= DETAIL_MIN;
    const c: Counts = { byOp: {}, byKind: {}, byRow: {}, total: 0, shown: 0 };
    const opIds = new Set(this.adv.operatorIds());
    const add = (p: CameraProps) => {
      // A camera verified gone counts only in its own row (it is hidden otherwise).
      if (p.gm === undefined || this.adv.active.has("gone")) {
        c.total++;
        if (this.passes(p, opIds)) c.shown++;
      }
      if (p.gm !== undefined) {
        c.byRow.gone = (c.byRow.gone ?? 0) + 1;
        return;
      }
      c.byOp[p.o] = (c.byOp[p.o] ?? 0) + 1;
      c.byKind[p.k] = (c.byKind[p.k] ?? 0) + 1;
      for (const row of this.adv.rows)
        if (row.test(p, this.est)) c.byRow[row.id] = (c.byRow[row.id] ?? 0) + 1;
    };
    if (!street) {
      if (this.mine) return "zoom";
      this.read();
      if (this.cameras === "failed") return "failed";
      if (!this.cameras) return "wait";
      // As their dots (keptAt).
      const outline = this.outline();
      const left = leftOf(this.cameras, liveSince());
      for (const n of this.cameras.in(outline)) {
        const p = left.has(n) ? null : this.cameras.props(n);
        if (p) add(p);
      }
      const inView = inside(outline);
      for (const c of liveSince().here) if (inView(...mercator(...c.at))) add(c.props);
      return c;
    }
    // The tiles', and the living layer's in place of those it redraws.
    const outline = this.outline();
    const at = JSON.stringify(outline);
    if (!m.isSourceLoaded("detail")) {
      if (this.seen?.at !== at) return "wait";
      for (const p of this.seen.cameras) add(p);
      return c;
    }
    const seen = new Set<string | number>();
    const cameras: CameraProps[] = [];
    const inView = inside(outline);
    const tally = (f: GeoJSON.Feature, live: boolean) => {
      if (f.geometry.type !== "Point" || f.id === undefined || seen.has(f.id)) return;
      if (!live && isLive(Number(f.id))) return;
      const [lng, lat] = f.geometry.coordinates;
      if (!inView(...mercator(lng, lat))) return;
      seen.add(f.id);
      cameras.push(f.properties as unknown as CameraProps);
    };
    for (const f of m.querySourceFeatures("detail", { sourceLayer: "cameras" })) tally(f, false);
    if (m.getSource(LIVE_CAMERAS))
      for (const f of m.querySourceFeatures(LIVE_CAMERAS)) tally(f, true);
    this.seen = { at, cameras };
    for (const p of cameras) add(p);
    return c;
  }

  /** The skins draw the counts and the state (go/filtres/). */
  render(): void {
    this.streets.refresh();
    // The pending corrections in view may have changed (proposals refreshed, tiles in).
    if (this.findPending()) this.apply();
    this.renderEstimateBar();
    if (!this.skins.size) return;
    const counted = [...this.skins].some((k) => k.counts);
    const view = this.view(this.map.getZoom(), counted ? this.counts() : "wait");
    for (const skin of this.skins) skin.render(view);
  }

  /** The estimate bar at the top: one button per shown zone, the chosen one pressed. */
  private renderEstimateBar(): void {
    const bar = this.els.estimate;
    // Rebuilt only when the choice changes: render() runs on every idle, and iOS drops a
    // tap's click when visible content changes between its mousemove and click.
    const key = String(this.est);
    if (bar.dataset.est === key && bar.childElementCount) return;
    if (bar.dataset.est && bar.childElementCount) {
      bar.dataset.est = key;
      [...bar.children].forEach((b, n) => {
        b.setAttribute("aria-pressed", String(this.meta.shown_estimates[n] === this.est));
      });
      return;
    }
    bar.dataset.est = key;
    bar.replaceChildren();
    this.meta.shown_estimates.forEach((i) => {
      const name = this.meta.estimates[i];
      const b = el(
        "button",
        {
          "aria-pressed": String(i === this.est),
          title: t(`estimate.${name}.sub`),
        },
        t(`estimate.${name}.short`),
      );
      b.addEventListener("click", () => {
        if (i !== this.est) this.setEstimate(i);
      });
      bar.append(b);
    });
  }

  /** What the skins draw, from the counts and the state. */
  private view(z: number, counts: Counts | Exclude<Counted, "ok">): FilterView {
    const c = typeof counts === "string" ? null : counts;
    const n = (by: "byOp" | "byKind" | "byRow", key: string) => (c ? (c[by][key] ?? 0) : null);
    return {
      zoom: z,
      street: z >= DETAIL_MIN,
      counted: typeof counts === "string" ? counts : "ok",
      streets: this.streetsShown(z),
      areas: this.areasKnow,
      publicOnly: this.mode.publicOnly,
      ops: OPERATORS.map((op) => ({ op, n: n("byOp", op), on: this.ops.has(op) })),
      kinds: KINDS.map((kind) => ({ kind, n: n("byKind", kind), on: this.kinds.has(kind) })),
      adv: this.adv.rows.map((r) => ({
        id: r.id,
        group: r.group,
        n: n("byRow", r.id),
        on: this.adv.active.has(r.id),
      })),
      operatorQuery: this.adv.operatorQuery,
      operators: this.adv.named,
      operatorUnknown: this.adv.operatorQuery.trim() !== "" && !this.adv.operatorIds().length,
      mine: this.mine !== null,
      shown: c ? c.shown : null,
      total: c ? c.total : null,
      active: this.activeCount,
    };
  }
}

/** An area without colour, as an expression of the same kind as its colour's (layers.ts
 * portionColour: a paint property that changes kind breaks a drawn bucket). */
const noAreaColour = (key: string): ExpressionSpecification =>
  ["step", ["get", key], NONE, 0, NONE] as unknown as ExpressionSpecification;
const NONE = "rgba(0,0,0,0)";

function el(tag: string, attrs: Record<string, string> = {}, text?: string): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
