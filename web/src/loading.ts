// « Chargement » (boards G-Chargement, -tel): the logo hung under the bar, a cone leaving its green
// round sweeps « CHARGEMENT » letter by letter, the line « de la carte » or « de votre compte » under
// it. One component, two uses: the first load, over the page until the map's first display (shown
// by public/carte-chargement.js, which also draws it: the page is blank until the scripts have run,
// measured in bench/loading-timeline.mjs), and the account's sheet on a return from OpenStreetMap
// (account/index.ts). Its markup is index.html's template, its strings the catalogue's (loading.*),
// its look go/chargement/chargement.css, imported here so that it comes with the page's first
// stylesheet. role="status", its words said a moment after it appears.
import "./go/chargement/chargement.css";
import { LOGO, nameParts } from "./go/brand";
import { t } from "./i18n";
import { mode, onTheme } from "./theme";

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

/** The first load failed (the map's data, `needed`, cannot be read): the site's bar, its logo
 * and « pas de réponse », as the other screens that did not come (go/pages/missing.html, whose
 * code may be out of reach too: written here with the shell's and the kit's classes). Its
 * « réessayer », pressed or by itself once the connection is back, asks for `needed` again and
 * loads the page when it answers. */
export function failFirstLoad(needed: string): void {
  endFirstLoad();
  const e = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls: string,
    ...in_: (Node | string)[]
  ) => {
    const x = document.createElement(tag);
    x.className = cls;
    x.append(...in_);
    return x;
  };
  const words = (x: HTMLElement, text: string) => {
    x.textContent = text;
    return x;
  };
  const lit = e("img", "");
  const unlit = e("img", "off");
  const logo = () => {
    lit.src = LOGO[mode()].on48;
    unlit.src = LOGO[mode()].off48;
  };
  for (const img of [lit, unlit]) img.alt = "";
  logo();
  onTheme(logo, () => true);
  const name = nameParts(t("app.name"));
  const brand = e("a", "brand", e("span", "lgo", lit, unlit), ` ${name.first} `);
  brand.append(words(e("b", ""), name.last));
  brand.href = "/";
  brand.setAttribute("aria-label", t("go.shell.home"));
  const retry = words(e("button", "bk"), t("loading.retry"));
  retry.dataset.go = "loading.retry";
  const still = e("p", "tx");
  still.setAttribute("role", "status");
  let trying = false;
  const again = async () => {
    if (trying) return;
    trying = true;
    retry.setAttribute("aria-disabled", "true");
    still.textContent = "";
    const there = await fetch(needed, { cache: "no-store" }).then(
      (r) => r.ok,
      () => false,
    );
    if (there) return window.location.reload();
    trying = false;
    retry.removeAttribute("aria-disabled");
    still.textContent = t("loading.still");
  };
  retry.addEventListener("click", () => void again());
  window.addEventListener("online", () => void again());
  const title = words(e("h1", "h1"), t("go.pages.missing.offline_title"));
  title.tabIndex = -1;
  const said = words(e("p", "tx"), t("loading.fail"));
  const page = e("main", "x3 fcm", title, e("div", "cd3", e("div", "bd", said, retry, still)));
  const box = e("div", "go-shell go v3 go-ldf", e("header", "osd3", brand), page);
  box.dataset.go = "loading.fail";
  document.title = `${t("go.pages.missing.offline_title")} · ${t("app.name")}`;
  document.body.append(box);
  title.focus({ preventScroll: true });
}
