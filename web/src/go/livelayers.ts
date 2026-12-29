// The living layer on the map (go/live.ts fetches it; docs/interface/map.md « The living
// layer »). Each layer of the tiles that draws or hits a camera or its field (source `detail`,
// source layers `cameras` and `bands`: the cameras, their hit target, the selected one, the
// three levels' fills and outlines, the focused zone) gets a twin right above it, the same
// layer on the living layer's GeoJSON — so that a live camera is drawn exactly as a tiles'
// camera of its kind, its field as a tiles' field, in the same stacking (water and buildings
// above them, a higher level over a lower one).
//
// One seam keeps the twins true: the map's setFilter, setPaintProperty and setLayoutProperty
// are wrapped here. Whoever sets a tiles' layer (the filters' panel, the focus, the add's
// dimming, the theme) sets its twin alike; and a tiles' layer's filter is always composed with
// « not a masked camera » (`["id"]` for cameras, `i` for bands), whatever filter it is given.
// The old review-mode proposals' layers (participate/proposals.ts) are composed the same way
// with « nothing » once the living layer is known to publish on receipt: a send is published,
// nothing is pending on the map.
import type {
  FilterSpecification,
  GeoJSONFeature,
  GeoJSONSource,
  LayerSpecification,
  MapGeoJSONFeature,
  MapLayerMouseEvent,
  Map as MlMap,
} from "maplibre-gl";
import { onSession } from "../account/session";
import type { CameraProps } from "../cameratable";
import { loadConfig } from "../config";
import { CITY_FADE } from "../layers";
import { call } from "../participate/api";
import { type Box, boxOf } from "./filmed";
import { piecesOf } from "./filmedstreets";
import {
  drawn,
  farBands,
  fromCamera,
  isUnread,
  LiveClient,
  type LiveFeature,
  type LiveState,
  liveProps,
  maskedIds,
  numericId,
  type SinceBuild,
  sinceBuild,
  stateOf,
  withMask,
} from "./live";
import { streetlessSince } from "./streetless";

export const LIVE_CAMERAS = "live-cameras";
export const LIVE_BANDS = "live-bands";
/** A tiles' layer's twin on the living layer. */
export const twinId = (id: string) => `${id}~live`;
/** The old proposals' sources (participate/proposals.ts). */
const PROPOSALS = new Set(["proposals", "proposal-moves", "proposal-field"]);
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const NOTHING: FilterSpecification = ["literal", false];

/** A camera as the map's layers give it (a tiles' feature, or the living layer's in its shape). */
export type CameraFeature = Pick<MapGeoJSONFeature, "id" | "geometry" | "properties" | "type">;

/** What the screens are given (`ctx.live`, go/views.ts). */
export type LiveApi = {
  /** Ask the view again now (after a send, an undo, a « Rétablir »); resolves once drawn. */
  refresh(): Promise<void>;
  /** A camera's feature as the map draws it: the living layer's when it differs from the
   * tiles', else the tiles' (loaded), else built from GET /api/camera; null when removed or
   * unknown. Waits for a fetch under way. */
  cameraFeature(id: string): Promise<CameraFeature | null>;
  /** How the living layer changes a camera: added, moved, reshaped, removed; null when it
   * draws the tiles' camera (or the view holding it was never fetched). */
  liveState(id: string): LiveState | null;
  /** Told after each change of what the living layer draws; returns what stops it. */
  on(listener: () => void): () => void;
};

type Kind = "cameras" | "bands";

export class LiveLayers implements LiveApi {
  readonly client: LiveClient;
  private ids: number[] = [];
  private idSet = new Set<number>();
  /** The tiles' layers' own filters (before the mask). */
  private raw = new Map<string, FilterSpecification | null | undefined>();
  /** Old proposals' layers, by id. */
  private proposals = new Set<string>();
  private liveMode = false;
  /** The tiles' properties of live cameras, kept once seen (the tile may be unloaded later). */
  private tiles = new Map<string, Record<string, unknown>>();
  private ready = false;
  private orig: {
    setFilter: MlMap["setFilter"];
    setPaintProperty: MlMap["setPaintProperty"];
    setLayoutProperty: MlMap["setLayoutProperty"];
    addLayer: MlMap["addLayer"];
  };

  constructor(
    private map: MlMap,
    minZoom: number,
  ) {
    this.client = new LiveClient({
      call,
      minZoom,
      // Below it, where each stands and what it films, simplified, from the streets' first zoom.
      pointsFrom: CITY_FADE[1],
      settled: () => map.triggerRepaint(),
      view: () => {
        // Not map.loaded(): a style just changed (the filters set at "load") reads unloaded.
        if (!this.ready) return null;
        const b = map.getBounds();
        return { zoom: map.getZoom(), box: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] };
      },
    });
    this.orig = {
      setFilter: map.setFilter.bind(map),
      setPaintProperty: map.setPaintProperty.bind(map),
      setLayoutProperty: map.setLayoutProperty.bind(map),
      addLayer: map.addLayer.bind(map),
    };
    this.wrap();
    const start = () => {
      this.addTwins();
      this.ready = true;
      void this.client.refresh();
    };
    if (map.isStyleLoaded()) start();
    else map.once("load", start);
    map.on("moveend", () => {
      // While a mode slides the map under its reticle (add, move), no fetch on every move:
      // its send refreshes (participate/proposals.ts does the same).
      if (!document.body.classList.contains("moving")) this.client.moved();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void this.client.refresh();
    });
    this.client.on(() => this.draw());
    // Tiles loaded after a live camera was drawn: its tiles' properties (who films, flags).
    map.on("idle", () => {
      if (this.missingTiles()) this.draw();
    });
    onSession((s) => {
      this.setLiveMode(this.liveMode || (s.state === "signed" && s.me.validation === "live"));
    });
    // The site says it for a visitor without a session too (GET /api/config).
    void loadConfig().then((c) => this.setLiveMode(this.liveMode || c.validation === "live"));
  }

  // --- the screens' API -------------------------------------------------------------------

  refresh(): Promise<void> {
    return this.client.refresh();
  }

  on(listener: () => void): () => void {
    return this.client.on(listener);
  }

  liveState(id: string): LiveState | null {
    const f = this.client.state.get(id);
    return f ? stateOf(f.p) : null;
  }

  /** Whether the field drawn of a camera of the map (its tiles' or live feature's properties) is too
   * small, in estimate `est`, to say what it films. */
  unread(props: Record<string, unknown>, est: number): boolean {
    return isUnread(props, this.client.state.get(String(props.id))?.p ?? null, est);
  }

  async cameraFeature(id: string): Promise<CameraFeature | null> {
    await this.settled();
    if (this.client.state.has(id) || this.tileFeature(id)) return this.find(id);
    try {
      const at = fromCamera(
        await call<unknown>("GET", `/api/camera?camera=${encodeURIComponent(id)}`),
      );
      const n = numericId(id);
      if (!at || n === null) return null;
      return {
        type: "Feature",
        id: n,
        geometry: { type: "Point", coordinates: at.at },
        properties: at.props,
      } as CameraFeature;
    } catch {
      return null; // 404 unknown or hidden, 410 removed, offline
    }
  }

  // --- main.ts's hooks ----------------------------------------------------------------------

  /** A camera by id as the map draws it now (sync): the living layer's, the tiles' unless
   * masked; null when removed or not loaded. */
  find(id: string): CameraFeature | null {
    const f = this.client.state.get(id);
    if (f) return f.p.removed ? null : this.liveFeature(f);
    return this.tileFeature(id);
  }

  /** A fetch scheduled or under way (a link waits for it before opening a tiles' camera that
   * may have moved or gone). */
  busy(): boolean {
    return this.client.busy();
  }

  /** `layers` and their twins, those in the style (a query for rendered features). */
  withTwins(layers: string[]): string[] {
    return [...layers, ...layers.map(twinId).filter((id) => this.map.getLayer(id))];
  }

  /** Whether the tiles' camera of feature id `n` is masked (its field is the living layer's). */
  masks(n: number): boolean {
    return this.idSet.has(n);
  }

  // --- drawing ------------------------------------------------------------------------------

  private async settled(): Promise<void> {
    for (let i = 0; i < 3 && this.client.busy(); i++) {
      await new Promise<void>((done) => {
        const off = this.client.on(() => {
          off();
          done();
        });
        setTimeout(() => {
          off();
          done();
        }, 1500);
      });
    }
  }

  private liveFeature(f: LiveFeature): CameraFeature | null {
    const fc = drawn(new Map([[f.p.c, f]]), this.tiles).cameras.features[0];
    if (!fc) return null;
    return {
      type: "Feature",
      id: fc.id as number,
      geometry: fc.geometry,
      properties: fc.properties ?? {},
    };
  }

  private tileFeature(id: string): CameraFeature | null {
    const n = numericId(id);
    if (n !== null && this.idSet.has(n)) return null;
    return (
      this.map
        .querySourceFeatures("detail", { sourceLayer: "cameras" })
        .find((c) => c.properties.id === id) ?? null
    );
  }

  /** A live camera that is not an add whose tiles' properties are not known yet, and whose
   * tile is now loaded. */
  private missingTiles(): boolean {
    const wanted = [...this.client.state.values()]
      .filter((f) => !f.p.added && !f.p.removed && !this.tiles.has(f.p.c))
      .map((f) => f.p.c);
    return wanted.length > 0 && this.readTiles(wanted);
  }

  /** The tiles' properties of `ids`, kept; true when some were found. */
  private readTiles(ids: string[]): boolean {
    if (!ids.length || !this.map.getSource("detail")) return false;
    let found = false;
    for (const f of this.map.querySourceFeatures("detail", {
      sourceLayer: "cameras",
      filter: ["in", ["get", "id"], ["literal", ids]],
    })) {
      const c = String(f.properties.id);
      if (this.tiles.has(c)) continue;
      this.tiles.set(c, { ...f.properties });
      found = true;
    }
    return found;
  }

  private draw(): void {
    if (!this.ready) return;
    const state = this.client.state;
    this.readTiles([...state.keys()].filter((c) => !this.tiles.has(c)));
    const { cameras, bands } = drawn(state, this.tiles);
    (this.map.getSource(LIVE_CAMERAS) as GeoJSONSource | undefined)?.setData(cameras);
    (this.map.getSource(LIVE_BANDS) as GeoJSONSource | undefined)?.setData(bands);
    since = sinceBuild(state);
    streetlessSince(this.map, new Set(state.keys()));
    for (const l of told) l();
    const ids = maskedIds(state);
    if (ids.join() !== this.ids.join()) {
      this.ids = ids;
      this.idSet = new Set(ids);
      // Not the old proposals', kept in `raw` too: they have their own filter (setLiveMode).
      for (const [id, f] of this.raw) if (this.kind(id)) this.setTiles(id, f);
    }
    if (this.client.seen) this.setLiveMode(true);
  }

  private setLiveMode(on: boolean): void {
    if (on === this.liveMode) return;
    this.liveMode = on;
    for (const id of this.proposals)
      if (this.map.getLayer(id)) this.orig.setFilter(id, this.proposalFilter(id));
  }

  // --- the seam: the tiles' layers and their twins ------------------------------------------

  private kind(id: string): Kind | null {
    const l = this.map.getLayer(id) as { source?: string; sourceLayer?: string } | undefined;
    if (l?.source !== "detail") return null;
    return l.sourceLayer === "cameras" || l.sourceLayer === "bands" ? l.sourceLayer : null;
  }

  private setTiles(id: string, filter: FilterSpecification | null | undefined): void {
    const key = this.kind(id) === "bands" ? ["get", "i"] : ["id"];
    this.orig.setFilter(id, withMask(filter, key, this.ids) as FilterSpecification);
  }

  private proposalFilter(id: string): FilterSpecification | null {
    return this.liveMode ? NOTHING : ((this.raw.get(id) ?? null) as FilterSpecification | null);
  }

  private wrap(): void {
    const map = this.map;
    const { setPaintProperty, setLayoutProperty, addLayer } = this.orig;
    map.setFilter = (id, filter, options) => {
      if (this.proposals.has(id)) {
        this.raw.set(id, filter);
        return this.orig.setFilter(id, this.proposalFilter(id), options);
      }
      if (!this.kind(id)) return this.orig.setFilter(id, filter, options);
      this.raw.set(id, filter);
      this.setTiles(id, filter);
      if (map.getLayer(twinId(id))) this.orig.setFilter(twinId(id), filter, options);
      return map;
    };
    map.setPaintProperty = (id, name, value, options) => {
      setPaintProperty(id, name, value, options);
      if (this.kind(id) && map.getLayer(twinId(id)))
        setPaintProperty(twinId(id), name, value, options);
      return map;
    };
    map.setLayoutProperty = (id, name, value, options) => {
      setLayoutProperty(id, name, value, options);
      if (this.kind(id) && map.getLayer(twinId(id)))
        setLayoutProperty(twinId(id), name, value, options);
      return map;
    };
    map.addLayer = (layer, before) => {
      const source = "source" in layer ? layer.source : undefined;
      if (typeof source !== "string" || !PROPOSALS.has(source)) return addLayer(layer, before);
      const spec = layer as LayerSpecification & { filter?: FilterSpecification };
      this.proposals.add(spec.id);
      this.raw.set(spec.id, spec.filter);
      const filter = this.proposalFilter(spec.id);
      return addLayer({ ...spec, ...(filter ? { filter } : {}) } as LayerSpecification, before);
    };
  }

  /** Each tiles' camera or band layer's twin, right above it (the style's order kept). */
  private addTwins(): void {
    const map = this.map;
    if (!map.getSource(LIVE_CAMERAS)) map.addSource(LIVE_CAMERAS, { type: "geojson", data: EMPTY });
    if (!map.getSource(LIVE_BANDS)) map.addSource(LIVE_BANDS, { type: "geojson", data: EMPTY });
    const layers = map.getStyle().layers;
    layers.forEach((l, i) => {
      const kind = this.kind(l.id);
      if (!kind || map.getLayer(twinId(l.id))) return;
      if (!this.raw.has(l.id)) this.raw.set(l.id, (l as { filter?: FilterSpecification }).filter);
      const { "source-layer": _, ...spec } = l as LayerSpecification & { "source-layer"?: string };
      const twin = {
        ...spec,
        id: twinId(l.id),
        source: kind === "cameras" ? LIVE_CAMERAS : LIVE_BANDS,
        filter: this.raw.get(l.id) ?? undefined,
      } as LayerSpecification;
      if (!(twin as { filter?: unknown }).filter) delete (twin as { filter?: unknown }).filter;
      map.addLayer(twin, layers[i + 1]?.id);
    });
    // The hit target's hover ring, as main.ts gives the tiles' (camera-hit).
    let hovered: number | undefined;
    const ref = (id: number) => ({ source: LIVE_CAMERAS, id });
    const hit = twinId("camera-hit");
    if (!map.getLayer(hit)) return;
    map.on("mousemove", hit, (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.id as number | undefined;
      if (id === hovered) return;
      if (hovered !== undefined) map.setFeatureState(ref(hovered), { hover: false });
      hovered = id;
      if (id !== undefined) map.setFeatureState(ref(id), { hover: true });
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", hit, () => {
      if (hovered !== undefined) map.setFeatureState(ref(hovered), { hover: false });
      hovered = undefined;
      map.getCanvas().style.cursor = "";
    });
  }
}

let since: SinceBuild = { left: [], here: [] };
const told = new Set<() => void>();
/** The cameras no longer as the build's files have them, those the living layer was told of. */
export const liveSince = (): SinceBuild => since;
/** Told each time they change. */
export const onLiveSince = (l: () => void): void => void told.add(l);

let current: LiveLayers | null = null;
type LiveField = {
  at: [number, number];
  props: CameraProps & { id: string };
  bands: GeoJSON.Feature[];
  /** Where it films; its place alone when nowhere. */
  box: Box;
  /** The estimates in which its field says nothing of what it films (live.ts isUnread). */
  unread: number[];
};
const fields = new WeakMap<LiveFeature["p"], LiveField>();
/** The cameras of the living layer and their fields, seen or not: whole, or as told from afar. */
export const liveFields = (): LiveField[] =>
  [...(current?.client.state.values() ?? [])].flatMap((f) => {
    if (f.p.removed) return [];
    let one = fields.get(f.p);
    if (one?.at !== f.at) {
      const bands = f.p.bands?.features ?? farBands(f);
      const box = boxOf([f.at, ...piecesOf(bands).flatMap((rings) => rings[0])]);
      one = { at: f.at, props: liveProps(f), bands, box, unread: f.p.unread ?? [] };
      fields.set(f.p, one);
    }
    return [one];
  });

/** The living layer on `map`, made once (main.ts, at start). */
export function attachLive(map: MlMap, minZoom: number): LiveLayers {
  current ??= new LiveLayers(map, minZoom);
  // The benches' view of it (bench/smoke-live.mjs).
  (window as unknown as { __live: LiveLayers }).__live = current;
  return current;
}

/** Ask the view again now (the old editor's send left the queue: participate/index.ts). */
export const refreshLive = (): Promise<void> => current?.refresh() ?? Promise.resolve();

/** Whether a camera of the tiles (its feature id) is drawn by the living layer instead: moved,
 * reshaped… since the build. */
export const isLive = (id: number): boolean => current?.masks(id) ?? false;

/** Where a camera of the tiles (its feature id) is drawn now: by the living layer when it has it,
 * else by the tiles; null when neither draws it. */
export function cameraPlace(map: MlMap, id: number): [number, number] | null {
  const filter: FilterSpecification = ["==", ["id"], id];
  const [f] = isLive(id)
    ? map.getSource(LIVE_CAMERAS)
      ? map.querySourceFeatures(LIVE_CAMERAS, { filter })
      : []
    : map.querySourceFeatures("detail", { sourceLayer: "cameras", filter });
  return f?.geometry.type === "Point" ? (f.geometry.coordinates as [number, number]) : null;
}

/** Its number in the build's streets (the tiles' `n`; the living layer's cameras have none); null:
 * no loaded tile has it. */
export function cameraNumber(map: MlMap, id: number): number | null {
  const filter: FilterSpecification = ["==", ["id"], id];
  const [f] = map.querySourceFeatures("detail", { sourceLayer: "cameras", filter });
  const n = f?.properties.n;
  return typeof n === "number" ? n : null;
}

/** A camera's bands as drawn (focus.ts: its reach tags, its framing, the sheet's reaches): the
 * living layer's for a masked camera, else the tiles'. */
export function cameraBands(map: MlMap, id: number, filter: FilterSpecification): GeoJSONFeature[] {
  if (isLive(id))
    return map.getSource(LIVE_BANDS) ? map.querySourceFeatures(LIVE_BANDS, { filter }) : [];
  return map.querySourceFeatures("detail", { sourceLayer: "bands", filter });
}
