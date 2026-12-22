// The filters' state and what it does to the map: who films, the shapes, the advanced rows
// (advanced.ts: freshness, what is missing, what a camera can do, the operator), « mes
// caméras », and the reach estimate. It follows the zoom and counts what is on screen; its
// drawing is a skin's (go/filtres/: the filters' panel ?filtres and the map's legend), told
// at each render. « Public only » (who films reduced to the public cameras) recolours the
// communes and départements from their precomputed public counts; below the street level the
// other filters keep the streets by their filter bits, from it by the cameras' own marks.

import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MlMap,
} from "maplibre-gl";
import { AdvancedFilters, type FilterMeta } from "./advanced";
import { type Focus, type LabelRoom, NO_POINTS, reachLabelPoints } from "./focus";
import { cameraPlace, isLive } from "./go/livelayers";
import { t } from "./i18n";
import { KINDS, type Kind, MARKS } from "./icons";
import {
  anyBit,
  areaColour,
  areaCountKey,
  areaKey,
  areasEmpty,
  areasMapped,
  COMMUNES_MIN,
  DEFAULT_LEVEL,
  DETAIL_MIN,
  detailFilters,
  FIELD_DASH,
  FIELD_LEVELS,
  FOCUS_CAMERA,
  FOCUS_FIELD,
  FOCUS_ZONE,
  fieldPaint,
  filteredPortionColour,
  focusedPortionColour,
  focusFieldFilter,
  focusPortionFilter,
  type Level,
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
import { ui } from "./theme";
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
    /** Farthest filled field (m): "Qui filme" widens the view by it. */
    max_range_m: number;
    /** Median wide field of view of PTZ cameras (catalogue), for their sheet. */
    ptz_hfov_p50: number;
    /** The region's extent [west, south, east, north] (bounds.ts); older builds lack it. */
    bounds?: [number, number, number, number];
    communes: Record<string, { breaks: number[]; max: number }>;
    departements: Record<string, { breaks: number[]; max: number }>;
    /** The punk map's fixed classes, in % (rules/admin.yaml area_class_breaks_pct). */
    area_classes?: number[];
  };

type AreaKind = "communes" | "departements";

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

type Counts = {
  byOp: Record<string, number>;
  byKind: Record<string, number>;
  byRow: Record<string, number>;
  byOperator: number;
  approx: boolean;
  /** Cameras in view, and those the filters keep (punk counter). */
  total: number;
  shown: number;
};

export type PanelElements = { estimate: HTMLElement };

/** What the filters' skins (go/filtres/) are given at each render: the counts in view and the
 * state of every filter. */
export type FilterView = {
  /** The map's zoom; from the street level (`street`) types and rows are counted. */
  zoom: number;
  street: boolean;
  /** Counts summed by commune (below the street level). */
  approx: boolean;
  publicOnly: boolean;
  ops: { op: string; n: number; on: boolean }[];
  kinds: { kind: Kind; n: number; on: boolean }[];
  adv: { id: string; group: string; n: number | null; on: boolean }[];
  operatorQuery: string;
  operators: string[];
  /** « Seulement mes caméras » on. */
  mine: boolean;
  shown: number;
  total: number;
  /** Active restrictions, whatever draws them (an old link's rows included). */
  active: number;
};

/** A drawing of the filters (go/filtres/), told at each render. */
export type Skin = { render(view: FilterView): void };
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
  /** « Seulement mes caméras »: the account's camera ids (null: off), and the feature ids of
   * those in the loaded tiles. */
  private mine: Set<string> | null = null;
  private mineIds: number[] = [];

  constructor(
    private map: MlMap,
    private els: PanelElements,
    private meta: Meta,
  ) {
    this.streets = new StreetFilter(map, window.location.origin, () => {
      this.apply();
      this.render();
    });
    panels.set(map, this);
    this.est = initialEstimate(meta);
    this.adv = new AdvancedFilters(meta);
    this.adv.fromParams(readParam("f"), readParam("op"));
    map.on("idle", () => this.render());
    map.on("zoomend", () => this.render());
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
    const kept = OPERATORS.filter((o) => ops.includes(o));
    this.ops = new Set(kept.length ? kept : OPERATORS);
    this.changed();
  }
  /** The shapes kept (none or every one: no restriction). */
  setKinds(kinds: readonly string[]): void {
    const kept = KINDS.filter((k) => kinds.includes(k));
    this.kinds = new Set(kept.length ? kept : KINDS);
    this.changed();
  }
  /** « Seulement mes caméras »: the account's camera ids, null for every camera. */
  setMine(ids: readonly string[] | null): void {
    this.mine = ids ? new Set(ids) : null;
    this.findMine();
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
    this.changed();
  }
  private changed(): void {
    this.apply();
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

  /** The feature ids of the account's cameras in the loaded tiles; true when they changed. */
  private findMine(): boolean {
    const ids: number[] = [];
    if (this.mine)
      for (const f of this.map.querySourceFeatures("detail", { sourceLayer: "cameras" })) {
        if (f.id === undefined || !this.mine.has(String(f.properties.id))) continue;
        if (!ids.includes(Number(f.id))) ids.push(Number(f.id));
      }
    ids.sort((a, b) => a - b);
    const same = ids.length === this.mineIds.length && ids.every((v, i) => v === this.mineIds[i]);
    this.mineIds = ids;
    return !same;
  }

  /** Groups of active criteria as segment-bit names: who, type, then each advanced group
   * (not the operator search). */
  private bitGroups(): string[][] {
    const groups: string[][] = [];
    if (this.ops.size < OPERATORS.length) groups.push([...this.ops].map((o) => `op:${o}`));
    if (this.kinds.size < KINDS.length) groups.push([...this.kinds].map((k) => `kind:${k}`));
    return [...groups, ...this.adv.bitGroups(this.est)];
  }

  /** Merged portions (z12-14) kept by the filters: every group has a camera of one of its
   * categories all along the portion (portions are cut where camera profiles change).
   * Exact with one group; with several, the cameras may differ (said in the panel).
   * null: no group active. */
  private lowKept(): ExpressionSpecification | null {
    const groups = this.bitGroups();
    if (!groups.length) return null;
    const bits = this.meta.segment_bits;
    const key = "fb";
    // A criterion without a segment bit (verified gone: films nothing) keeps no street.
    const tests = groups.map((g): ExpressionSpecification => {
      const ids = g.map((name) => bits[name]).filter((b) => b !== undefined);
      return ids.length ? anyBit(key, ids) : ["literal", false];
    });
    return tests.length === 1 ? tests[0] : (["all", ...tests] as ExpressionSpecification);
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
    const areas: [string, AreaKind][] = [
      ["communes", "communes"],
      ["near", "communes"],
      ["deps", "departements"],
    ];
    for (const [id, kind] of areas) {
      m.setFilter(id, areasMapped(ck));
      m.setFilter(`${id}-none`, areasEmpty(ck));
      m.setPaintProperty(id, "fill-color", areaColour(areaKey(mode), this.breaks(kind)));
    }
    // Filmed portions follow every filter, "public only" included: from their filter bits at
    // z12-14, from the exact marks from z15 once cameras.json is in (streetfilter.ts).
    const opIds = new Set(this.adv.operatorIds());
    this.streets.set(this.activeCount ? (p) => this.passes(p, opIds) : null, this.est);
    const marked = this.streets.ready;
    const lowKept = this.lowKept();
    const filtered = marked || lowKept !== null;
    const portions = filtered ? portionOpacity(lowKept, marked) : null;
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
    writeParams({ est: estimateParam(this.meta, this.est), ...this.adv.toParams() });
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
    // Its streets are the build's: none for a camera changed since, whose field is elsewhere now
    // (at once when its change comes to the map, as after a reload).
    const n = f && this.passes(f.props) && !isLive(f.id) ? f.n : NO_CAMERA;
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
      f ? reachLabelPoints(this.map, f, this.est, this.labelRoom?.()) : NO_POINTS,
    );
    // Like its outlines, the marker of a camera the filters hide is not drawn.
    const shown = f && this.passes(f.props) ? f : null;
    put(FOCUS_CAMERA, {
      type: "FeatureCollection",
      features: shown
        ? [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: shown.lngLat },
              properties: { k: shown.props.k },
            },
          ]
        : [],
    });
  }

  /** Colour breaks of one kind of area: on the high end of its "between X % and Y %",
   * whatever the estimate chosen: fixed classes, the same for both kinds of area and for
   * « Publiques » (DECISIONS 2026-10-09, « Fixed classes… »); a build without them, its
   * quantiles (tiles.share_breaks). */
  breaks(kind: AreaKind): number[] {
    if (this.meta.area_classes) return this.meta.area_classes;
    return this.meta[kind]?.[this.mode.publicOnly ? "hi_pub" : "hi"]?.breaks ?? [];
  }

  /** The kind of area drawn at zoom `z` (below the street level). */
  areaKind(z: number): AreaKind {
    return z < COMMUNES_MIN ? "departements" : "communes";
  }

  private counts(): Counts {
    const m = this.map;
    // The view widened by the farthest filled field: a camera just outside reaches in.
    const b = m.getBounds();
    const pad = this.meta.max_range_m / 111_320;
    const padLng = pad / Math.cos((b.getCenter().lat * Math.PI) / 180);
    b.extend([b.getWest() - padLng, b.getSouth() - pad]).extend([
      b.getEast() + padLng,
      b.getNorth() + pad,
    ]);
    const byOp: Record<string, number> = {};
    const byKind: Record<string, number> = {};
    const byRow: Record<string, number> = {};
    let byOperator = 0;
    let [total, shown] = [0, 0];
    if (m.getZoom() >= DETAIL_MIN) {
      const seen = new Set<string | number>();
      const opIds = new Set(this.adv.operatorIds());
      const goneShown = this.adv.active.has("gone");
      for (const f of m.querySourceFeatures("detail", { sourceLayer: "cameras" })) {
        if (f.geometry.type !== "Point" || f.id === undefined || seen.has(f.id)) continue;
        const [lng, lat] = f.geometry.coordinates;
        if (!b.contains([lng, lat])) continue;
        seen.add(f.id);
        const p = f.properties;
        // A camera verified gone counts only in its own row (it is hidden otherwise).
        // The counter: what is in view, what the filters keep.
        const tally = () => {
          total++;
          if (this.passes(p as Focus["props"], opIds)) shown++;
        };
        if (p.gm !== undefined) {
          byRow.gone = (byRow.gone ?? 0) + 1;
          if (goneShown) tally();
          continue;
        }
        tally();
        byOp[p.o] = (byOp[p.o] ?? 0) + 1;
        byKind[p.k] = (byKind[p.k] ?? 0) + 1;
        // Advanced rows count the cameras in view having the property, whatever the filters.
        for (const row of this.adv.rows) {
          if (row.test(p, this.est)) byRow[row.id] = (byRow[row.id] ?? 0) + 1;
        }
        if (this.adv.matchesOperator(p, opIds)) byOperator++;
      }
      return { byOp, byKind, byRow, byOperator, approx: false, total, shown };
    }
    // Lower zooms: sum the communes (départements in the wide view) whose inner point is in
    // view (approximate at the screen's edges).
    const seen = new Set<string>();
    const layer = this.areaKind(m.getZoom());
    for (const f of m.querySourceFeatures("admin", { sourceLayer: layer })) {
      const p = f.properties;
      if (seen.has(p.c) || !b.contains([Number(p.lx), Number(p.ly)])) continue;
      seen.add(p.c);
      for (const op of OPERATORS) byOp[op] = (byOp[op] ?? 0) + Number(p[`n_${op}`] ?? 0);
    }
    total = OPERATORS.reduce((a, op) => a + (byOp[op] ?? 0), 0);
    shown = this.mode.publicOnly ? (byOp.pub ?? 0) : total;
    return { byOp, byKind, byRow, byOperator, approx: true, total, shown };
  }

  /** The skins draw the counts and the state (go/filtres/). */
  render(): void {
    this.streets.refresh();
    // The pending corrections and the account's cameras in view may have changed (proposals
    // refreshed, tiles in).
    const pending = this.findPending();
    if (this.findMine() || pending) this.apply();
    this.renderEstimateBar();
    if (!this.skins.size) return;
    const view = this.view(this.map.getZoom(), this.counts());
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
  private view(z: number, c: Counts): FilterView {
    const street = z >= DETAIL_MIN;
    return {
      zoom: z,
      street,
      approx: c.approx,
      publicOnly: this.mode.publicOnly,
      ops: OPERATORS.map((op) => ({ op, n: c.byOp[op] ?? 0, on: this.ops.has(op) })),
      kinds: KINDS.map((kind) => ({ kind, n: c.byKind[kind] ?? 0, on: this.kinds.has(kind) })),
      adv: this.adv.rows.map((r) => ({
        id: r.id,
        group: r.group,
        n: street ? (c.byRow[r.id] ?? 0) : null,
        on: this.adv.active.has(r.id),
      })),
      operatorQuery: this.adv.operatorQuery,
      operators: this.meta.operators,
      mine: this.mine !== null,
      shown: c.shown,
      total: c.total,
      active: this.activeCount,
    };
  }
}

function el(tag: string, attrs: Record<string, string> = {}, text?: string): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}
