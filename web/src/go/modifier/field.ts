// The camera's field while it is moved or modified: the one its sheet showed, then the one the
// draft gives it, as the build would draw it once sent. It starts from the point on the ground and
// goes with it. One drawing for the line answered on the map (carte.ts) and for the draft at rest
// (standing.ts), kept from one to the other (`takeField`).
//
// It is worked out here at once (viewshed.ts), for anyone, the network there or not; to who is
// signed in the server then says its own (POST /api/modify/preview), which takes its place. A
// visitor asks nothing of the server.
//
// A camera that exists keeps its field whole all along — its three levels, its streets —, its
// direction known or not (DECISIONS 2026-12-22, board G-Modif-position). Until the draft changes
// it, it is the map's own drawing of the open camera (layers.ts focus-zone-*, focus-streets),
// which is only carried along; then a twin of those layers on the answer's own data takes over, its
// streets worked out on the page (filmedstreets.ts). Between two answers what is drawn is carried
// to where the camera is; where none can be had (the buildings around have not come, nor an answer)
// it stays there, paled: it is another place's.
//
// A new camera has none until something is known of it, then, while its direction is not, its
// possible field: dotted and light.
import type {
  GeoJSONSource,
  LayerSpecification,
  MapSourceDataEvent,
  Map as MlMap,
} from "maplibre-gl";
import { signedIn } from "../../account/session.ts";
import { scaled } from "../../layers.ts";
import { offline } from "../../offline/net.ts";
import { ApiError, call, isNetworkError, type Preview } from "../../participate/api.ts";
import { metresBetween } from "../../participate/onsite.ts";
import { palette } from "../../theme.ts";
import { FilmedStreets, piecesOf } from "../filmedstreets.ts";
import { numericId } from "../live.ts";
import { cameraBands, cameraPlace, isLive } from "../livelayers.ts";
import { type Around, aroundNow, buildingsAround } from "./around.ts";
import type { Draft } from "./draft.ts";
import { fieldAt, fieldCamera } from "./viewshed.ts";

/** A field asked this long ago is said slow (the answer is still drawn when it comes). */
const SLOW_MS = 3000;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const FIELD = "go-carte-field";
const POSSIBLE = "go-carte-possible";
const STREETS = "go-carte-streets";
const LEVELS = [1, 2, 3] as const;
/** The field is drawn on two sheets by turns, `sheet` naming the second one's sources and layers. */
type Side = 0 | 1;
const SIDES = [0, 1] as const;
const sheet = (id: string, side: Side): string => (side ? `${id}~b` : id);
/** The map's own drawing of the open camera (layers.ts FOCUS_ZONE, focusStreets). */
const ZONE = LEVELS.flatMap((lv) => [`focus-zone-${lv}`, `focus-zone-${lv}-line`]);
const OWN_STREETS = ["focus-streets", "focus-streets-live"];
/** Its streets after a send, waited for at most this long (`handOver`). */
const HAND_OVER_MS = 1500;
/** The possible field goes under the first of these the style has. */
const UNDER = ["buildings", "streets", "portions"];
const POSSIBLE_OPACITY = 0.1;
const POSSIBLE_WIDTH = 1.5;
const POSSIBLE_DASH = [0, 2.5];
/** A field of another place, none having come for this one: this much of its opacity. */
const STALE = 0.45;
/** Its streets are worked out again at most this often while it moves. */
const STREETS_MS = 60;
/** Carried farther than this from where its data are (px), those are moved: MapLibre draws a
 * layer's `translate` from the tiles in view alone, and what comes from the others is missing. */
const CARRIED_PX = 240;
/** Nearer than this to where it stands, the camera has not moved. */
export const SAME_M = 0.1;

/** Why no field is drawn (fr.json go.modifier.map.field.*). */
export type Problem =
  | "outside"
  | "sea"
  | "offline"
  | "error"
  | "busy"
  | "slow"
  | "blocked"
  | "inside";

const known = <T>(v: T | "unknown" | undefined): T | undefined => (v === "unknown" ? undefined : v);
const still = (type: string) => ({
  [`${type}-translate-transition`]: { duration: 0, delay: 0 },
  [`${type}-opacity-transition`]: { duration: 0, delay: 0 },
});
/** `features` carried from a place to another. */
function carried(
  features: GeoJSON.Feature[],
  [x, y]: [number, number],
  [lon, lat]: [number, number],
): GeoJSON.Feature[] {
  const at = (c: unknown): unknown =>
    Array.isArray(c) && typeof c[0] === "number"
      ? [c[0] + lon - x, c[1] + lat - y]
      : (c as []).map(at);
  return features.map((f) => {
    const g = f.geometry as GeoJSON.Polygon;
    return { ...f, geometry: { ...g, coordinates: at(g.coordinates) as number[][][] } };
  });
}
const typeOf = (id: string): "line" | "fill" =>
  id.endsWith("-line") || OWN_STREETS.includes(id) ? "line" : "fill";

/** What a field is drawn for: whose, for which estimate, and where to say why there is none. */
export type FieldOf = {
  draft: () => Draft;
  est: () => number;
  why?: (problem: Problem | null) => void;
};

let taken: { field: DraftField; camera: string; holders: number } | null = null;
/** Ends what the last field let go of still draws (`handOver`). */
let leaving: (() => void) | null = null;

/** The field of the draft's camera, one for whoever draws it: let go by the last one, it goes once
 * nobody has taken it over (« valider » of a line hands it to the draft at rest: asked again, it
 * went out for half a second). Returns it with what lets it go. */
export function takeField(map: MlMap, of: FieldOf): { field: DraftField; release: () => void } {
  const camera = `${of.draft().adding ?? of.draft().cam.id}`;
  if (taken && taken.camera !== camera) {
    taken.field.remove();
    taken = null;
  }
  if (!taken) leaving?.();
  taken ??= { field: new DraftField(map, of), camera, holders: 0 };
  const mine = taken;
  mine.holders += 1;
  mine.field.of = of;
  let held = true;
  return {
    field: mine.field,
    release: () => {
      if (!held) return;
      held = false;
      mine.holders -= 1;
      queueMicrotask(() => {
        if (mine.holders || taken !== mine) return;
        taken = null;
        mine.field.remove();
      });
    },
  };
}

export class DraftField {
  /** The map's own drawing of the camera carries the field (nothing of the draft changes it). */
  private own: boolean;
  private streets: FilmedStreets;
  /** Where what is drawn was computed for, and where the camera is now (null: it stays). */
  private at: [number, number] | null = null;
  private ground: [number, number] | null = null;
  private shift: [number, number] = [0, 0];
  private stale = false;
  /** The sheet seen; the other one, unseen, takes the next answer. */
  private side: Side = 0;
  /** The answer drawn has something to draw; it is the possible field. */
  private drawn = false;
  private faint = false;
  /** The levels answered last, and for what. */
  private levels: GeoJSON.Feature[] = [];
  private key = "";
  private answer: Preview | null = null;
  private inflight: AbortController | null = null;
  /** What the device's own field was last worked out for, and what it is to be next. */
  private localKey = "";
  private next: { at?: [number, number]; direction?: number } | null = null;
  private frame = 0;
  private alive = true;
  private possible: GeoJSON.FeatureCollection = EMPTY;
  /** Stops waiting for the tiles of what was last given to draw. */
  private waiting: (() => void) | null = null;
  private restore: [string, string, unknown][] = [];
  /** The map's own first level, once read (`ownLevel`), and what of. */
  private read: { of: string; level: GeoJSON.Feature[] } | null = null;
  /** The opacity the map's own layers have (a curve on the zoom), by layer. */
  private full = new Map<string, unknown>();
  /** What was last set, by layer and property. */
  private last = new Map<string, string>();
  private timer = 0;
  private toldAt = 0;

  constructor(
    private map: MlMap,
    public of: FieldOf,
  ) {
    const { adding, cam } = of.draft();
    this.own = !adding;
    if (this.own) this.at = cam.lngLat;
    this.takeOwn();
    this.addLayers();
    this.streets = new FilmedStreets(map, STREETS);
    this.paint();
    // What stands around it, read before the first move asks for it.
    void buildingsAround(map, ...of.draft().origin());
  }

  remove(): void {
    if (!this.alive) return;
    this.alive = false;
    this.inflight?.abort();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.settle();
    for (const id of this.twins()) if (this.map.getLayer(id)) this.map.removeLayer(id);
    for (const side of SIDES)
      for (const id of [FIELD, POSSIBLE].map((v) => sheet(v, side)))
        if (this.map.getSource(id)) this.map.removeSource(id);
    this.last.clear();
    const streets = this.restore.filter(([id]) => OWN_STREETS.includes(id));
    for (const [id, prop, v] of this.restore) if (!OWN_STREETS.includes(id)) this.put(id, prop, v);
    const end = () => {
      this.streets.remove();
      for (const [id, prop, v] of streets) this.put(id, prop, v);
    };
    if (this.sent()) this.handOver(end);
    else end();
  }

  /** The map draws the camera where this field stands: what the draft said was sent. */
  private sent(): boolean {
    const { adding, cam } = this.of.draft();
    const id = adding ? null : numericId(cam.id);
    if (id === null || !this.ground || !isLive(id)) return false;
    const at = cameraPlace(this.map, id);
    return !at || metresBetween(at, this.ground) < 1;
  }

  /** The map has the field at once, its streets a moment later (filters.ts refreshFocus: the tiles
   * are read again): until then these stay, or those of the place it has left lit up again. */
  private handOver(end: () => void): void {
    const { map } = this;
    const stop = () => {
      leaving = null;
      map.off("idle", look);
      clearTimeout(late);
      end();
    };
    const look = () => {
      if (map.getSource(OWN_STREETS[1]) && map.querySourceFeatures(OWN_STREETS[1]).length) stop();
    };
    const late = window.setTimeout(stop, HAND_OVER_MS);
    map.on("idle", look);
    leaving = stop;
  }

  /** Nothing is drawn: no answer yet, or no field in it. */
  get empty(): boolean {
    return this.own ? !this.ownLevel().length : !this.drawn;
  }

  /** An answer still on its way is dropped (it is about a point left since). */
  abort(): void {
    this.inflight?.abort();
    this.next = null;
  }

  /** None aimed yet, or no other than the one it has: the field it has, for a new camera whose
   * direction is not known its possible one. */
  none(): void {
    if (this.aimed()) {
      void this.ask();
      return;
    }
    this.abort();
    this.settle();
    this.key = this.localKey = "";
    this.levels = [];
    this.data(FIELD, EMPTY, this.side);
    this.data(POSSIBLE, this.possible, this.side);
    this.faint = this.possible.features.length > 0;
    this.drawStreets();
  }

  /** The camera is over `ground`: what is drawn goes there with it. */
  follow(ground: [number, number]): void {
    this.ground = ground;
    if (!this.at) return;
    const away = this.at[0] !== ground[0] || this.at[1] !== ground[1];
    const a = this.map.project(this.at);
    const b = this.map.project(ground);
    const shift: [number, number] = away ? [b.x - a.x, b.y - a.y] : [0, 0];
    if (Math.hypot(shift[0] - this.shift[0], shift[1] - this.shift[1]) < 0.05) return;
    this.shift = shift;
    this.paint();
    this.streetsSoon();
    if (this.own || this.waiting || Math.hypot(...shift) < CARRIED_PX) return;
    const there = (fs: GeoJSON.Feature[]) => carried(fs, this.at ?? ground, ground);
    this.possible = { type: "FeatureCollection", features: there(this.possible.features) };
    this.draw(there(this.levels), this.faint ? this.possible : EMPTY, ground, this.stale);
  }

  /** The direction is known (the one being aimed; else the draft's), or none is asked of its kind:
   * a new camera's field is drawn, else its possible one. */
  private aimed(aiming?: number): boolean {
    const d = this.of.draft();
    if (!d.adding || aiming !== undefined || !d.opens("direction")) return true;
    const c = d.changes.direction;
    return c !== undefined && c !== "not_visible";
  }

  /** The body /api/modify/preview reads: the camera, where the draft puts it (`at`: the point
   * being chosen), its answers (`direction`: the one being aimed). */
  private body(at?: [number, number], direction?: number) {
    const d = this.of.draft();
    const c = d.drawn();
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
    // Where the map has it: not a move, whatever the point it is held over was read from.
    const moved = where && metresBetween(d.cam.lngLat, where) >= SAME_M;
    return {
      camera: d.cam.id,
      ...(moved ? { lon: where[0], lat: where[1], placement: "free" } : {}),
      ...answers,
    };
  }

  /** The field the device works out for `at` and `direction`, drawn on the next frame: called as
   * often as they change, one at a time, the last one always drawn. */
  show(at?: [number, number], direction?: number): void {
    this.next = { at, direction };
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      // One still coming in: its turn next (`draw`).
      if (this.waiting || !this.next || !this.alive) return;
      const { at, direction } = this.next;
      const [lon, lat] = at ?? this.of.draft().origin();
      const around = aroundNow(this.map, lon, lat);
      if (around) this.local(around, at, direction);
      else void this.come([lon, lat]);
    });
  }

  /** The camera on its own place again before the next frame: nothing of elsewhere is drawn. */
  unshow(): void {
    this.next = null;
  }

  /** The buildings of a place read, what is wanted since then drawn. */
  private async come(at: [number, number]): Promise<void> {
    const around = await buildingsAround(this.map, ...at);
    if (around && this.next && this.alive) this.show(this.next.at, this.next.direction);
  }

  /** The device's own field, in the server's words; null: none can be had here. */
  private local(around: Around, at?: [number, number], direction?: number): Preview | null {
    this.next = null;
    const d = this.of.draft();
    const cam = fieldCamera(d, { moved: at !== undefined, direction });
    if (!cam) return null;
    const from = at ?? d.origin();
    const key = this.keyFor(at, direction);
    const f = fieldAt(cam, around.plane.to(...from), around.obs);
    const features = f.bands.map(({ lv, b, r, polygons }): GeoJSON.Feature => {
      const coordinates = polygons.map((p) => p.map((ring) => ring.map(around.plane.back)));
      return {
        type: "Feature",
        properties: { lv, b, r },
        geometry: { type: "MultiPolygon", coordinates },
      };
    });
    const answer: Preview = {
      position: from,
      pulled: false,
      facade: null,
      facade_m: null,
      move_m: 0,
      inside_footprint: f.inside,
      origin: null,
      bands: { type: "FeatureCollection", features },
      build_id: "",
    };
    // The server's own is there already.
    if (key !== this.localKey && !(key === this.key && this.answer)) {
      this.localKey = key;
      this.given(answer, from, direction);
    }
    return answer;
  }

  /** What an answer gives to draw, and to say. */
  private given(r: Preview, from: [number, number], direction?: number): void {
    const est = this.of.est();
    const levels = (r.bands?.features ?? []).filter((f) => f.properties?.b === est);
    const shown = this.aimed(direction);
    if (!shown)
      this.possible = {
        type: "FeatureCollection",
        features: levels.filter((f) => f.properties?.lv === 1),
      };
    this.draw(shown ? levels : [], shown ? EMPTY : this.possible, from);
    // Aimed, and nothing to draw: a wall in the way, or the camera inside a building.
    const none = shown && !levels.length;
    this.why(none ? (r.inside_footprint ? "inside" : "blocked") : null);
  }

  private keyFor(at?: [number, number], direction?: number): string {
    return JSON.stringify([this.body(at, direction), this.of.est(), this.aimed(direction)]);
  }

  /** The field the send gives, drawn at once from the device, then as the server says it (to who is
   * signed in); what is drawn already is not asked again. Resolves with the server's answer, the
   * device's where the server is not asked; null: neither, or it is the map's own. */
  async ask(at?: [number, number], direction?: number): Promise<Preview | null> {
    this.abort();
    const d = this.of.draft();
    const body = this.body(at, direction);
    const from = at ?? d.origin();
    const same = Object.entries(body).every(([k, v]) => k === "camera" || v === undefined);
    if (!d.adding && same && this.mapHas()) {
      this.toOwn();
      return null;
    }
    const key = this.keyFor(at, direction);
    if (key === this.key && this.answer) {
      this.follow(from);
      return this.answer;
    }
    const ctrl = new AbortController();
    this.inflight = ctrl;
    const mine = buildingsAround(this.map, ...from).then((around) =>
      around && this.alive && !ctrl.signal.aborted ? this.local(around, at, direction) : null,
    );
    if (!signedIn()) {
      const r = await mine;
      if (!r && !ctrl.signal.aborted && this.alive) this.lost(offline() ? "offline" : null);
      return r;
    }
    let here = false;
    void mine.then((r) => {
      here = r !== null;
    });
    const slow = window.setTimeout(() => here || this.why("slow"), SLOW_MS);
    try {
      const r = await call<Preview>("POST", "/api/modify/preview", body, ctrl.signal);
      if (ctrl.signal.aborted || !this.alive) return null;
      this.key = key;
      this.answer = r;
      this.given(r, from, direction);
      return r;
    } catch (e) {
      if (ctrl.signal.aborted || !this.alive) return null;
      const code = e instanceof ApiError ? e.code : "";
      const refused =
        code === "outside_region" ? "outside" : code === "outside_communes" ? "sea" : null;
      if (refused) {
        this.lost(refused);
        return null;
      }
      // The device's own does as well; too far: the position's own check says it (the move's rule,
      // the same on both sides).
      const local = await mine;
      if (local || ctrl.signal.aborted || !this.alive) return null;
      this.lost(
        code === "too_far"
          ? null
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

  /** No field for this place: what is drawn is another's, it stays, paled. */
  private lost(problem: Problem | null): void {
    this.key = this.localKey = "";
    this.answer = null;
    this.stale = true;
    this.paint();
    this.why(problem);
  }

  private why(problem: Problem | null): void {
    this.of.why?.(problem);
  }

  /** Data computed for `from`, seen there once all its tiles are in, what was drawn before staying
   * carried till then. On the other sheet: the tiles come one by one from MapLibre's worker, and
   * on the one seen, a frame drawn between two of them had the new field under the old one's
   * shift, farther on by all the way made since. */
  private draw(
    levels: GeoJSON.Feature[],
    possible: GeoJSON.FeatureCollection,
    from: [number, number],
    stale = false,
  ): void {
    this.settle();
    const side: Side = this.side ? 0 : 1;
    const ids = [FIELD, POSSIBLE].map((id) => sheet(id, side));
    // Where it was worked out from goes with it: what the map draws tells its shift (the bench).
    const at = from.join();
    const features = levels.map((f) => ({ ...f, properties: { ...f.properties, at } }));
    this.data(FIELD, { type: "FeatureCollection", features }, side);
    this.data(POSSIBLE, possible, side);
    const done = () => {
      this.settle();
      this.side = side;
      this.own = false;
      this.faint = possible.features.length > 0;
      this.drawn = levels.length > 0 || this.faint;
      this.levels = levels;
      this.at = from;
      this.shift = [0, 0];
      this.stale = stale;
      this.paint();
      if (this.ground) this.follow(this.ground);
      this.drawStreets();
      if (this.next) this.show(this.next.at, this.next.direction);
    };
    const look = () => {
      if (ids.every((id) => this.map.isSourceLoaded(id))) done();
    };
    // « metadata »: the data are there, the source says it is loaded, its tiles are still the old
    // ones (their reload starts with « content », right after).
    const told = (e: MapSourceDataEvent) => {
      if (ids.includes(e.sourceId) && e.sourceDataType !== "metadata") look();
    };
    this.waiting = () => {
      this.map.off("sourcedata", told);
      this.map.off("idle", look);
    };
    this.map.on("sourcedata", told);
    // A tile that left the view as it came says nothing.
    this.map.on("idle", look);
  }

  private settle(): void {
    this.waiting?.();
    this.waiting = null;
  }

  private data(id: string, data: GeoJSON.FeatureCollection, side: Side): void {
    (this.map.getSource(sheet(id, side)) as GeoJSONSource | undefined)?.setData(data);
  }

  // --- the map's own drawing of the camera ---------------------------------------------------

  /** The map draws this camera's field, or will once its tiles are in: it is the open one, and no
   * filter hides it. */
  private mapHas(): boolean {
    const d = this.of.draft();
    const id = d.adding ? null : numericId(d.cam.id);
    if (id === null || !this.map.getLayer(ZONE[0])) return false;
    return JSON.stringify(this.map.getFilter(ZONE[0]) ?? null).includes(`["get","i"],${id}]`);
  }

  /** Its field's first level as the map has it (the whole of what it films). */
  private ownLevel(): GeoJSON.Feature[] {
    const est = this.of.est();
    const { cam } = this.of.draft();
    // Kept: right after a change of zoom, the tiles read at the new one are not in yet.
    const of = `${cam.id} ${cam.lngLat} ${est}`;
    if (this.read?.of === of) return this.read.level;
    const id = numericId(cam.id);
    if (id === null) return [];
    const level = cameraBands(this.map, id, [
      "all",
      ["==", ["get", "i"], id],
      ["==", ["get", "b"], est],
      ["==", ["get", "lv"], 1],
    ]).map(({ geometry }): GeoJSON.Feature => ({ type: "Feature", geometry, properties: {} }));
    this.read = level.length ? { of, level } : null;
    return level;
  }

  /** Nothing of the draft changes the field any more: the map's own again. */
  private toOwn(): void {
    this.settle();
    this.key = this.localKey = "";
    this.answer = null;
    this.stale = false;
    this.own = true;
    this.at = this.of.draft().cam.lngLat;
    this.shift = [0, 0];
    this.paint();
    if (this.ground) this.follow(this.ground);
    this.drawStreets();
    this.why(null);
  }

  /** The map's layers are this drawing's meanwhile: put back as they were at the end (but for
   * their transitions: nothing else fades them). One made since (the streets of a camera changed
   * for the first time on the page) is taken when it comes. */
  private takeOwn(): void {
    const { map } = this;
    for (const id of [...ZONE, ...OWN_STREETS]) {
      if (this.full.has(id) || !map.getLayer(id)) continue;
      const type = typeOf(id);
      for (const prop of [`${type}-opacity`, `${type}-translate`])
        this.restore.push([id, prop, map.getPaintProperty(id, prop as "line-opacity")]);
      this.full.set(id, map.getPaintProperty(id, `${type}-opacity`) ?? 1);
      for (const [prop, v] of Object.entries(still(type))) this.put(id, prop, v);
    }
  }

  // --- drawing -------------------------------------------------------------------------------

  private put(id: string, prop: string, v: unknown): void {
    if (!this.map.getLayer(id)) return;
    const said = JSON.stringify(v) ?? "";
    const key = `${id} ${prop}`;
    if (this.last.get(key) === said) return;
    this.last.set(key, said);
    this.map.setPaintProperty(id, prop as "line-opacity", v as never, { validate: false });
  }

  /** What carries the field shows, where the camera is; the other does not. */
  private paint(): void {
    this.takeOwn();
    const k = this.stale ? STALE : 1;
    const moved = this.shift[0] !== 0 || this.shift[1] !== 0;
    const full = (id: string) => scaled(this.full.get(id) as number, k);
    for (const id of ZONE) {
      const type = typeOf(id);
      this.put(id, `${type}-translate`, this.own ? this.shift : [0, 0]);
      this.put(id, `${type}-opacity`, this.own ? full(id) : 0);
      for (const side of SIDES) {
        const seen = side === this.side;
        this.put(twin(id, side), `${type}-translate`, seen ? this.shift : [0, 0]);
        this.put(twin(id, side), `${type}-opacity`, this.own || !seen ? 0 : full(id));
      }
    }
    // Its own streets stay on the ground: once it is moved, they are worked out again.
    for (const id of OWN_STREETS) this.put(id, "line-opacity", this.own && !moved ? 1 : 0);
    this.put(STREETS, "line-opacity", this.own && !moved ? 0 : k);
    for (const side of SIDES) {
      const seen = side === this.side;
      const line = sheet(`${POSSIBLE}-line`, side);
      this.put(sheet(POSSIBLE, side), "fill-translate", seen ? this.shift : [0, 0]);
      this.put(sheet(POSSIBLE, side), "fill-opacity", seen ? POSSIBLE_OPACITY * k : 0);
      this.put(line, "line-translate", seen ? this.shift : [0, 0]);
      this.put(line, "line-opacity", seen ? k : 0);
    }
  }

  private streetsSoon(): void {
    clearTimeout(this.timer);
    const wait = this.toldAt + STREETS_MS - performance.now();
    if (wait <= 0) this.drawStreets();
    else this.timer = window.setTimeout(() => this.alive && this.drawStreets(), wait);
  }

  /** The streets inside the field where it is now. */
  private drawStreets(): void {
    clearTimeout(this.timer);
    this.toldAt = performance.now();
    if (this.own && !this.shift[0] && !this.shift[1]) return;
    const level = this.own ? this.ownLevel() : this.levels.filter((f) => f.properties?.lv === 1);
    const by: [number, number] =
      this.at && this.ground ? [this.ground[0] - this.at[0], this.ground[1] - this.at[1]] : [0, 0];
    this.streets.draw(piecesOf(level, by));
  }

  private twins(): string[] {
    return SIDES.flatMap((side) => [
      ...ZONE.map((id) => twin(id, side)),
      sheet(POSSIBLE, side),
      sheet(`${POSSIBLE}-line`, side),
    ]);
  }

  private addLayers(): void {
    const { map } = this;
    const style = map.getStyle().layers;
    const p = palette();
    const below =
      UNDER.find((id) => map.getLayer(id)) ?? style.find((l) => l.type === "symbol")?.id;
    for (const side of SIDES) {
      const [field, possible] = [sheet(FIELD, side), sheet(POSSIBLE, side)];
      for (const id of [field, possible])
        if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY, tolerance: 0 });
      // The twins of the map's own layers for the open camera: the same field, drawn alike.
      for (const id of ZONE) {
        const own = style.find((l) => l.id === id);
        if (!own || map.getLayer(twin(id, side))) continue;
        const { "source-layer": _, ...like } = own as LayerSpecification & {
          "source-layer"?: string;
        };
        const type = typeOf(id);
        const lv = LEVELS.find((v) => id.startsWith(`focus-zone-${v}`));
        map.addLayer(
          {
            ...like,
            id: twin(id, side),
            source: field,
            filter: ["==", ["get", "lv"], lv],
            paint: { ...like.paint, [`${type}-opacity`]: 0, ...still(type) },
          } as LayerSpecification,
          ZONE[0],
        );
      }
      if (map.getLayer(possible)) continue;
      map.addLayer(
        {
          id: possible,
          type: "fill",
          source: possible,
          paint: { "fill-color": p.field, "fill-opacity": 0, ...still("fill") },
        } as LayerSpecification,
        below,
      );
      map.addLayer(
        {
          id: sheet(`${POSSIBLE}-line`, side),
          type: "line",
          source: possible,
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": p.fieldLine,
            "line-width": POSSIBLE_WIDTH,
            "line-dasharray": ["literal", POSSIBLE_DASH],
            "line-opacity": 0,
            ...still("line"),
          },
        } as LayerSpecification,
        below,
      );
    }
  }
}

const twin = (id: string, side: Side): string => sheet(id.replace("focus-zone", FIELD), side);
