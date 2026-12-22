// The field the draft gives, as the build would draw it once sent (POST /api/modify/preview), on
// the map: by level, under the streets and their names; the possible field (no direction known
// yet) dotted and light. One drawing for the line answered on the map (carte.ts) and for the
// draft at rest (standing.ts). It starts from the point on the ground: while that point moves, the
// field last computed goes with it, paled (`follow`), and the one computed for the new place takes
// over when it comes.
import type {
  GeoJSONSource,
  LayerSpecification,
  MapSourceDataEvent,
  Map as MlMap,
} from "maplibre-gl";
import { ApiError, call, isNetworkError, type Preview } from "../../participate/api.ts";
import { palette } from "../../theme.ts";
import type { Draft } from "./draft.ts";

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
/** The field carried along, not computed for where it is: this much of its opacity. */
const CARRIED = 0.45;
const FADE_MS = 140;

/** Why no field is drawn (fr.json go.modifier.map.field.*). */
export type Problem = "outside" | "offline" | "error" | "busy" | "slow" | "blocked" | "inside";

const known = <T>(v: T | "unknown" | undefined): T | undefined => (v === "unknown" ? undefined : v);

export class DraftField {
  /** Where what is drawn was computed for, and where the camera is now (null: it stays). */
  private at: [number, number] | null = null;
  private ground: [number, number] | null = null;
  private carried = false;
  private shift: [number, number] = [0, 0];
  private inflight: AbortController | null = null;
  private alive = true;
  private possible: GeoJSON.FeatureCollection = EMPTY;
  private waiting: ((e: MapSourceDataEvent) => void) | null = null;

  constructor(
    private map: MlMap,
    private draft: () => Draft,
    /** The estimate shown (the preview's band). */
    private est: () => number,
    /** Why there is no field (null: nothing to say). */
    private why: (problem: Problem | null) => void = () => {},
  ) {
    this.addLayers();
  }

  remove(): void {
    this.alive = false;
    this.inflight?.abort();
    this.settle();
    for (const [id] of this.layers()) if (this.map.getLayer(id)) this.map.removeLayer(id);
    for (const id of [FIELD, POSSIBLE]) if (this.map.getSource(id)) this.map.removeSource(id);
  }

  /** Nothing is drawn: no answer yet, or no field in it. */
  empty = true;

  /** An answer still on its way is dropped (it is about a point left since). */
  abort(): void {
    this.inflight?.abort();
  }

  /** No field: none aimed yet (the possible one while no direction is chosen). */
  none(): void {
    this.set(FIELD, EMPTY);
    this.set(POSSIBLE, this.aimed() ? EMPTY : this.possible);
  }

  /** The camera is held over `ground`: the field last computed goes there with it, paled until
   * the one of that place is in. */
  follow(ground: [number, number]): void {
    this.ground = ground;
    if (!this.at) return;
    const away = this.at[0] !== ground[0] || this.at[1] !== ground[1];
    const a = this.map.project(this.at);
    const b = this.map.project(ground);
    const shift: [number, number] = away ? [b.x - a.x, b.y - a.y] : [0, 0];
    if (
      away === this.carried &&
      Math.hypot(shift[0] - this.shift[0], shift[1] - this.shift[1]) < 0.05
    )
      return;
    this.carried = away;
    this.shift = shift;
    this.paint();
  }

  /** Whether the field is drawn: its direction known (the one being aimed; else the draft's,
   * or the camera's own), or none asked of its kind. Else the possible field. */
  private aimed(aiming?: number): boolean {
    const d = this.draft();
    if (aiming !== undefined || !d.opens("direction")) return true;
    const c = d.changes.direction;
    if (c !== undefined) return c !== "not_visible";
    return !d.adding && Number(d.cam.props.d ?? -1) >= 0;
  }

  /** The body /api/modify/preview reads: the camera, where the draft puts it (`at`: the point
   * being chosen), its answers (`direction`: the one being aimed). */
  private body(at?: [number, number], direction?: number) {
    const d = this.draft();
    const c = d.changes;
    const where = at ?? (c.move ? ([c.move.lon, c.move.lat] as [number, number]) : null);
    const answers = {
      shape: known(c.shape),
      direction: direction ?? (typeof c.direction === "number" ? c.direction : undefined),
      height: known(c.height),
      tilt: known(c.tilt),
    };
    // An add: the camera does not exist yet, the point alone.
    if (d.adding) {
      const [lon, lat] = where ?? d.cam.lngLat;
      return { add: true, lon, lat, ...answers };
    }
    return {
      camera: d.cam.id,
      ...(where ? { lon: where[0], lat: where[1], placement: "free" } : {}),
      ...answers,
    };
  }

  /** The field the send gives, asked and drawn. */
  async ask(at?: [number, number], direction?: number): Promise<Preview | null> {
    this.inflight?.abort();
    const ctrl = new AbortController();
    this.inflight = ctrl;
    const slow = window.setTimeout(() => this.why("slow"), SLOW_MS);
    const from = at ?? this.draft().origin();
    try {
      const r = await call<Preview>(
        "POST",
        "/api/modify/preview",
        this.body(at, direction),
        ctrl.signal,
      );
      if (ctrl.signal.aborted || !this.alive) return null;
      const est = this.est();
      const field: GeoJSON.FeatureCollection = {
        type: "FeatureCollection",
        features: (r.bands?.features ?? []).filter((f) => f.properties?.b === est),
      };
      const shown = this.aimed(direction);
      if (!shown)
        this.possible = {
          type: "FeatureCollection",
          features: field.features.filter((f) => f.properties?.lv === 1),
        };
      this.draw(shown ? field : EMPTY, shown ? EMPTY : this.possible, from);
      // Aimed, and nothing to draw: a wall in the way, or the camera inside a building.
      const none = shown && !field.features.length;
      this.why(none ? (r.inside_footprint ? "inside" : "blocked") : null);
      return r;
    } catch (e) {
      if (ctrl.signal.aborted || !this.alive) return null;
      this.draw(EMPTY, EMPTY, from);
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

  /** Data computed for `from`: drawn there once its tiles are in, what was drawn before staying
   * carried till then (the data goes through MapLibre's worker, the shift does not). */
  private draw(
    field: GeoJSON.FeatureCollection,
    possible: GeoJSON.FeatureCollection,
    from: [number, number],
  ): void {
    this.settle();
    this.empty = !field.features.length && !possible.features.length;
    this.set(FIELD, field);
    this.set(POSSIBLE, possible);
    const done = () => {
      this.settle();
      this.at = from;
      this.shift = [0, 0];
      this.carried = false;
      this.paint();
      if (this.ground) this.follow(this.ground);
    };
    const wait = (e: MapSourceDataEvent) => {
      if (e.sourceId !== FIELD && e.sourceId !== POSSIBLE) return;
      if (this.map.isSourceLoaded(FIELD) && this.map.isSourceLoaded(POSSIBLE)) done();
    };
    this.waiting = wait;
    this.map.on("sourcedata", wait);
  }

  private settle(): void {
    if (this.waiting) this.map.off("sourcedata", this.waiting);
    this.waiting = null;
  }

  private set(id: string, data: GeoJSON.FeatureCollection): void {
    (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }

  /** The shift and the opacity of every layer. */
  private paint(): void {
    const k = this.carried ? CARRIED : 1;
    for (const [id, type, opacity] of this.layers()) {
      if (!this.map.getLayer(id)) continue;
      const set = (prop: string, v: unknown) =>
        this.map.setPaintProperty(
          id,
          prop as Parameters<MlMap["setPaintProperty"]>[1],
          v as never,
          { validate: false },
        );
      set(`${type}-translate`, this.shift);
      set(`${type}-opacity`, opacity * k);
    }
  }

  /** The layers, each with its opacity at rest. */
  private layers(): [string, "fill" | "line", number][] {
    return [
      ...LEVELS.flatMap((lv): [string, "fill" | "line", number][] => [
        [`${FIELD}-${lv}-line`, "line", 1],
        [`${FIELD}-${lv}`, "fill", this.fills ? FILL_OPACITY : 0.1 + 0.04 * lv],
      ]),
      [POSSIBLE, "fill", POSSIBLE_OPACITY],
      [`${POSSIBLE}-line`, "line", 1],
    ];
  }

  /** The levels have their ground (a pattern, or its colour); else the field's one colour. */
  private fills = true;

  private addLayers(): void {
    const map = this.map;
    for (const id of [FIELD, POSSIBLE])
      if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
    const p = palette();
    const below =
      UNDER.find((id) => map.getLayer(id)) ??
      map.getStyle().layers.find((l) => l.type === "symbol")?.id;
    const style = getComputedStyle(document.documentElement);
    const still = (type: "fill" | "line") => ({
      [`${type}-translate-transition`]: { duration: 0, delay: 0 },
      [`${type}-opacity-transition`]: { duration: FADE_MS, delay: 0 },
    });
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
            ...still("line"),
          },
        } as LayerSpecification,
        below,
      );
      const pattern = `punk-field-${lv}`;
      const ground = style.getPropertyValue(`--map-field-${lv}`).trim();
      this.fills = map.hasImage(pattern) || Boolean(ground);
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
          paint: { ...paint, ...still("fill") },
        } as LayerSpecification,
        below,
      );
    }
    map.addLayer(
      {
        id: POSSIBLE,
        type: "fill",
        source: POSSIBLE,
        paint: { "fill-color": p.field, "fill-opacity": POSSIBLE_OPACITY, ...still("fill") },
      } as LayerSpecification,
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
          ...still("line"),
        },
      } as LayerSpecification,
      below,
    );
  }
}
