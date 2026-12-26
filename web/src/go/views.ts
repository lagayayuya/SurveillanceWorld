// The registry: which address opens which screen, in which of the shell's hosts, from which
// module. A screen plugs in here, never in main.ts: one route per line below, in order of
// precedence (the first whose parameters are in the address wins), each loading its module
// lazily. A module exports `mount(host, params, ctx)` and returns `{ update?, unmount }`
// (go/shell.ts gives the host and the context; the contract is « The shell » of the lots'
// brief and docs/interface/shared.md). Until a lot replaces a family of screens, its routes
// load the old screen through ONE adapter in go/legacy/ (host "legacy": the old screen draws
// itself, in its punk skin, where it always did); a lot's replacement is its route's line
// changed (host, module) and its adapter file deleted. A route with no module yet (`load:
// null`) is known (its parameters are screen parameters) but opens nothing.
// Pure apart from its lazy imports (never run by node's tests): tests/go-router.test.ts.
import type { Map as MlMap, PaddingOptions } from "maplibre-gl";
import type { Session } from "../account/session.ts";
import type { SiteConfig } from "../config.ts";
import type { Meta } from "../filters.ts";
import { isPart } from "./commune/model.ts";
import type { LiveApi } from "./livelayers.ts";
import type { Arrival, GoOptions, Params, Resolver, RouteMatch } from "./router.ts";
import type { Host } from "./shell.ts";

/** What a screen is given at mount, besides its host and its parameters (the contract of
 * « The shell », docs/interface/shared.md). Pure modules (the game's rules go/game/*, the static
 * data's loader go/data.ts, the catalogue i18n.ts, the stickers go/stickers.ts) are imported by
 * the views themselves. */
export type Ctx = {
  /** The map (MapLibre), its build's figures (tiles/meta.json), the site's settings (the API's). */
  map: MlMap;
  meta: Meta;
  site: SiteConfig;
  /** Navigation: another screen (a step of the history), ✕ (the map left where it is), a parameter of
   * this screen changed in place, a link's address for an <a href>. */
  go(change: Record<string, string | null>, opts?: GoOptions): Promise<void>;
  close(parent?: Record<string, string | null>): Promise<void>;
  note(change: Record<string, string | null>): void;
  href(change: Record<string, string | null>): string;
  /** The host the screen draws in (its breadcrumb, foot, label, the phone's sheet height). */
  host: Host;
  /** The legend box over the map (wide screens): its title, and the body the screen fills;
   * null hides the box. The Standard / Prudent switch is the shell's. */
  legend(title: string | null): HTMLElement;
  /** The part of the map the bar, the panel and the controls leave free (framing). */
  freePadding(): Required<PaddingOptions>;
  /** Is this screen still the one shown? False once another was opened while it mounted: a
   * screen that waited asks before it draws or goes elsewhere. */
  current(): boolean;
  /** How this screen comes up (router.ts): « opened », it may take the map to its subject; « back »
   * (Back, Forward, the page loaded again), the map is at the place it had; « closed », it was under
   * what ✕ has just closed. The last two never move the map. */
  arrival: Arrival;
  /** The estimate shown (the index in meta.estimates) and its change. */
  estimate(): number;
  onEstimate(listener: () => void): () => void;
  /** Who is signed in, and its changes (account/session.ts). */
  session(): Session;
  onSession(listener: (s: Session) => void): () => void;
  /** The API (participate/api.ts call: JSON, credentials, ApiError). */
  call: <T>(method: string, path: string, body?: unknown) => Promise<T>;
  /** The living layer (go/livelayers.ts): what contributions published since the build changed
   * on the map — `refresh()` after a send, an undo, a « Rétablir »; a camera's feature as drawn
   * (`cameraFeature`), how it differs from the tiles' (`liveState`), its changes (`on`). */
  live: LiveApi;
};

/** Where a screen is drawn (go/shell.ts):
 * - panel: the 500 px panel at the right; on a phone the sheet over a strip of map;
 * - side: a host under the top bar at the left for a screen that draws its own aside
 *   (filters); on a phone full screen under the bar;
 * - window: over the whole map, the map still usable (add's first step, after the send);
 *   on a phone a window at the bottom;
 * - page: a full page under the bar, the map hidden and inert behind;
 * - modal: a dialog over the page, focus trapped, Escape closes, the rest inert;
 * - legacy: no host; an old screen draws itself through its adapter (go/legacy/). */
export type HostKind = "panel" | "side" | "window" | "page" | "modal" | "legacy";

/** A screen's module (the default contract of every view). */
export type ViewModule = {
  mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted | Promise<Mounted>;
};
export type Mounted = { update?(params: Params): void; unmount(): void };

export type RouteDef = {
  name: string;
  host: HostKind;
  /** The screen parameters this route reads (all of them cleared when another screen opens). */
  params: readonly string[];
  /** Opens when this holds of the address (by default: its first parameter is present). */
  when?: (q: URLSearchParams) => boolean;
  /** What tells one subject from another (the same route with another key mounts again). */
  key?: (q: URLSearchParams) => string;
  /** An address opening it on the CI extract, for the benches (null: none to walk). */
  example: string | null;
  /** The family of screens (the lot) that owns this route. */
  lot: string;
  load: (() => Promise<ViewModule>) | null;
};

const is =
  (k: string, ...v: string[]) =>
  (q: URLSearchParams) =>
    q.has(k) && v.includes(q.get(k) ?? "");
/** A sub-page of the account (`?compte=<sub>`). */
const compte = (...sub: string[]) => is("compte", ...sub);

// One route per line (a lot edits its own lines only). Precedence: dialogs and full pages
// before panels, a panel's subject last, the bare map when none matches.
// biome-ignore format: one route per line, so that the lots' edits never meet
export const ROUTES: readonly RouteDef[] = [
  { name: "connexion", host: "modal", params: ["compte"], when: compte("connexion"), example: "/?compte=connexion", lot: "compte", load: () => import("./connexion/connexion.ts") },
  { name: "motdepasse", host: "modal", params: ["compte"], when: compte("motdepasse"), example: null, lot: "compte", load: () => import("./connexion/connexion.ts") },
  { name: "legal", host: "page", params: ["page"], key: (q) => q.get("page") ?? "", example: "/?page=sources", lot: "accueil", load: () => import("./pages/legal.ts") },
  { name: "accueil", host: "modal", params: ["accueil"], example: "/?accueil", lot: "accueil", load: () => import("./accueil/accueil.ts") },
  { name: "projet", host: "page", params: ["projet"], example: "/?projet", lot: "accueil", load: () => import("./projet/projet.ts") },
  { name: "recherche", host: "modal", params: ["q"], example: "/?q=cour", lot: "commune", load: () => import("./recherche/recherche.ts") },
  { name: "classement", host: "modal", params: ["classement"], example: "/?classement", lot: "compte", load: () => import("./classement/classement.ts") },
  { name: "profil", host: "page", params: ["profil"], key: (q) => q.get("profil") ?? "", example: "/?profil=ivo", lot: "compte", load: () => import("./profil/profil.ts") },
  { name: "compte.noms", host: "page", params: ["compte"], when: compte("noms"), example: null, lot: "compte", load: null },
  { name: "compte.badges", host: "page", params: ["compte"], when: (q) => q.get("compte") === "badges" && !q.get("badge"), example: "/?compte=badges", lot: "compte", load: () => import("./badges/table.ts") },
  { name: "compte", host: "page", params: ["compte", "badge"], when: compte("", "moi", "droits", "reglages", "osm", "badges"), example: "/?compte", lot: "compte", load: () => import("./compte/compte.ts") },
  { name: "ajouter", host: "panel", params: ["ajouter"], example: null, lot: "camera", load: () => import("./ajouter/ajouter.ts") },
  { name: "filtres", host: "panel", params: ["filtres"], example: "/?filtres", lot: "commune", load: () => import("./filtres/filtres.ts") },
  { name: "camera", host: "panel", params: ["cam", "onglet"], key: (q) => q.get("cam") ?? "", example: "/?cam=n998633844#18/48.897281/2.238582", lot: "camera", load: () => import("./fiche/fiche.ts") },
  { name: "commune", host: "panel", params: ["insee", "onglet"], key: (q) => q.get("insee") ?? "", example: "/?insee=92026", lot: "commune", load: () => import("./commune/commune.ts") },
  { name: "departement", host: "panel", params: ["dep", "onglet"], key: (q) => q.get("dep") ?? "", example: "/?dep=92", lot: "commune", load: () => import("./commune/commune.ts") },
];

/** Every parameter that opens a screen. */
export const SCREEN_KEYS: readonly string[] = [...new Set(ROUTES.flatMap((r) => r.params))];

/** The route the address `q` opens, null for the bare map (or a route with no module yet). */
export function resolve(
  q: URLSearchParams,
  routes: readonly RouteDef[] = ROUTES,
): RouteMatch | null {
  for (const r of routes) {
    const open = r.when ? r.when(q) : q.has(r.params[0]);
    if (!open) continue;
    if (!r.load) return null;
    const params: Params = {};
    for (const k of r.params) {
      const v = q.get(k);
      if (v !== null) params[k] = v;
    }
    return { name: r.name, key: r.key ? r.key(q) : "", params };
  }
  return null;
}

export const resolver = (routes: readonly RouteDef[] = ROUTES): Resolver => ({
  screenKeys: [...new Set(routes.flatMap((r) => r.params))],
  resolve: (q) => resolve(q, routes),
  layer: (name) => {
    if (name === "commune" || name === "departement") return "area";
    if (name === "camera") return "camera";
    const host = routes.find((r) => r.name === name)?.host;
    return host === "modal" || host === "page" ? "over" : "panel";
  },
  within: (m, of) =>
    (of.name === "commune" || of.name === "departement") &&
    isPart(m.key, of.key, of.name === "departement"),
});

export const route = (name: string): RouteDef | undefined => ROUTES.find((r) => r.name === name);
