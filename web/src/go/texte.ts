// The page's own text (<main id="texte">, written with the page: pipeline/lacarte_pages/ for a
// place, a camera and the pages of text, index.html for the welcome) and what the browser says of the
// page: its title, its canonical address. Two states, never both, never neither: the text, from the
// first paint (public/carte-chargement.js shows it, in the place of « Chargement ») until the
// screen it is the text of is ready; then that screen. A place's and a camera's text stays for a
// screen reader for as long as the address is theirs; a page's is the page's own words again, and goes.
import "./texte.css";
import { t } from "../i18n";
import { isAside, mapAddress } from "../url";
import { isSmall, nameOf, reference, screenOf } from "./paths";

const text = document.getElementById("texte");
/** The screen a path opens (« insee=69266 »); « » for the bare map. */
const screen = (path: string): string => screenOf(path)?.join("=") ?? "";
/** The screen the text is of; null when it is not this address's. */
const own = text && !text.hidden ? screen(text.dataset.at ?? "/") : null;
const ownTitle = document.title;
let ready = false;

const path = (): string => {
  const [before] = mapAddress().split("#");
  const [pathname, search] = before.split("?");
  return reference({ pathname, search: search ? `?${search}` : "" });
};

/** The one address of what is open, whole: what « partager » gives and the page says of itself. */
export const shareLink = (): string => `${window.location.origin}${path()}`;

function show(): void {
  if (!text) return;
  const is = own !== null && own === screen(path());
  text.hidden = !is || (ready && !/^(insee|dep|cam)=/.test(own));
  if (text.hidden || !ready) return;
  text.classList.add("read");
  for (const a of text.querySelectorAll("a")) a.tabIndex = -1;
}

/** The map's first display, or a page of text drawn: the text gives way. */
export function textRead(): void {
  ready = true;
  show();
}

/** The screen has changed, or its name has come: the canonical address and the title follow
 * (Safari shares the canonical one, whatever its bar says). A page of text says its own title, the
 * register its own too. */
export function follow(moved = false): void {
  if (isAside()) return;
  show();
  const at = path();
  const [key, code] = screenOf(at) ?? [];
  if (moved) went++;
  // A commune without a page, as its address was opened: an engine is told of the welcome alone, as
  // the served page says. Once the reader has gone from screen to screen, each says its own.
  if (went < 2 && key === "insee" && code && isSmall(code)) say("/");
  else say(at);
  if (at !== "/" && !/^\/(commune|departement|camera)\//.test(at)) return;
  const name = key === "cam" ? t("go.fiche.crumb_camera") : code ? nameOf(code) : null;
  if (own && own === screen(at)) document.title = ownTitle;
  else document.title = name ? `${name} · ${t("app.name")}` : t("app.name");
}

/** How many screens have opened since the page did, the first one included. */
let went = 0;

function say(at: string): void {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.append(link);
  }
  link.href = `${window.location.origin}${at}`;
}
