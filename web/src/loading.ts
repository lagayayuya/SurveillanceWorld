// « Chargement » (boards G-Chargement, -tel): the logo hung under the bar, a cone leaving its green
// round sweeps « CHARGEMENT » letter by letter, the line « de la carte » or « de votre compte » under
// it. One component, two uses: the first load, over the page until the map's first display (shown
// by public/carte-chargement.js, which also draws it: the page is blank until the scripts have run,
// measured in bench/loading-timeline.mjs), and the account's sheet on a return from OpenStreetMap
// (account/index.ts). Its markup is index.html's template, its strings the catalogue's (loading.*),
// its look go/chargement/chargement.css, imported here so that it comes with the page's first
// stylesheet. role="status", its words said a moment after it appears.
import "./go/chargement/chargement.css";
import { t } from "./i18n";

export type Line = "map" | "account";

declare global {
  interface Window {
    /** index.html's builder of the component (absent from a page without its template). */
    __loading?: (line: Line, first?: boolean) => HTMLElement;
  }
}

/** One « Chargement », its line `line`, laid out for a phone's column. Without index.html's
 * template (another page), a bare status with its words. */
export function loading(line: Line): HTMLElement {
  const built = window.__loading?.(line);
  if (built) return built;
  const e = document.createElement("div");
  e.className = "go-ldg";
  e.setAttribute("role", "status");
  setTimeout(() => {
    e.textContent = t(`loading.said.${line}`);
  }, 150);
  return e;
}

/** The first load is over (the map's first display, or the account's sheet taking over a
 * return from OpenStreetMap): its screen gone, and not shown if its wait had not yet
 * passed. */
export function endFirstLoad(): void {
  delete document.documentElement.dataset.loading;
  document.getElementById("loading")?.remove();
}

/** The first load failed (the map's data, tiles/meta.json, cannot be read): its screen replaced
 * by one sentence and « réessayer » (the page again), in the theme's tokens. */
export function failFirstLoad(): void {
  endFirstLoad();
  const box = document.createElement("div");
  box.className = "go-ldf";
  box.setAttribute("role", "alert");
  box.dataset.go = "loading.fail";
  const p = document.createElement("p");
  p.textContent = t("loading.fail");
  const a = document.createElement("a");
  a.href = window.location.href;
  a.textContent = t("loading.retry");
  box.append(p, a);
  document.body.append(box);
}
