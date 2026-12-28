// A browser that cannot draw the map (../blindmap.ts): the shell says so over the empty ground, in the
// frame of its other messages (.mlost), with what still works and where the map stands, in words —
// « ＋ ajouter » and « me localiser » work from that place. « chercher » stands there too: a phone's
// bar has no search. No board.
import type { LayerSpecification, Map as MlMap } from "maplibre-gl";
import { t } from "../i18n.ts";
import { COMMUNES_PROBE, DETAIL_MIN } from "../layers.ts";
import { communeAt, nearestStreet } from "../participate/place.ts";

/** The communes' tiles, asked for as deep as the streets: nothing else needs them there. */
const HERE: LayerSpecification = { ...COMMUNES_PROBE, id: "communes-here" };

/** « rue de Rosny, Montreuil »: the middle of the map in words; null over a town or a region (no
 * place is meant), and while nothing is known of it. */
export function hereWords(map: MlMap): string | null {
  if (map.getZoom() < DETAIL_MIN) return null;
  const c = map.getCenter();
  const at: [number, number] = [c.lng, c.lat];
  const commune = communeAt(map.querySourceFeatures("admin", { sourceLayer: "communes" }), at);
  const street = nearestStreet(map.querySourceFeatures("protomaps", { sourceLayer: "roads" }), at);
  return [street, commune].filter(Boolean).join(", ") || null;
}

/** Tells `say` the map's place in words, now and each time it has settled elsewhere. */
export function followHere(map: MlMap, say: (where: string | null) => void): () => void {
  const tell = () => say(hereWords(map));
  tell();
  map.on("idle", tell);
  return () => map.off("idle", tell);
}

export function sayNoMap(map: MlMap, notes: HTMLElement, search: () => void): void {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const box = el("div", "mlost nomap");
  box.dataset.go = "shell.no-map";
  box.dataset.goObstacle = "";
  const feed = el("div", "feed");
  for (const at of ["tl", "tr", "bl", "br"]) {
    const corner = el("i", `vf ${at}`);
    corner.setAttribute("aria-hidden", "true");
    feed.append(corner);
  }
  const why = el("p", "", t("go.nomap.why"));
  why.setAttribute("role", "alert");
  const here = el("p", "here");
  here.setAttribute("role", "status");
  here.dataset.go = "shell.no-map-here";
  const button = el("button", "bk", t("go.shell.menu.search"));
  button.type = "button";
  button.dataset.go = "shell.no-map-search";
  button.addEventListener("click", search);
  feed.append(why, here, button);
  box.append(feed);
  notes.append(box);
  const deep = () => void (map.getLayer(HERE.id) || map.addLayer(HERE));
  if (map.isStyleLoaded()) deep();
  else map.once("load", deep);
  followHere(map, (where) => {
    here.textContent = where ? t("go.nomap.here", { where }) : "";
    here.hidden = !where;
  });
}
