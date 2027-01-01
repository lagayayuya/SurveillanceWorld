import {
  type AddProtocolAction,
  addProtocol,
  type LayerSpecification,
  type MapGeoJSONFeature,
  type MapLayerMouseEvent,
  type MapOptions,
  type Map as MlMap,
  type PaddingOptions,
  setWorkerUrl,
} from "maplibre-gl";
// MapLibre 6 ships its worker as a separate module; Vite must bundle it (`?worker&url`).
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Point } from "geojson";
import { findTile, PMTiles, Protocol, zxyToTileId } from "pmtiles";
import { forgetSync } from "./account/osm";
import { followSession, onSession, rememberAccount, session, uncounted } from "./account/session";
import type { AreaProps } from "./area";
import { parentCommune } from "./arrondissements";
import { makeMap } from "./blindmap";
import { BottomSheet } from "./bottomsheet";
import { lowestZoom, recentre } from "./bounds";
import { DEFAULT_CONFIG, loadConfig } from "./config";
import { DEBUG, debugEvent, debugInit } from "./debug";
import { keepAround } from "./fararound";
import { clearOf } from "./fieldframe";
import { FilterPanel, initialEstimate, type Meta, withoutDirection } from "./filters";
import { cameraReaches, drawnArea, type Focus, fieldBounds, type LabelRoom } from "./focus";
import { installGestures } from "./gestures";
import { firstVisit } from "./go/accueil/visit";
import { risen } from "./go/commune/aside.ts";
import { areaFrame, areasOf } from "./go/commune/frames";
import { OVER } from "./go/commune/framing.ts";
import { Ground } from "./go/commune/ground";
import { hovered as areaHovered, onHover, watchHover } from "./go/commune/hover";
import { depOf } from "./go/commune/model";
import { paintNames, watchNames } from "./go/commune/names";
import { compass } from "./go/compass";
import { land, landingNow, takeLanding } from "./go/connexion/land";
import { configureGoData } from "./go/data";
import type { CameraMap } from "./go/fiche/hooks";
import { MapLegend } from "./go/filtres/legende";
import { pressedCount } from "./go/filtres/model";
import { handTilts, steadyPinch } from "./go/flat";
import { watchFrance } from "./go/france";
import { iconToMap } from "./go/horsligne/icon";
import type { LegacyCtx, LegacyHooks } from "./go/legacy/hooks";
import { scopeLegacy } from "./go/legacy/scope";
import { attachLive } from "./go/livelayers";
import { mountMissing } from "./go/pages/missing";
import { inside, learn, outside, turn } from "./go/paths";
import type { Params } from "./go/router";
import { type Arrival, browserEnv, type Mounted, type RouteMatch, Router } from "./go/router";
import { Shell } from "./go/shell";
import { ALONE, leastField, watchStreetless } from "./go/streetless";
import { follow, shareLink, textRead } from "./go/texte";
import { boxFrom, onScreen } from "./go/turned";
import { ROUTES, resolve, resolver, route } from "./go/views";
import { onHandover, paintHandover, watchHandover } from "./handover";
import { hitWhenShown, skipHitsIf } from "./hit";
import { locale, t, tp } from "./i18n";
import { addImages, GO_TAG_PREFIX, loadStickers, TAG_PREFIX } from "./icons";
import { loadCameraGap, SITE_INDEX } from "./index-flag";
import { installKeyboard } from "./keyboard";
import { type Box, keepLabelsClear } from "./labelroom";
import {
  areaFillOpacities,
  BASEMAP_MIN,
  BUILDINGS,
  CAMERA_HIT_RADIUS,
  COMMUNES_PROBE,
  DEFAULT_LEVEL,
  DETAIL_MIN,
  drawnBasemap,
  FOCUS_MARKER_RADIUS,
  FOCUS_MARKER_RING,
  firstPlace,
  focusMarkerLayers,
  focusMarkerSource,
  PROPOSAL_HIT,
  PROPOSAL_LINK_DASH,
  PROPOSAL_LINK_WIDTH,
  PROPOSAL_TAPE,
  proposalHitLayers,
  proposalHover,
  proposalLinkHalo,
  proposalTapeLayers,
  sources,
  stacked,
  surveillanceLayers,
} from "./layers";
import { isPhone } from "./layout";
import { blind, dressLite, initLite, lite, onLite } from "./lite";
import { endFirstLoad, failFirstLoad } from "./loading";
import { EMPTY, Locate } from "./locate";
import { MAP_EDGE, meltEdge, SEA, seaAround } from "./mapedge";
import { swapUnder } from "./modeswap";
import { calm } from "./motion";
import { inward, middle, nudge } from "./nudge";
import * as offline from "./offline";
import { Participation } from "./participate";
import { call, callsWithout } from "./participate/api";
import { areaCodeAt, nearestStreet } from "./participate/place";
import { cameraOf } from "./participate/queue";
import { tracker } from "./position";
import { prefetching, wanted as prefetchWanted } from "./prefetch";
import * as registreEntree from "./registre/entree";
import "./style.css";
import { basemap, basemapLayers } from "./basemap";
import {
  colourMap,
  followMode,
  initTheme,
  type Palette,
  palette,
  themeFonts,
  toggleMode,
} from "./theme";
import { tileWatch } from "./tilewatch";
import { Touches } from "./touches";
import {
  hashOf,
  isAside,
  mapAddress,
  onArrival,
  putRight,
  readHash,
  readParam,
  resumed,
  setAside,
  writeAddress,
  writeHash,
  writeParams,
} from "./url";

const base = window.location.origin;
iconToMap();
// What this device keeps, and whether there is a network (offline/): before any request.
offline.watchNet();
callsWithout(offline.api);
const keptRead = offline.startKept();
// Who is signed in (lot « comptes »), asked at once: the sheets and the ticket read it.
followSession(offline);
// The site's counter of map loads (hit.ts): this page, once it is shown. It waits for who is
// signed in only, the team's visits left out; nothing waits for it.
skipHitsIf(uncounted);
hitWhenShown("map");
setWorkerUrl(workerUrl);
// A tile request can fail with a transient network error while the tile is still needed
// (measured in the bench: tile still wanted, reloaded fine afterwards). Retry once on such
// an error; never on an abort; a second failure is said over the map (tilewatch.ts). The archive's
// reader is let go with the failure: it keeps a header or a directory that never came, and would
// answer « failed » for as long as the page lives.
const pmtiles = new Protocol();
const loadTile: AddProtocolAction = async (params, abortController) => {
  const archive = /^pmtiles:\/\/(.+\.pmtiles)/.exec(params.url)?.[1] ?? "";
  for (let attempt = 0; ; attempt++) {
    const reader = pmtiles.get(archive);
    try {
      return (await pmtiles.tilev4(params, abortController)) as Awaited<
        ReturnType<AddProtocolAction>
      >;
    } catch (err) {
      if (!abortController.signal.aborted && pmtiles.get(archive) === reader)
        pmtiles.tiles.delete(archive);
      if (attempt >= 1 || abortController.signal.aborted || !(err instanceof TypeError)) throw err;
      window.__tileRetries = (window.__tileRetries ?? 0) + 1;
    }
  }
};
// The tiles around the view fetched while the map rests (prefetch.ts): started below, once
// the map exists.
/** The directories that lead to a tile (pmtiles getZxyAttempt, without the tile): the archive's
 * reader keeps them. */
const readDirectories = async (url: string, z: number, x: number, y: number) => {
  const reader = pmtiles.get(url.slice("pmtiles://".length));
  if (!reader) return;
  const id = zxyToTileId(z, x, y);
  const header = await reader.getHeader();
  let [offset, length] = [header.rootDirectoryOffset, header.rootDirectoryLength];
  for (let depth = 0; depth < 4; depth++) {
    const directory = await reader.cache.getDirectory(reader.source, offset, length, header);
    const entry = findTile(directory, id);
    if (!entry || entry.runLength > 0) return;
    [offset, length] = [header.leafDirectoryOffset + entry.offset, entry.length];
  }
};
const sea = seaAround(offline.keptFirst(loadTile));
const prefetch = prefetching(sea.loader, readDirectories);
const watch = tileWatch(prefetch.loader);
addProtocol("pmtiles", watch.loader);

/** A camera's tile properties, as the map's features give them. */
type CameraProps = Record<string, string | number | undefined>;

// « mode léger » before the map, which is made in it (lite.ts).
initLite();
// The theme first: Surveillance Go's (html[data-ui="go"], its tokens and kit), the stickers drawn
// from them once they are in, before the map's style is built (icons.ts reads the ui). The
// register (a build with the index) keeps its punk skin inside the page (go/legacy/scope.ts).
const themed = initTheme("go");
const stickers = themed.then(() => loadStickers());
if (SITE_INDEX) scopeLegacy();
// The legal pages' links and opener (legal/index.ts; the pages: go/pages/legal.ts), beside it.
const legalModule = import("./legal");
// The register (registre/hote.ts): a register page's address opens it over the map, its code
// asked beside the map's. Only in a build with the index (index-flag.ts; registre/entree.ts is an
// empty module without it, vite.config.ts): otherwise nothing of the register is wired below, and
// a register path is the map's (url.ts).
const registreKit = SITE_INDEX ? registreEntree : null;
registreKit?.prefetchRegistre();
const registreAtStart = registreKit?.REGISTRE.test(window.location.pathname) ?? false;
const landing = readParam("osm") !== null || readParam("compte") !== null;
// What the API says of the site (config.ts: contributions open or not, publishing, the
// publisher's identity), known before its squares and sheets are built.
const siteAsked = loadConfig();
await keptRead;
const metaRead = await offline.readMeta<Meta>("/tiles/meta.json");
await themed;
// Without the map's data nothing else can be built: « Chargement » gives way to « pas de
// réponse » and « réessayer » (loading.ts), and the page stops there.
if (!metaRead) {
  failFirstLoad(`${base}/tiles/meta.json`);
  throw new Error("tiles/meta.json could not be read");
}
const meta: Meta = metaRead;
configureGoData({
  buildId: async () => meta.build_id ?? null,
  offline: offline.offline,
  fetch: offline.keptFetch,
  picture: offline.keptPicture,
  // The address and the page's title say a place's name once it is read.
  named: ({ departement, communes }) => {
    learn(Object.entries(communes).map(([code, c]) => [code, c.name, c.cameras]));
    if (departement) learn([[departement.code, departement.name]]);
    putRight();
    follow();
  },
});
const archiveUrl = (name: string) =>
  name === "basemap" ? `${base}/basemap/basemap.pmtiles` : `${base}/tiles/${name}.pmtiles`;
offline.keepsWith({
  archive: (name, anew) => {
    const url = archiveUrl(name);
    if (anew) pmtiles.tiles.delete(url);
    if (!pmtiles.get(url)) pmtiles.add(new PMTiles(url));
    return pmtiles.get(url) as PMTiles;
  },
  url: archiveUrl,
  build: () => String(meta.build_id),
});
// A link to an area: its frame asked for with the map's own files, so that the map goes
// straight there: it read the tiles of Paris first.
const linked = readParam("insee") ?? readParam("dep");
if (linked) void areasOf(depOf(parentCommune(linked)));
await stickers;
const site = (await offline.siteWithout()) ?? (await siteAsked) ?? DEFAULT_CONFIG;
const legalKit = await legalModule;
const sprite = (name: string) => `${base}/basemap/sprites/${name}`;
const startBasemap = basemap();

// The position lives in the hash (#zoom/lat/lng, MapLibre's form), written by us so that
// it can be held while the user's own position is shown (locate.ts).
const start = readHash() ?? (linked ? null : offline.startView());
const glyphs = `${base}/basemap/fonts/{fontstack}/{range}.pbf`;
const basemapUrl = `pmtiles://${archiveUrl("basemap")}`;
const options = (): MapOptions => ({
  container: "map",
  center: start?.center ?? [2.347, 48.859],
  // On its way to an area it is no street of Paris that is meant: none is read.
  zoom: start?.zoom ?? (linked ? 10 : 13),
  minZoom: 5,
  // A finger moves a little during a tap: 3 px (the default) turned taps into drags.
  clickTolerance: 10,
  maxZoom: 21,
  // It turns, and stays flat (go/flat.ts).
  maxPitch: 0,
  ...(lite() ? { pixelRatio: 1 } : {}),
  attributionControl: false,
  style: {
    version: 8,
    ...(lite() ? {} : { glyphs }),
    sprite: sprite(startBasemap.sprite),
    sources: {
      protomaps: {
        type: "vector",
        url: basemapUrl,
        attribution: `<a href="https://protomaps.com">${tp("attribution.basemap")}</a>`,
      },
      ...sources(base),
      ...focusMarkerSource(),
    },
    // Our surfaces and lines under the basemap's labels (place names stay readable), our
    // pictograms and reach labels above them.
    // The focus marker (below z15) goes just under the selected pictogram (from z15):
    // they never show together, and the selected one stays the top layer.
    layers: stacked(
      basemapLayers(startBasemap),
      surveillanceLayers(
        // The fixed classes from the first frame (filters.ts breaks); a build without them,
        // the quantiles.
        meta.area_classes
          ? { communes: meta.area_classes }
          : { communes: meta.communes.hi?.breaks ?? [] },
        { publicOnly: false, est: initialEstimate(meta) },
      ).flatMap((l) => (l.id === "camera-selected" ? [...focusMarkerLayers(), l] : [l])),
    ),
  },
});
const map = makeMap(options);
handTilts(map, false);
steadyPinch(map);
// The first load's « Chargement » (index.html, loading.ts) gone at the map's first
// complete display (MapLibre's "load": every resource of the first view in and drawn).
// Opened on the whole country: once that is drawn (go/france.ts).
const far = watchFrance(map);
watchStreetless(map);
map.once(
  "load",
  () =>
    void far.then(() => {
      endFirstLoad();
      textRead();
    }),
);
// The search's code beside the map at rest: what is typed as soon as its button is pressed is
// typed in its field (the first letters were lost while it came).
map.once("idle", () => void import("./go/recherche/recherche.ts").catch(() => {}));
map.once("style.load", () => {
  const { layers } = map.getStyle();
  meltEdge(map, firstPlace(layers), groundOf(layers), BASEMAP_MIN);
  sea.install(map, basemapUrl, waterOf(layers), layers.find((l) => l.type !== "background")?.id);
});
// The living layer (go/livelayers.ts): what contributions published since the build changed,
// drawn over the tiles (their camera masked), from the proposals' zoom.
const live = attachLive(map, meta.participation?.proposals_min_zoom ?? 13);
// Zoomed out, the region stays whole and in the middle (bounds.ts): the lowest zoom fits it
// to the screen, and a view taken outside it comes back once the gesture is over.
if (meta.bounds) {
  const region = meta.bounds;
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    if (w && h) map.setMinZoom(lowestZoom(region, w, h));
  };
  fit();
  map.on("resize", fit);
  let recentring = false;
  map.on("moveend", () => {
    if (recentring) {
      recentring = false;
      return;
    }
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const c = map.getCenter();
    const back = recentre([c.lng, c.lat], map.getZoom(), region, w, h);
    if (!back) return;
    recentring = true;
    map.easeTo({ center: back, duration: 300 });
  });
}
// The URL follows the map (sharing one camera goes through the sheet's "Partager").
map.on("moveend", () => {
  const c = map.getCenter();
  writeHash(map.getZoom(), c.lat, c.lng);
});
// A link to another place of the map, followed in this very page (url.ts).
onArrival(() => {
  const to = readHash();
  if (to) map.jumpTo({ ...to, bearing: 0 });
});
// The level labels are drawn when asked for (icons.ts, `punk-tag:<text>`, `go-tag:<text>`).
map.on("styleimagemissing", (e: { id: string }) => {
  if (!e.id.startsWith(TAG_PREFIX) && !e.id.startsWith(GO_TAG_PREFIX))
    console.warn("missing image", e.id);
});
addImages(map);

/** The punk interface's mode changed with the phone's (theme.followMode): the basemap's
 * layers are rebuilt in the new flavour, every other colour of the map is swapped for the
 * same token's new value (filters, focus and participation layers keep their state), the
 * communes and départements take the mode's opacity, the hatches and the punk stickers are
 * redrawn, the panel and the open sheet are drawn again. The swap starts from the palette
 * the map is painted in (`painted`), so that a change met while tiles were loading —
 * deferred to the next idle, MapLibre's "load" fires once per map — or several changes in
 * a row repaint exactly once, from what is on the map. */
let painted: Palette = palette();
/** The colour under the basemap, and around it. */
const groundOf = (layers: LayerSpecification[]): string =>
  String(layers.find((l) => l.type === "background")?.paint?.["background-color" as never] ?? "");
const waterOf = (layers: LayerSpecification[]): string =>
  String(layers.find((l) => l.id === "water")?.paint?.["fill-color" as never] ?? "");
let restylePending = false;
function restyle(): void {
  if (!map.isStyleLoaded()) {
    if (!restylePending) {
      restylePending = true;
      map.once("idle", () => {
        restylePending = false;
        restyle();
      });
    }
    return;
  }
  const to = palette();
  if (to === painted) return;
  const pairs = colourMap(painted, to);
  const swap = (v: unknown): unknown => {
    if (typeof v === "string") return pairs.get(v) ?? v;
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  const next = basemap();
  // The basemap as the theme draws it, punk's lifted roads included (layers.ts drawnBasemap).
  const fresh = new Map(drawnBasemap(basemapLayers(next)).map((l) => [l.id, l]));
  // The communes have the mode's own opacity, where a theme sets one per mode.
  const fills: Record<string, unknown> = areaFillOpacities();
  const style = map.getStyle();
  // The light map's letters are the device's (lite.ts dressLite): MapLibre gives them back as
  // `glyphs: null`, then refuses the whole style for it.
  if (!style.glyphs) delete style.glyphs;
  style.sprite = sprite(next.sprite);
  style.layers = style.layers.map((l) => {
    const base = fresh.get(l.id);
    if (base) return base;
    const drawn = [...fresh.values()];
    if (l.id === MAP_EDGE || l.id === SEA) {
      const colour = l.id === SEA ? waterOf(drawn) : groundOf(drawn);
      return { ...l, paint: { ...l.paint, "fill-color": colour } } as typeof l;
    }
    // A layer without paint (the punk marks' symbols) stays without: `paint: undefined`
    // fails the style's validation and the whole swap with it.
    if (!l.paint) return l;
    const paint = swap(l.paint) as Record<string, unknown>;
    if (l.id in fills) paint["fill-opacity"] = fills[l.id];
    return { ...l, paint } as typeof l;
  });
  swapUnder(map, () => {
    map.setStyle(style, { diff: true });
    paintHandover(map);
    paintNames(map);
    painted = to;
    addImages(map);
  });
  panel.render();
}
followMode(() => restyle());
calm(map);
/** « mode léger » turned on or off with the map open (lite.ts): under its last frame, in place. */
let dressed = lite();
const relight = () => {
  if (dressed === lite() || !map.getLayer(BUILDINGS)) return;
  dressed = lite();
  swapUnder(map, () => {
    dressLite(map, glyphs);
    addImages(map);
    map.setLayoutProperty(BUILDINGS, "visibility", dressed ? "none" : "visible");
  });
};
map.once("style.load", relight);
onLite(relight);
// The punk fonts after the first display (theme/fonts.ts).
map.once("idle", themeFonts);

const byId = (id: string) => document.getElementById(id) as HTMLElement;
byId("estimate").setAttribute("aria-label", t("estimate.title"));
// The filters' state and the map's filtering (filters.ts); their panel is the route filtres
// (?filtres, go/filtres/), opened by the top bar's « filtres ».
const panel = new FilterPanel(map, { estimate: byId("estimate") }, meta);
// The screens' addresses (go/router.ts, go/views.ts): each one mounted in its host
// (mountRoute, below), Back closing it.
const placeNow = (): [number, number, number] => {
  const c = map.getCenter();
  return [map.getZoom(), c.lat, c.lng];
};
/** The address says where the map is, however it was written (« 18/48.896 », by hand). */
const atAddress = (): boolean => {
  const to = readHash();
  return !!to && hashOf(to.zoom, to.center[1], to.center[0]) === hashOf(...placeNow());
};
/** The screen just opened whose subject the map has not gone to yet: a camera looked for in the
 * tiles, an area while the index of their frames is read. */
let coming: RouteMatch | null = null;
const comesTo = (): boolean => {
  if (!coming || router.route?.name !== coming.name || router.route.key !== coming.key)
    return false;
  return coming.name === "camera" || areaFrame(coming.key) === null;
};
const arrived = () => {
  if (!map.isMoving() && !revealPending && !comesTo()) router.settled();
};
const router = new Router(
  browserEnv(
    { mapAddress, isAside, setAside, writeAddress },
    {
      stop: () => map.stop(),
      keep: () => {
        if (!atAddress()) writeHash(...placeNow());
      },
      // North up. Not for the few pixels that the address rounds away.
      restore: () => {
        const to = readHash();
        if (to && !atAddress()) map.jumpTo({ ...to, bearing: 0 });
        else if (map.getBearing()) map.jumpTo({ bearing: 0 });
      },
    },
  ),
  resolver(),
  (m, arrival) => mountRoute(m, arrival),
);
// Every `?page=` link of the page (the account's foot, the pages' own) opens its legal page here.
legalKit.onOpen((slug) => void router.go({ page: slug }));
/** The day the data was built, from the build's id (« données du 9 mai 2026 »). */
const builtOn = (() => {
  const m = /(\d{4})(\d{2})(\d{2})T/.exec(meta.build_id ?? "");
  if (!m) return "";
  const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(day);
})();
const credit = {
  day: builtOn ? t("go.shell.attr.day", { day: builtOn }) : "",
  // The dot stays with the source before it at a line's end.
  sources: [t("attribution.ign"), t("go.shell.attr.basemap")].join("\u00a0· "),
  osm: t("go.shell.attr.osm"),
};
/** The filters' choices pressed, the bar's « filtres · n » (go/filtres/model.ts). */
let filtersPressed = 0;
let estimateSaid = -1;
const filtersCount = () => filtersPressed;
// Surveillance Go's shell (go/shell.ts): the top bar, the map's controls and attribution, the
// legend's frame, the hosts of the screens.
/** The cameras of which something has not left this device (participate/queue.ts), for the « hors
 * ligne » bar. */
let waitingToLeave = 0;
/** What the panels leave of the map (freePadding, below, once there is one), and its middle. */
let clear: () => Required<PaddingOptions> = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
const inSight = (): { zoom: number; center: [number, number] } => {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const p = clear();
  const at = map.unproject([(p.left + w - p.right) / 2, (p.top + h - p.bottom) / 2]);
  return { zoom: map.getZoom(), center: [at.lng, at.lat] };
};
/** A link to a screen, as the browser's bar will show it. */
const href = (change: Record<string, string | null>): string => turn(router.href(change), outside);
const shell = new Shell(
  {
    link: shareLink,
    home: () => void router.go({}),
    search: () => void router.go({ q: "" }),
    // From a page, the map first: it is what the filters, once closed, give back.
    filters: async () => {
      if (router.route?.name === "filtres") return void router.close();
      if (shell.isOpen("page")) await router.go({});
      void router.go({ filtres: "" });
    },
    about: () => void router.go({ projet: "" }),
    account: () => {
      if (account) void router.go({ compte: "" });
    },
    legal: () => void router.go({ page: "mentions-legales" }),
    go: (to) => void router.go(to),
    href,
    toggleMode,
    zoomIn: () => map.zoomIn(),
    zoomOut: () => map.zoomOut(),
    reload: () => {
      if (!offline.offline()) return watch.retry();
      const place = offline.elsewhere(inSight());
      if (place) map.fitBounds(place.frame, { padding: clear(), duration: 0 });
      else void offline.retryNet().then(() => watch.retry());
    },
    // The page's code is on the device where a commune is kept; elsewhere, no network brings it.
    waiting: () =>
      offline.kept().kept.length ? void router.go({ horsligne: "" }) : participation?.openMine(),
    estimate: (i) => {
      panel.setEstimate(i);
      shell.update();
    },
  },
  () => ({
    estimates: meta.shown_estimates.map((i) => ({
      i,
      label: t(`estimate.${meta.estimates[i]}.short`),
      on: i === panel.estimate,
    })),
    credit,
    searchReady: true,
    filtersOpen: router.route?.name === "filtres",
    filtersCount: filtersCount(),
    accountOpen: router.route?.name.startsWith("compte") ?? false,
    offline: offline.offline()
      ? {
          waiting: waitingToLeave,
          elsewhere: offline.elsewhere(inSight())?.name ?? null,
        }
      : null,
  }),
);
offline.onNet((off) => {
  if (!off) watch.describe(offline.redescribe());
});
watch.install(
  map,
  (lost) => shell.lost(lost),
  (missing) => offline.bare(inSight(), missing),
);
offline.onNet(() => shell.update());
offline.onKept(rememberAccount);
map.on("moveend", () => {
  if (offline.offline()) shell.update();
});
offline.tendKept();
if (blind())
  void import("./go/nomap.ts").then((m) =>
    m.sayNoMap(map, shell.part("shell.notes"), () => void router.go({ q: "" })),
  );
watchHandover(map, () => watch.lacks("streets"));
keepAround(map);
shell.onDismiss = () => void router.close();
router.onChange((m) => {
  follow(true);
  panel.writeAddress();
  shell.update();
  if (m) shell.root.dataset.route = m.name;
  else {
    delete shell.root.dataset.route;
    shell.carry = false;
  }
  // A screen that drew the legend box is gone: the bare map's takes it again.
  mapLegend.draw();
});
compass(map, shell.part("shell.north"));
// The bare map's legend (go/filtres/legende.ts), a skin of the filters; the bar's « filtres ·
// n » follows them.
const mapLegend = new MapLegend(
  map,
  () => shell.part("shell.legend-body"),
  (title) => shell.legend(title),
  meta.area_classes ?? [],
);
panel.addSkin(mapLegend);
onHandover(() => mapLegend.draw());
panel.addSkin({
  render: (v) => {
    const n = pressedCount(v);
    // Standard / Prudent is chosen in a phone's filters too: the box over the map follows.
    if (n === filtersPressed && panel.estimate === estimateSaid) return;
    filtersPressed = n;
    estimateSaid = panel.estimate;
    shell.update();
  },
});
// The old screens stand above the credit as they stood above MapLibre's (--attrib-h: style.css,
// theme/punk/*): the shell's attribution height.
new ResizeObserver(() =>
  requestAnimationFrame(() => {
    document.body.style.setProperty(
      "--attrib-h",
      `${shell.part("shell.attribution").offsetHeight}px`,
    );
  }),
).observe(shell.part("shell.attribution"));
const fabLocate = document.createElement("button");
fabLocate.id = "fab-locate";
fabLocate.className = "fab";
fabLocate.dataset.go = "shell.locate";
byId("fabs").append(fabLocate);
// Signing in is go/connexion/. Contributions closed (config.ts): no account at all, and the
// way back from OpenStreetMap or to the password form taken from the address unread; else
// read once, now (go/connexion/land.ts), before any screen is shown.
if (!site.contributions) writeParams({ osm: null, osm_why: null, compte: null });
else takeLanding();
const account = site.contributions;
// Another account, or none: the OSM synchronisation's answer kept for the page was the
// previous one's.
onSession(() => forgetSync());
// The welcome (go/accueil/) on a first visit; not over a return from OpenStreetMap or the
// account's own address, whose sheet opens, nor over a screen's address (a legal page, a camera…), nor
// without network, over what this device keeps.
const screenAtStart =
  resolve(new URLSearchParams(mapAddress().split("#")[0].split("?")[1] ?? "")) !== null;
if (!landing && !screenAtStart && !registreAtStart && !offline.offline() && firstVisit())
  router.note({ accueil: "" });

// A proposal's tape (20a) in place of the participation's blue badge and dot, once its
// source is there (participate/proposals.ts adds it at the first refresh).
map.on("sourcedata", (e) => {
  if (e.sourceId !== "proposals" || map.getLayer(PROPOSAL_TAPE)) return;
  for (const id of ["proposal-dot", "proposal-badge"])
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
  // A pending move's line, thicker on its halo, above the fields (layers.ts).
  if (map.getLayer("proposal-link")) {
    map.addLayer(proposalLinkHalo(), "proposal-link");
    map.setPaintProperty("proposal-link", "line-width", PROPOSAL_LINK_WIDTH);
    map.setPaintProperty("proposal-link", "line-dasharray", PROPOSAL_LINK_DASH);
    map.setLayoutProperty("proposal-link", "line-cap", "butt");
  }
  const top = map.getLayer("camera-selected") ? "camera-selected" : undefined;
  for (const layer of [...proposalHitLayers(), ...proposalTapeLayers()]) map.addLayer(layer, top);
  panel.apply();
});
// A proposal answers the pointer as a camera does (layers.ts proposalHitLayers): the
// hand, a ring; a tap is answered in selectAt.
let hoveredProposal: string | null = null;
const hoverProposal = (c: string | null) => {
  if (c === hoveredProposal) return;
  hoveredProposal = c;
  if (map.getLayer(PROPOSAL_HIT))
    for (const [prop, value] of Object.entries(proposalHover(c)))
      map.setPaintProperty(PROPOSAL_HIT, prop as "circle-opacity", value);
  map.getCanvas().style.cursor = c === null ? "" : "pointer";
};
map.on("mousemove", PROPOSAL_HIT, (e: MapLayerMouseEvent) => {
  const c = e.features?.[0]?.properties.c;
  hoverProposal(c === undefined ? null : String(c));
});
map.on("mouseleave", PROPOSAL_HIT, () => hoverProposal(null));
map.once("load", () => {
  // The names of places clear of the page's boxes: the shell's parts, its panel's edge.
  const over = `${LABEL_OBSTACLES}, .go-panel, #sheet`;
  // The legend by its body: Safari tells the box's height without its body, then with it, in the
  // same frame, and calls that a loop of its observers. A part inside the box may come second.
  const sized = [...document.querySelectorAll(over)].map((e) => e.querySelector("#go-legend") ?? e);
  keepLabelsClear(map, () => boxesOver(over), sized);
  watchNames(
    map,
    () => boxesOver(over),
    () => {
      const { clientWidth: w, clientHeight: h } = map.getCanvas();
      const pad = freePadding();
      return { left: pad.left, top: pad.top, right: w - pad.right, bottom: h - pad.bottom };
    },
    sized,
  );
  // The user's position, when asked for (locate.ts), with its accuracy circle.
  map.addSource("me", { type: "geojson", data: EMPTY });
  map.addSource("me-accuracy", { type: "geojson", data: EMPTY });
  // Above the pictograms, under the camera in focus.
  map.addLayer(
    {
      id: "me-accuracy",
      type: "fill",
      source: "me-accuracy",
      layout: { visibility: "none" },
      paint: { "fill-color": palette().me, "fill-opacity": 0.12 },
    },
    "camera-selected",
  );
  map.addLayer(
    {
      id: "me-accuracy-line",
      type: "line",
      source: "me-accuracy",
      layout: { visibility: "none" },
      paint: { "line-color": palette().me, "line-opacity": 0.45, "line-width": 1 },
    },
    "camera-selected",
  );
  map.addLayer(
    {
      id: "me",
      type: "circle",
      source: "me",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": 8,
        "circle-color": palette().me,
        "circle-stroke-width": 3,
        "circle-stroke-color": palette().halo,
      },
    },
    "camera-selected",
  );
  panel.apply();
  panel.render();
  // Contributions closed (config.ts): no participation at all (« ＋ Ajouter », « Modifier »,
  // « Toujours là ? », the proposals and their tape, the send queue's counter).
  if (!site.contributions) return;
  participation = new Participation(map, meta, {
    est: () => panel.mode.est,
    closeSheet: () => closeSheet("add"),
    open: (id) => void openById(id, "list"),
    // « ＋ Ajouter »: the new screens' add (go/ajouter/), through the address. The screen open gives
    // way to it by itself: closed first, its step back came after the add's step and took it away.
    startAdd: () => {
      hideSheet("add");
      void router.go({ ajouter: "" });
    },
    // What a visitor has sent waits on the device: the window that publishes it.
    publish: account ? (cam) => void router.go({ compte: "connexion", cam }) : undefined,
    // Signed out, an opinion and a session ended open the sign-in window (go/connexion/).
    login: account
      ? (then) => {
          if (session().state === "signed") then();
          else void router.go({ compte: "connexion" });
        }
      : undefined,
  });
  const { queue } = participation;
  queue.onItems(() => {
    waitingToLeave = new Set(queue.items.map(cameraOf)).size;
    if (offline.offline()) shell.update();
  });
});
const locate = new Locate(map, fabLocate, () => freePadding());
// Participation: « ＋ Ajouter », the send queue, the proposals on the map.
let participation: Participation | null = null;
/** « Modifier »'s position or direction on the map (go/modifier/carte.ts): a tap or a click
 * there is the line's, it chooses no camera. */
let modifierOnMap = (): boolean => false;

// --- cameras: hover highlight, hand cursor, enlarged click target -----------------------
const sheet = byId("sheet");
let hovered: string | number | undefined;
const cameraRef = (id: string | number) => ({ source: "detail", sourceLayer: "cameras", id });
map.on("mousemove", "camera-hit", (e: MapLayerMouseEvent) => {
  const id = e.features?.[0]?.id;
  if (id === hovered) return;
  if (hovered !== undefined) map.setFeatureState(cameraRef(hovered), { hover: false });
  hovered = id;
  if (id !== undefined) map.setFeatureState(cameraRef(id), { hover: true });
  map.getCanvas().style.cursor = "pointer";
});
map.on("mouseleave", "camera-hit", () => {
  if (hovered !== undefined) map.setFeatureState(cameraRef(hovered), { hover: false });
  hovered = undefined;
  map.getCanvas().style.cursor = "";
});
// Focus mode while a camera's sheet is open: everything else dimmed, its three estimates
// outlined with their reach, the street it films highlighted. Leaving: the sheet's close
// button, a click or tap anywhere else on the map, or Escape.
const setFocus = (focus: Focus | null) => {
  // A camera comes into focus on « identifie » (DECISIONS 2026-10-08).
  if (focus?.id !== panel.focus?.id) panel.level = DEFAULT_LEVEL;
  panel.focus = focus;
  panel.apply();
  document.body.classList.toggle("focus", focus !== null);
  markFar();
  debugEvent(
    focus
      ? `focus applied id=${focus.id} fan=${JSON.stringify(map.getFilter("bands-fan")).includes(String(focus.id))}`
      : "focus cleared",
  );
};
/** A camera in focus while the map is below the street level, where neither it nor its
 * field is drawn: its marker stands in (layers.ts), and the sheet's « Revenir à la
 * caméra » (shown by the body's `focus-far`) does what a tap on the marker
 * does, for the keyboard and screen readers. The button gone, its keyboard focus goes to
 * the sheet's headline rather than to the page. */
function markFar(): void {
  // A camera the filters hide has no marker (FilterPanel.refreshFocus): no way back either.
  const far = panel.focus !== null && panel.passes(panel.focus.props) && map.getZoom() < DETAIL_MIN;
  if (far === document.body.classList.contains("focus-far")) return;
  const back = document.activeElement?.closest(".sheet-back");
  document.body.classList.toggle("focus-far", far);
  if (!far && back) {
    const headline = sheet.querySelector<HTMLElement>("h2.headline");
    if (headline) {
      headline.tabIndex = -1;
      headline.focus();
    }
  }
}
map.on("zoom", markFar);
// The reach labels come from the band tiles in view: recomputed when the map settles.
// Everything else in focus mode is a style expression on the camera's id.
map.on("idle", () => {
  panel.refreshFocus();
  markFar(); // the filters may have hidden or shown the camera in focus
});
/** The part of the map the panels leave free (on a phone: above the open sheet). */
const freePadding = (): Required<PaddingOptions> => {
  // Nothing to keep clear: what is meant is the map's middle (go/nomap.ts).
  if (blind()) return { top: 0, bottom: 0, left: 0, right: 0 };
  // Under the shell's top bar.
  const top = shell.barBottom() + 12;
  // On a phone the credit rides on the sheet, or at the bottom: nothing framed goes under it.
  const creditH = shell.part("shell.attribution").offsetHeight;
  // The old sheet (#sheet: the account's screens) or the shell's panel (the camera's sheet, an
  // area's), whichever covers more.
  const covers = shell.panelCovers();
  return isPhone()
    ? {
        top,
        bottom: Math.max(sheetPanel.covered, covers.bottom) + creditH + 12,
        left: 16,
        right: 16,
      }
    : {
        top,
        bottom: 40,
        left: 30,
        right: Math.max(sheet.getBoundingClientRect().width, covers.right) + 30,
      };
};
clear = freePadding;
// The level's label goes where it is seen whole (focus.reachLabelPoints): in the part
// of the map the panels leave free, off the floating buttons and map controls over it (« Me
// localiser », the zoom, the attribution), its size that of its image (icons.ts putTag).
const LABEL_OBSTACLES = "[data-go-obstacle], #fabs > *";
/** Where the elements of `selector` that show stand over the map. */
const boxesOver = (selector: string): Box[] => {
  const origin = map.getContainer().getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>(selector)]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({
      left: r.left - origin.left,
      right: r.right - origin.left,
      top: r.top - origin.top,
      bottom: r.bottom - origin.top,
    }));
};
panel.labelRoom = (): LabelRoom => {
  const canvas = map.getCanvas();
  const pad = freePadding();
  const obstacles = boxesOver(LABEL_OBSTACLES);
  return {
    left: pad.left,
    top: pad.top,
    right: canvas.clientWidth - pad.right,
    bottom: canvas.clientHeight - pad.bottom,
    obstacles,
    size: (lv, r) => {
      // The tag drawn (layers.ts goReachLabel); before its image exists (the first idle), about
      // its size.
      const m = new Intl.NumberFormat(locale).format(Math.ceil(r - 1e-9));
      const text = `${t(`go.map.level.${lv}`)}|${t("go.map.reach", { m })}`;
      const image = map.hasImage(GO_TAG_PREFIX + text) ? map.getImage(GO_TAG_PREFIX + text) : null;
      return image
        ? [image.data.width / image.pixelRatio, image.data.height / image.pixelRatio]
        : [text.length * 8.5 + 15, 24];
    },
  };
};
// Show the focused camera's field for the chosen estimate in the part of the map the
// panels leave free (on a phone: above the sheet at half height).
/** Half the selected camera's pictogram with its focus brackets, in pixels. */
const FOCUS_HALF = 32;
/** What a camera or its field must not go under: the legend, the zoom, « + ajouter » and « me
 * localiser », where they stand once the phone's sheet has lifted them. `bottom`: the free part's
 * (without its margin). */
const buttons = (bottom: number): Box[] =>
  boxesOver(OVER).map((b) => (isPhone() ? risen(b, bottom) : b));
/** The closest a field is framed. */
const FIELD_ZOOM = 19;
const fitField = (bearing = map.getBearing()) => {
  if (!panel.focus) return;
  const est = panel.mode.est;
  // The drawn field, from its extent computed by the pipeline (tiles.field_extents).
  const extent = shown ? (shown as Record<string, unknown>)[`x${est}`] : undefined;
  const bounds = fieldBounds(map, panel.focus, est, extent as string | undefined);
  // The camera stands on its field's edge when it looks away from it: room for its pictogram
  // and the focus brackets around it, else half of them goes under the bar or the credit.
  // Half the free part at most (a phone held sideways leaves a strip): the margins do the rest.
  const free = freePadding();
  const { clientWidth, clientHeight } = map.getContainer();
  const high = Math.min(FOCUS_HALF, (clientHeight - free.top - free.bottom) / 4);
  const wide = Math.min(FOCUS_HALF, (clientWidth - free.left - free.right) / 4);
  const around = (p: typeof free) => {
    const pad = {
      top: p.top + high,
      bottom: p.bottom + high,
      left: p.left + wide,
      right: p.right + wide,
    };
    return {
      pad,
      cam: map.cameraForBounds(bounds, { padding: pad, maxZoom: FIELD_ZOOM, bearing }),
    };
  };
  // Never the camera nor its field under the legend or the map's buttons; on a phone, whose strip
  // is narrow, never the camera, and its field as little as half a level's zoom can do.
  const field = boxFrom(map, bounds, panel.focus.lngLat, bearing);
  // The camera, from the field's middle.
  const eye = [-(field.left + field.right) / 2, -(field.top + field.bottom) / 2] as const;
  const { pad, cam } = around(
    clearOf(
      [field.right - field.left, field.bottom - field.top],
      2 ** (FIELD_ZOOM - map.getZoom()),
      free,
      [wide, high],
      buttons(clientHeight - free.bottom + 12),
      [clientWidth, clientHeight],
      {
        eye: [eye[0], eye[1]],
        least: isPhone() ? 0.7 : 0,
      },
    ),
  );
  if (!cam?.center) return;
  locate.release();
  // Below the street level the detail tiles (and the camera) are gone.
  const zoom = Math.max(cam.zoom ?? DETAIL_MIN, DETAIL_MIN + 0.3);
  if (zoom === cam.zoom) {
    map.easeTo({ center: cam.center, zoom, bearing });
    return;
  }
  // A zoom raised to the street level: the field's middle in the middle of the free part,
  // by an offset at that zoom. cameraForBounds' centre holds the padding's offset at its own
  // zoom, and 1.5 levels higher it put the camera three times as far (under the estimate bar
  // from a half sheet, lot U). Its field larger than the free part, the camera in it first.
  const middle = [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2];
  const scale = 2 ** (zoom - map.getZoom());
  const at = {
    x: clientWidth / 2 + middle[0] + eye[0] * scale,
    y: clientHeight / 2 + middle[1] + eye[1] * scale,
  };
  const [dx, dy] = inward(at, clientWidth, clientHeight, pad, 0);
  map.easeTo({
    center: bounds.getCenter(),
    zoom,
    bearing,
    offset: [middle[0] + dx, middle[1] + dy],
  });
};
/** What the camera sheet's next settling does to the map (BottomSheet's onSettle): "fit"
 * frames the camera's field (a link, the list, a new estimate), "reveal" at most moves the
 * camera into the free part (a tap, and every other settling: a step of the sheet, the
 * visible height changing under Safari's toolbars) — a second framing while the first ran
 * made the map leave and come back (DECISIONS 2026-10-18). */
let settle: "fit" | "reveal" = "reveal";
// The open sheet's size (the shell's panel, else the old sheet), for the shell's controls and
// credit beside or above it (go/shell.css).
const shellPanel = shell.part("shell.panel");
const sheetSize = () => {
  const open = shellPanel.hidden ? sheet : shellPanel;
  const r = open.hidden ? new DOMRect() : open.getBoundingClientRect();
  shell.root.style.setProperty("--legacy-sheet-w", `${Math.round(r.width)}px`);
  shell.root.style.setProperty(
    "--legacy-sheet-h",
    `${r.height ? Math.max(0, Math.round(innerHeight - r.top)) : 0}px`,
  );
};
const measureSheet = () => requestAnimationFrame(sheetSize);
new ResizeObserver(measureSheet).observe(sheet);
new ResizeObserver(measureSheet).observe(shellPanel);
// The phone turned: in the same frame as the sheet (placed first: bottomsheet.ts listens before),
// or the legend's button and the credit were drawn off the screen for two.
window.addEventListener("resize", sheetSize);
window.visualViewport?.addEventListener("resize", sheetSize);
const sheetPanel = new BottomSheet(
  sheet,
  (state) => {
    const fit = settle === "fit";
    settle = "reveal";
    if (!fit) revealCamera();
    else if (state === "half" || !isPhone()) fitField();
  },
  // Under the top bar; on a wide screen with room for the punk paper's title, which overhangs it.
  () => shell.barBottom() + (isPhone() ? 0 : 36),
);
/** A touched camera (DECISIONS 2026-12-27): on a phone, wherever it was, it comes to the middle of
 * the strip the panels leave to the map, the zoom kept unless its field does not fit there
 * (REVEAL_ZOOM at the farthest); on a wide screen, seen, it stays where it is, hidden by a panel it
 * comes out just enough. A camera nobody has touched (just added, its sheet under another size) keeps
 * the view while it is seen, the zoom always. One movement of REVEAL_MS (a jump under reduced motion, MapLibre's own for
 * an ease that is not `essential`). It waits for the map at rest: what still runs at the tap (a
 * wheel's zoom, a double tap's, a fling's end) is the user's own gesture and ends where they
 * wanted, the move is computed from there, once. */
const REVEAL_ZOOM = 16;
const REVEAL_MS = 300;
let revealPending = false;
let revealTouched = false;
function revealCamera(touched = false): void {
  revealPending = true;
  revealTouched ||= touched;
  requestAnimationFrame(revealNow);
}
function revealNow(): void {
  if (!revealPending || touches.size > 0 || map.isMoving()) return;
  // The visible height just changed (Safari's toolbars, a phone turned): the sheet is placed
  // for it, the map not yet (MapLibre resizes from a ResizeObserver, after this frame's
  // callbacks); from its old size the camera seemed under the new sheet (seen in the bench:
  // a 30 px move for nothing).
  const canvas = map.getCanvas();
  const box = map.getContainer();
  if (canvas.clientWidth !== box.clientWidth || canvas.clientHeight !== box.clientHeight) {
    map.once("resize", () => requestAnimationFrame(revealNow));
    return;
  }
  revealPending = false;
  const touched = revealTouched;
  revealTouched = false;
  if (!panel.focus) return;
  const pad = freePadding();
  const at = map.project(panel.focus.lngLat);
  const over = buttons(canvas.clientHeight - pad.bottom + 12);
  const { clientWidth: w, clientHeight: h } = canvas;
  const covered = nudge(at, w, h, pad, CAMERA_HIT_RADIUS, over);
  if (isPhone() && (touched || covered)) {
    const { est } = panel.mode;
    const extent = shown ? (shown as Record<string, unknown>)[`x${est}`] : undefined;
    const bounds = fieldBounds(map, panel.focus, est, extent as string | undefined);
    const box = boxFrom(map, bounds, panel.focus.lngLat, map.getBearing());
    const field = touched
      ? { x: Math.max(-box.left, box.right), y: Math.max(-box.top, box.bottom) }
      : { x: 0, y: 0 };
    const m = middle(at, field, w, h, pad, CAMERA_HIT_RADIUS, over);
    if (!m) return;
    const zoom = map.getZoom();
    // Where the map's centre is on the screen, its own padding counted.
    const centre = map.project(map.getCenter());
    debugEvent(`camera to the middle: ${Math.round(m.by[0])},${Math.round(m.by[1])} px`);
    map.easeTo({
      center: panel.focus.lngLat,
      zoom: Math.max(Math.min(zoom, REVEAL_ZOOM), zoom + Math.log2(m.scale)),
      offset: [at.x + m.by[0] - centre.x, at.y + m.by[1] - centre.y],
      duration: REVEAL_MS,
    });
    return;
  }
  if (!covered) return;
  debugEvent(`camera kept in view: ${Math.round(covered[0])},${Math.round(covered[1])} px`);
  // panBy moves the map's content by minus its offset.
  map.panBy([-covered[0], -covered[1]], { duration: REVEAL_MS });
}
map.on("moveend", () => {
  if (revealPending) requestAnimationFrame(revealNow);
});
/** The routes whose screen is #sheet (go/legacy/*.ts): closing the sheet closes the route. */
const SHEET_ROUTES = new Set(["camera"]);
const closeSheet = (reason = "close") => {
  if (router.route && SHEET_ROUTES.has(router.route.name)) {
    debugEvent(`close: ${reason}`);
    void router.close();
  } else hideSheet(reason);
};
const hideSheet = (reason: string) => {
  if (sheet.hidden) return;
  participation?.select(null);
  debugEvent(`close: ${reason}`);
  sheetPanel.close();
  setFocus(null);
  shownGap = null;
  stopProbe();
};
/** « + Ajouter une caméra » of the « manque » block (gap.ts): the map's own add (« ＋ Ajouter »,
 * participate/index.ts), as a tap on it; none while the add is not offered (signed-out state
 * unknown, contributions closed). */
const addFrom = (): (() => void) | undefined => {
  const fab = document.getElementById("fab-add");
  if (!fab || fab.hidden) return undefined;
  return () => fab.click();
};
/** The camera sheet's « Combien en manque-t-il ? » (board 12, cameragap.ts): a slot kept while
 * the sheet is drawn again, filled with the block of the commune under the camera, read from the
 * invisible communes layers (layers.ts communes-probe) once the map has drawn them there. */
let shownGap: { id: string; slot: HTMLElement; add: boolean } | null = null;
const PROBES = ["communes-probe", "communes-count"];
/** The probe's wait for a drawn commune, if one is under way. */
let probeWait: (() => void) | null = null;
/** Stop reading the commune under a camera: the wait and the probe layer gone (the sheet
 * closed or replaced; a map at rest would give no further « idle » to end them). */
const stopProbe = () => {
  if (probeWait) map.off("idle", probeWait);
  probeWait = null;
  if (map.getLayer(COMMUNES_PROBE.id)) map.removeLayer(COMMUNES_PROBE.id);
};
const cameraGap = (id: string, lngLat: [number, number]): HTMLElement => {
  // Made again when the add becomes possible (the session known after the sheet opened).
  const add = addFrom() !== undefined;
  if (shownGap?.id === id && shownGap.add === add) return shownGap.slot;
  stopProbe();
  const slot = document.createElement("div");
  slot.className = "gap-slot";
  shownGap = { id, slot, add };
  const fill = (): boolean => {
    if (shownGap?.slot !== slot) return true;
    if (!map.getLayer(COMMUNES_PROBE.id) && map.getSource("admin")) map.addLayer(COMMUNES_PROBE);
    const layers = PROBES.filter((l) => map.getLayer(l));
    const point = map.project(lngLat);
    const f = map.queryRenderedFeatures([point.x, point.y], { layers })[0];
    if (!f) return false;
    const onAdd = addFrom();
    // A page left meanwhile aborts the chunk's load: nothing to say then. (Asked only with the
    // index: index-flag.ts; without it there is no slot to fill, cameraGap is never called.)
    void loadCameraGap()
      ?.then((m) => m.fillCameraGap(slot, f.properties as AreaProps, { onAdd }))
      .catch(() => {});
    return true;
  };
  if (fill()) stopProbe();
  else {
    probeWait = () => {
      if (fill()) stopProbe();
    };
    map.on("idle", probeWait);
  }
  return slot;
};
/** Focus a camera feature (from a tap or a ?cam= link): its field and reach tags, the rest of
 * the map dimmed; a tap leaves the map where it is unless the panels hide the camera, a link or
 * the list frame its field. Its sheet is the camera's route's (go/fiche/fiche.ts). */
const showCamera = (f: MapGeoJSONFeature, how: string, frame = true) => {
  const lngLat = (f.geometry as Point).coordinates as [number, number];
  const p = f.properties;
  const props = { o: String(p.o), k: String(p.k), fl: Number(p.fl ?? 0) } as Focus["props"];
  if (p.op !== undefined) props.op = Number(p.op);
  debugEvent(`select ${String(p.id)} (${how})`);
  setFocus({ id: Number(f.id), n: Number(p.n), lngLat, props });
  shown = f.properties as CameraProps;
  // A proposed move's field is drawn only while its camera is selected.
  participation?.select(String(p.id));
  locate.release();
  // Just added: seen as it was put, close by, not from as far as its field reaches.
  const still = how === "added" && map.getZoom() >= DETAIL_MIN && onScreen(map, lngLat);
  if (!frame) return;
  if (how === "tap" || how === "click" || still) revealCamera(!still);
  else fitField(angleFor(String(p.id)));
};
/** The camera last touched on the map: the map keeps the angle it is held at. */
let handed = "";
/** How the map is turned to show the camera `id`: as it is for one touched there, north up for one a
 * link, a list or an address opens. */
const angleFor = (id: string): number => (id === handed ? map.getBearing() : 0);
/** A camera's sheet by id: the map's camera (its tile loaded), else the sheet asks the API (a
 * camera the living layer holds out of the view, an add no build has applied yet). */
const openById = async (id: string, how: string): Promise<boolean> => {
  const f = live.find(id);
  if (f) openCamera(f as MapGeoJSONFeature, how);
  else {
    if (how === "tap" || how === "click") handed = id;
    void router.go({ cam: id });
  }
  return true;
};
// A tap, the list, the account open a screen through the address (go/router.ts): what was
// picked is kept here, the camera's sheet focuses it at mount (cameraMap.focus); a link
// (nothing kept) finds it itself.
let picked: { key: string; show: () => void } | null = null;
const routed = (change: Record<string, string>, key: string, show: () => void) => {
  picked = { key, show };
  void router.go(change);
};
const takePicked = (key: string): (() => void) | null => {
  const show = picked?.key === key ? picked.show : null;
  picked = null;
  return show;
};
const openCamera = (f: MapGeoJSONFeature, how: string) => {
  const id = String(f.properties.id);
  routed({ cam: id }, `cam:${id}`, () => showCamera(f, how));
};
/** A commune's or a département's panel (go/commune/commune.ts frames and outlines it). */
const openArea = (code: string, how: string) => {
  debugEvent(`select area ${code} (${how})`);
  void router.go(code.length <= 3 ? { dep: code } : { insee: code });
};
/** ?cam=<id> (a link, Back): the camera focused once its tile (or the living layer's camera) is
 * there; null when the map has none after a few settled views (unknown, out of the view, below
 * the street zoom: the sheet asks the API). */
const showCameraLink = (
  id: string,
  how = "link",
  arrival: Arrival = "opened",
): Promise<MapGeoJSONFeature | null> =>
  new Promise((done) => {
    const tryOpen = () => {
      // A tiles' camera may have moved or gone: the living layer's answer first.
      const f = live.busy() ? null : (live.find(id) as MapGeoJSONFeature | null);
      if (!f) return f;
      // Given back, by Back or by ✕, the map is where it has to be.
      showCamera(f, how, arrival === "opened");
      return f;
    };
    const now = map.loaded() ? tryOpen() : null;
    if (now) {
      done(now);
      return;
    }
    let tries = 0;
    const onIdle = () => {
      const gone = router.route?.params.cam !== id;
      const f = gone ? null : tryOpen();
      if (gone || f || ++tries >= 8) {
        map.off("idle", onIdle);
        done(f);
      }
    };
    map.on("idle", onIdle);
  });
// A tap selects the camera under it, or closes the sheet on empty map. Touch taps are
// recognised from pointer events on the map: on an iPhone, map taps often gave no
// "click" at all (?debug=1 journal: touchstart, then nothing), while pointer events
// still arrive. The map's "click" stays for the mouse; a click right after a recognised
// tap is the same gesture and is ignored.
const TAP_MAX_MOVE_PX = 12;
const TAP_MAX_MS = 500;
const TAP_CLICK_DEDUP_MS = 800;
const TAP_SELECT_DELAY_MS = 60;
let lastTapAt = -Infinity;
const selectAt = (point: { x: number; y: number }, how: string) => {
  // Beside the register's panel (its 3D view, registre/vues/carte.ts) a click on the map is the
  // view's: a zone chosen, the map centred on the point, another commune's view, an arrondissement
  // framed. The map opens no sheet then: the sheet is hidden under the register, and an area's
  // framed itself for the sheet, not the panel (Ju, 09/11: the map shifted). A tap is a gesture
  // there too: no position moves the map after it (locate.ts).
  locate.release();
  if (SITE_INDEX && document.body.classList.contains("registre-panneau")) return;
  // Tap targets (20 px) overlap where cameras are dense: the one nearest the finger wins,
  // not the first one found.
  const dist = (f: MapGeoJSONFeature) => {
    const q = map.project((f.geometry as Point).coordinates as [number, number]);
    return Math.hypot(q.x - point.x, q.y - point.y);
  };
  const nearest = (fs: MapGeoJSONFeature[]) =>
    fs.reduce<MapGeoJSONFeature | undefined>(
      (a, b) => (a && dist(a) <= dist(b) ? a : b),
      undefined,
    );
  // The focused camera's marker below the street level: back to its field, still in
  // focus (a tap away from the camera leaves it).
  if (
    panel.focus &&
    map.queryRenderedFeatures([point.x, point.y], { layers: [FOCUS_MARKER_RING] }).length
  ) {
    debugEvent(`focus marker (${how})`);
    fitField();
    return;
  }
  const f = nearest(
    map.queryRenderedFeatures([point.x, point.y], { layers: live.withTwins(["camera-hit"]) }),
  );
  // A pending add's pale pictogram (phase "Ajouter"), when nearer than any camera: it may
  // stand a few metres from one (the duplicates list let it). Its target as large as a
  // camera's (PROPOSAL_HIT), once the proposals' layers are in.
  const ghostLayer = map.getLayer(PROPOSAL_HIT) ? PROPOSAL_HIT : "proposal-ghost";
  const ghost = map.getLayer(ghostLayer)
    ? nearest(
        map
          .queryRenderedFeatures([point.x, point.y], { layers: [ghostLayer] })
          .filter((g) => g.properties.a === 1),
      )
    : undefined;
  if (ghost && (!f || dist(ghost) < dist(f))) {
    void openById(String(ghost.properties.c), how);
    return;
  }
  if (f) {
    openCamera(f, how);
    return;
  }
  // One with no way in its field, a dot below the cameras' level (go/streetless.ts).
  const r = how === "tap" ? 22 : 12;
  const dot =
    map.getLayer(ALONE) &&
    nearest(
      map.queryRenderedFeatures(
        [
          [point.x - r, point.y - r],
          [point.x + r, point.y + r],
        ],
        { layers: [ALONE] },
      ),
    );
  if (dot) {
    void openById(String(dot.properties.id), how);
    return;
  }
  // Communes and départements answer below the cameras' level.
  if (!ground.press(point, how === "tap")) closeSheet(`empty ${how}`);
};
/** The commune or the département under a click or a tap, no camera there (go/commune/ground.ts). */
const ground = new Ground(map, {
  open: (code) => openArea(code, "ground"),
  bare: () => router.route === null,
  host: shell.root,
});
router.onChange(() => {
  ground.leave();
  if (router.route?.params.cam !== handed) handed = "";
});
const canvasBox = map.getCanvasContainer();
const touches = new Touches();
canvasBox.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "mouse") return;
  touches.down(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }, e.isPrimary);
  debugEvent(`pointerdown ${Math.round(e.clientX)},${Math.round(e.clientY)} n=${touches.size}`);
});
canvasBox.addEventListener("pointerup", (e) => {
  const d = touches.up(e.pointerId);
  if (!d || modifierOnMap()) return; // the map slides under the reticle: no selection
  const dx = e.clientX - d.x;
  const dy = e.clientY - d.y;
  const dt = e.timeStamp - d.t;
  debugEvent(`pointerup dx=${Math.round(dx)} dy=${Math.round(dy)} ${Math.round(dt)} ms`);
  let reason = "";
  if (d.pinch) reason = "two fingers";
  else if (Math.hypot(dx, dy) > TAP_MAX_MOVE_PX)
    reason = `moved ${Math.round(Math.hypot(dx, dy))} px`;
  else if (dt > TAP_MAX_MS) reason = `held ${Math.round(dt)} ms`;
  if (reason) {
    debugEvent(`tap rejected (${reason})`);
    return;
  }
  debugEvent("tap recognised");
  lastTapAt = performance.now();
  // Where the finger came down: it drifts a few pixels before it lifts.
  const r = map.getCanvas().getBoundingClientRect();
  const point = { x: d.x - r.left, y: d.y - r.top };
  // After the mouse events the browser synthesises for the tap: their mousedown stops map
  // animations, which would cut the reveal of a camera hidden by the panels short.
  setTimeout(() => selectAt(point, "tap"), TAP_SELECT_DELAY_MS);
});
canvasBox.addEventListener("pointercancel", (e) => {
  touches.up(e.pointerId);
  debugEvent("pointercancel");
});
// A finger whose lift was lost (touches.ts): it no longer holds the map, what waited for it goes on.
const noFinger = () => {
  if (!touches.clear()) return;
  debugEvent("lost touches forgotten");
  requestAnimationFrame(revealNow);
  requestAnimationFrame(nudgeMarker);
};
for (const lost of ["blur", "pagehide"]) window.addEventListener(lost, noFinger);
document.addEventListener("visibilitychange", noFinger);
for (const end of ["touchend", "touchcancel"] as const)
  window.addEventListener(
    end,
    (e) => {
      // After this gesture's own pointerup.
      if (!e.touches.length) setTimeout(noFinger, 0);
    },
    { capture: true, passive: true },
  );
/** The focused camera's marker below the street level, kept clear of the panels: a
 * gesture that ends with it on the screen but under the estimate bar, the sheet or a side
 * panel (outside freePadding's part of the map) moves the map just enough to bring the
 * whole marker back into that part. A gesture's moveend carries its DOM event (MapLibre:
 * pinch, drag and its inertia, wheel, zoom buttons, keyboard); our own moves never do, so
 * this move never calls itself again. It starts at the next frame, once every listener has
 * seen the gesture end (and MapLibre's handlers are done with it). Nothing while a finger
 * is still down or the map moves again, nor for a marker off the screen (the user moved
 * away from it), nor when the free part is smaller than the marker. Under reduced motion
 * MapLibre makes the move a jump (an ease that is not `essential` gets a duration of 0).
 * A gesture leaves the nudge pending until the map is still: a pinch released with a slight
 * twist ends with MapLibre's own ease back to north, whose moveend carries no DOM event
 * (review, 2026-10-06: the marker stayed under the bar). */
let nudgePending = false;
function keepMarkerFree(e: { originalEvent?: unknown }): void {
  if (e.originalEvent) nudgePending = true;
  if (nudgePending) requestAnimationFrame(nudgeMarker);
}
function nudgeMarker(): void {
  if (!nudgePending || touches.size > 0 || map.isMoving()) return;
  nudgePending = false;
  if (!panel.focus || !document.body.classList.contains("focus-far")) return;
  const canvas = map.getCanvas();
  const pad = freePadding();
  const d = nudge(
    map.project(panel.focus.lngLat),
    canvas.clientWidth,
    canvas.clientHeight,
    pad,
    FOCUS_MARKER_RADIUS,
  );
  if (!d) return;
  debugEvent(`focus marker kept in view: ${Math.round(d[0])},${Math.round(d[1])} px`);
  // panBy moves the map's content by minus its offset.
  map.panBy([-d[0], -d[1]]);
}
map.on("moveend", keepMarkerFree);
map.on("click", (e: MapLayerMouseEvent) => {
  if (modifierOnMap()) return;
  if (performance.now() - lastTapAt < TAP_CLICK_DEDUP_MS) {
    debugEvent("click ignored (same tap)");
    return;
  }
  debugEvent(`click ${Math.round(e.point.x)},${Math.round(e.point.y)}`);
  selectAt(e.point, "click");
});
map.on("movestart", () => debugEvent("movestart"));
let shown: CameraProps | null = null;

watchHover(map);
// The hand where a click opens something: an area as long as its colours are drawn (its layer stays
// under the streets, unseen, until z15: the hand came there for nothing).
onHover(() => {
  map.getCanvas().style.cursor = areaHovered() ? "pointer" : "";
});
map.on("mouseenter", FOCUS_MARKER_RING, () => {
  map.getCanvas().style.cursor = "pointer";
});
map.on("mouseleave", FOCUS_MARKER_RING, () => {
  map.getCanvas().style.cursor = areaHovered() ? "pointer" : "";
});
// Back from OpenStreetMap (?osm=, OSM lot 1) or to the password form: the sign-in window at
// once, « Chargement de votre compte » until the session (and a first sign-in's signup) is
// known, the map loading or not (go/connexion/land.ts; the parameters are already gone from
// the address); then the account's screen, or the window's pseudonym or line.
// Written in place, not opened: the router's first apply (below) mounts it, once.
// `?cam=` stays: the camera it was opened to publish.
if (account && landingNow()) router.note({ compte: "connexion" });
void land()?.then((l) => {
  if (l.to === "account") void router.go({ compte: "" }, { replace: true });
  else if (l.to !== "nothing" && router.route?.name !== "connexion")
    void router.go({ compte: "connexion" }, { replace: true, keep: true });
});
// The sheet shows the chosen estimate and the camera's reaches read from its bands.
// The legend and the framing speak of the chosen estimate: the screens told, the focused
// camera's field framed again.
panel.onEstimate = () => {
  shell.update();
  for (const l of estimateListeners) l();
  if (shown && panel.focus) fitField();
};
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeSheet("Escape");
});
debugInit(() => {
  // The sheet in view: the shell's panel (a camera, an area), else the old one (the account).
  const open = shellPanel.hidden ? sheet : shellPanel;
  const r = open.getBoundingClientRect();
  const mid = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 40));
  return {
    camera: shown ? `${shown.id} ${shown.k} d=${shown.d}` : "none",
    sheet: `${(shellPanel.hidden ? sheetPanel.state : shellPanel.dataset.state) ?? "closed"} h=${r.height.toFixed(0)} top=${r.top.toFixed(0)} bottom=${r.bottom.toFixed(0)}`,
    "sheet on top": open.hidden ? "-" : String(Boolean(mid && open.contains(mid))),
    "send queue": participation?.debugState() ?? "-",
    position: `${tracker.describe()}, ${locate.state}`,
    site: `contributions ${site.contributions ? "open" : "closed"}, publish ${site.publish}`,
  };
});
// The page's gestures and the phone keyboard (the author's points 4 and 7 of 2026-10-11).
installGestures();
installKeyboard();
if (DEBUG) {
  document.body.classList.add("debug");
  document.addEventListener(
    "touchstart",
    (e) => {
      const t = e.touches[0];
      debugEvent(`touchstart ${Math.round(t.clientX)},${Math.round(t.clientY)}`);
    },
    { capture: true, passive: true },
  );
  // Tiles loaded between two settled views, per source.
  const loaded: Record<string, number> = {};
  map.on("sourcedata", (e) => {
    if (e.tile && (e.sourceId === "detail" || e.sourceId === "streets")) {
      loaded[e.sourceId] = (loaded[e.sourceId] ?? 0) + 1;
    }
  });
  map.on("idle", () => {
    const parts = Object.entries(loaded).map(([k, v]) => `${k}+${v}`);
    if (parts.length) debugEvent(`tiles loaded ${parts.join(" ")} z=${map.getZoom().toFixed(1)}`);
    for (const k of Object.keys(loaded)) delete loaded[k];
  });
}

declare global {
  interface Window {
    __map: MlMap;
    __palette: typeof palette;
    __tileRetries?: number;
  }
}
window.__map = map;
if (prefetchWanted()) prefetch.install(map);
// The register over the map, its doors and its addresses (registre/hote.ts). One modal at a time
// (v2.1 A9): as it opens, the site's own close — the welcome, a legal page, « Vos contributions ». The map's panels (a camera's or an area's sheet, the filters, an add or a
// move under way) stay as they are, put away under it (registre.css) and back when it closes.
// With the index only (index-flag.ts).
if (registreKit) {
  addEventListener(registreKit.OUVERTURE, () => {
    if (router.route?.name === "accueil" || router.route?.name === "legal") void router.close();
    document.getElementById("mine")?.remove();
  });
  registreKit.brancher(map);
}
window.__palette = palette;

// --- the screens (go/views.ts): each route mounted in its host, the old screens through their
// adapters (go/legacy/*.ts) and these hooks.
const estimateListeners = new Set<() => void>();
// « Modifier » in the sheet
void import("./go/modifier/modifier.ts").then((m) => {
  m.install();
  // A tap on the map during an add (« + ajouter », go/ajouter/) is the add's, never a camera's.
  modifierOnMap = () => m.mapOpen() || router.route?.name === "ajouter";
});
// « renommer » from the sheet's name (go/ajouter/renommer.ts)
void import("./go/ajouter/renommer.ts").then((m) => m.install());
/** The shown camera let go: no focus, no field. */
const letGo = () => {
  participation?.select(null);
  setFocus(null);
  shown = null;
  shownGap = null;
  stopProbe();
};
/** The camera's sheet's map (go/fiche/hooks.ts): the focus, the framing, the queue. */
const cameraMap: CameraMap = {
  focus: async (id, still, arrival) => {
    const show = takePicked(`cam:${id}`);
    const found = show ? null : await showCameraLink(id, still ? "added" : "link", arrival);
    show?.();
    if (coming?.key === id) coming = null;
    return show ? live.find(id) : found;
  },
  blur: (id) => {
    // After the next screen's mount (a tap from one camera to another keeps the focus).
    setTimeout(() => {
      if (router.route?.name === "camera" || !shown || String(shown.id) !== id) return;
      letGo();
    }, 0);
  },
  forget: (id) => {
    if (shown && String(shown.id) === id) letGo();
  },
  fit: () => fitField(),
  angle: (id) => angleFor(id),
  reaches: () => (panel.focus ? cameraReaches(map, panel.focus.id, meta.estimates.length) : []),
  noDirection: () => (shown ? withoutDirection(meta, shown) : false),
  unread: (est) => {
    if (!shown || !panel.focus) return false;
    if (live.unread(shown, est)) return true;
    // Too small in one estimate alone: the tiles do not say it.
    const m2 = drawnArea(map, panel.focus.id, est);
    return m2 !== null && m2 < leastField();
  },
  street: (at) =>
    nearestStreet(map.querySourceFeatures("protomaps", { sourceLayer: "roads" }), at) ?? null,
  communeAt: (at) =>
    areaCodeAt(map.querySourceFeatures("admin", { sourceLayer: "communes" }), at) ?? null,
  gap: (id, at) => (SITE_INDEX ? cameraGap(id, at) : null),
  queue: () => participation?.queue ?? null,
  mine: () => participation?.openMine(),
};
const legacy: LegacyHooks = {
  camera: cameraMap,
};
async function mountRoute(m: RouteMatch, arrival: Arrival): Promise<Mounted | null> {
  const def = route(m.name);
  if (!def?.load) return null;
  coming = arrival === "opened" && /^(camera|commune|departement)$/.test(m.name) ? m : null;
  // Its code not come (no network, a version replaced since): the screen says so, with a way to
  // try again, instead of a tap that does nothing for as long as the page lives.
  const mod = await def.load().catch((e: unknown) => {
    console.error("screen", m.name, e);
    return {
      mount: (host: HTMLElement, _p: Params, c: LegacyCtx) => mountMissing(host, c, "offline"),
    };
  });
  const current = () => router.route?.name === m.name && router.route.key === m.key;
  // Another screen opened while this one's code was coming: the host is that one's.
  if (!current()) return null;
  const host = shell.host(def.host);
  const ctx: LegacyCtx = {
    map,
    meta,
    site,
    go: (change, opts) => router.go(change, opts),
    close: (parent) => router.close(parent),
    note: (change) => router.note(change),
    href,
    host,
    legend: (title) => shell.legend(title),
    freePadding,
    current,
    arrival,
    estimate: () => panel.estimate,
    onEstimate: (l) => {
      estimateListeners.add(l);
      return () => estimateListeners.delete(l);
    },
    session,
    onSession,
    call,
    live,
    legacy,
  };
  const view = await mod.mount(host.el, m.params, ctx);
  // A page of text is there: its text written with the page has been read.
  if (def.host === "page") textRead();
  return {
    update: view.update ? (p) => view.update?.(p) : undefined,
    unmount: () => {
      // Read before the screen takes its content away, the focused link with it.
      shell.carry = shell.holdsFocus(host);
      view.unmount();
      // Closed, its opener given the keyboard back: the panel that comes back under a search
      // does not take it (2026-12-23).
      if (shell.release(host) && router.closing) shell.carry = false;
    },
  };
}
declare global {
  interface Window {
    __go: {
      routes(): { name: string; example: string }[];
      current(): string | null;
      search(): string;
      open(change: Record<string, string>): Promise<void>;
    };
  }
}
// The benches' view of the registry (bench/smoke-zoom.mjs walks every route), and their way to open
// a screen as a tap does: a popstate made up is Back, which gives a place back and frames nothing.
window.__go = {
  routes: () =>
    ROUTES.flatMap((r) => (r.example && r.load ? [{ name: r.name, example: r.example }] : [])),
  current: () => router.route?.name ?? null,
  search: () => inside(window.location).search,
  open: (change) => router.go(change),
};
void (resumed() ? router.resume() : router.apply());
map.on("moveend", arrived);
// Nothing moved: the subject was in view.
map.on("idle", arrived);
