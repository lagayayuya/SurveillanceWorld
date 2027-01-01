// The legal pages: « Mentions légales », « Confidentialité et traceurs », « Conditions
// d'utilisation et de contribution », « Sources et licences », each at its own address
// (/vos-donnees, /sources…: go/paths.ts; `?page=<slug>` opens it too). They are drawn as full pages by the
// shell's `legal` route (go/pages/legal.ts); this module keeps what the other screens use: a
// link to a page (the account's foot, the sign-up's acceptance), a paragraph's text with its
// placeholders as the pages write them, and the opener every `?page=` link of the map's page
// goes through (main.ts gives the router's). Their texts are fr.json's (`legal.*`, pages.ts says
// which shows when), the contact address the deploy gives the build (contact.ts).

import { inside, TEXTS } from "../go/paths.ts";
import { t } from "../i18n";
import { readParam } from "../url";
import { isSlug, page, SLUGS, type Slug } from "./pages";

/** A page's own address. */
export const pageHref = (slug: Slug): string =>
  Object.keys(TEXTS).find((path) => TEXTS[path][1] === slug) as string;

/** What opens a page in place (main.ts: the router); without it, the link's own address. */
let opener: ((slug: Slug) => void) | null = null;
export function onOpen(fn: (slug: Slug) => void): void {
  opener = fn;
}

/** A link to the page `slug` (opened in place by the click handler below). */
export function legalLink(slug: Slug, text = t(`${page(slug).key}.nav`), cls = ""): HTMLElement {
  const a = document.createElement("a");
  a.className = cls || "legal-link";
  a.textContent = text;
  a.href = pageHref(slug);
  return a;
}

/** The four pages' links, a list. */
export function legalLinks(cls: string, linkCls = ""): HTMLElement {
  const nav = document.createElement("nav");
  nav.className = cls;
  nav.setAttribute("aria-label", t("legal.nav"));
  const ul = document.createElement("ul");
  for (const slug of SLUGS) {
    const li = document.createElement("li");
    li.append(legalLink(slug, undefined, linkCls));
    ul.append(li);
  }
  nav.append(ul);
  return nav;
}

/** The placeholders a legal text may hold, each given back as itself by t() (which
 * would otherwise empty them): the pages make them links or text. */
export const PLACES = Object.fromEntries(
  ["contact", "publisher", "cnil", "osm", "notices", ...SLUGS].map((n) => [n, `{${n}}`]),
);

/** A key's text, its placeholders kept as they are written. */
export const template = (key: string): string => t(key, PLACES);

export { isSlug };

/** The page the address names (`?page=`), if it is one of the four. */
export function pageAtStart(): Slug | null {
  const p = readParam("page");
  return isSlug(p) ? p : null;
}

// Any link to a legal page (its address, or `/?page=<slug>`: the account's foot, a page's own links, the
// register's « Signaler une erreur ») opens it in place, rather than loading the map's page again.
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
    return;
  const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
  if (!a || a.target || a.hasAttribute("download") || !opener) return;
  const url = new URL(a.href, window.location.href);
  const { pathname, search } = inside(url);
  const slug = new URLSearchParams(search).get("page");
  if (url.origin !== window.location.origin || pathname !== "/" || !isSlug(slug)) return;
  e.preventDefault();
  opener(slug);
});
