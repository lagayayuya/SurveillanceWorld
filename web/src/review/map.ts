// The suivi's small map (« voir », « sur la carte → », « ses caméras sur la carte »): the
// basemap in the page's theme (Surveillance Go's tokens when data-ui="go": basemap.ts and
// theme.ts read them), and the cameras GET /api/review/suivi/map gives at their effective
// position: a filled disc for a camera on the map, a ring for one undone or removed (shapes,
// never a colour alone, say which; the legend under it names them). One map for the page,
// its container moved into the panel that asks for it.
import { type GeoJSONSource, LngLatBounds, Map as MlMap } from "maplibre-gl";
import { basemap, basemapLayers } from "../basemap";
import { t } from "../i18n";
import { palette } from "../theme";

export type MapFeature = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: {
    camera: string;
    exists: boolean;
    removed: boolean;
    changes?: { status: string }[];
  };
};
export type MapAnswer = { type: "FeatureCollection"; features: MapFeature[]; truncated?: boolean };

/** A camera's mark: on the map (« sur la carte ») or not any more (« annulée »). */
export const markOf = (f: MapFeature): "on" | "off" => {
  const p = f.properties;
  const changes = p.changes ?? [];
  const allUndone = changes.length > 0 && changes.every((c) => c.status === "undone");
  return !p.exists || p.removed || allUndone ? "off" : "on";
};

export class ReviewMap {
  readonly box: HTMLElement;
  readonly legend: HTMLParagraphElement;
  private container: HTMLElement;
  private map: MlMap | null = null;

  constructor() {
    this.box = document.createElement("div");
    this.box.className = "sv-mapbox";
    this.container = document.createElement("div");
    this.container.className = "sv-mapcanvas";
    this.container.id = "suivi-map";
    this.container.setAttribute("role", "img");
    this.legend = document.createElement("p");
    this.legend.className = "t2 sm sv-legend";
    this.legend.id = "suivi-map-legend";
    this.container.setAttribute("aria-labelledby", "suivi-map-legend");
    this.box.append(this.container, this.legend);
  }

  private ensure(): MlMap {
    if (this.map) return this.map;
    const base = window.location.origin;
    const theme = basemap();
    const p = palette();
    const map = new MlMap({
      container: this.container,
      center: [2.35, 48.86],
      zoom: 15,
      maxZoom: 20,
      attributionControl: { compact: true },
      style: {
        version: 8,
        glyphs: `${base}/basemap/fonts/{fontstack}/{range}.pbf`,
        sprite: `${base}/basemap/sprites/${theme.sprite}`,
        sources: {
          protomaps: { type: "vector", url: `pmtiles://${base}/basemap/basemap.pmtiles` },
          sel: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
        },
        layers: [
          ...basemapLayers(theme),
          {
            id: "sel-point",
            type: "circle",
            source: "sel",
            paint: {
              "circle-radius": 6,
              "circle-color": ["match", ["get", "mark"], "on", p.ink, "rgba(0,0,0,0)"],
              "circle-stroke-color": p.ink,
              "circle-stroke-width": 2,
            },
          },
        ],
      },
    });
    // An image a basemap layer names and only the map's page adds: an empty one here.
    map.on("styleimagemissing", (e: { id: string }) => {
      if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    // The benches read what the map draws.
    (window as unknown as { __suiviMap: MlMap }).__suiviMap = map;
    new ResizeObserver(() => map.resize()).observe(this.container);
    this.map = map;
    return map;
  }

  /** Draw the cameras of an answer of GET /api/review/suivi/map and frame them. */
  draw(answer: MapAnswer): void {
    const map = this.ensure();
    const features = answer.features.map((f) => ({
      ...f,
      properties: { ...f.properties, mark: markOf(f) },
    }));
    const on = features.filter((f) => f.properties.mark === "on").length;
    this.legend.textContent = features.length
      ? t("go.suivi.map.legend", { on, off: features.length - on })
      : t("go.suivi.map.none");
    const put = () => {
      (map.getSource("sel") as GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features,
      } as GeoJSON.FeatureCollection);
      if (!features.length) return;
      const b = new LngLatBounds();
      for (const f of features) b.extend(f.geometry.coordinates);
      map.fitBounds(b, { padding: 32, maxZoom: 18, duration: 0 });
    };
    if (map.isStyleLoaded()) put();
    else map.once("load", put);
  }

  /** Into `host` (the panel's place for it), the map resized there. */
  mount(host: Element): void {
    if (this.box.parentElement !== host) host.replaceChildren(this.box);
    this.map?.resize();
  }
}
