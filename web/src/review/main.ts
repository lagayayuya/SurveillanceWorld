// /revue, the team's page: the « Suivi » of Surveillance Go (boards V-Suivi-*; go/suivi/).
// Contributions are published at once and the team watches afterwards: « à regarder » (the
// alerts and requests), the journal (everything that changed, « défaire »), and for an
// administrator « comptes » and « réglages ». It opens by its own entry (POST
// /api/review/session: auth.ts); any other session, or none, reads the sign-in. The page wears
// Surveillance Go (data-ui="go", theme/go/), set before the first paint by revue-prepaint.js.
// With the index (SITE_INDEX), the register's reports keep their tab (registre.ts) in their
// punk skin, inside a container of their own (review.css).
import { addProtocol, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { Protocol } from "pmtiles";
import { loadSession, logout, pseudonym } from "../account/session";
import { errorWord, mountSuivi } from "../go/suivi/suivi";
import "../go/suivi/suivi.css";
import { LOGO } from "../go/brand";
import { t } from "../i18n";
import { loadPunkFonts, loadReviewRegistre, SITE_INDEX } from "../index-flag";
import { ApiError } from "../participate/api";
import { followMode, modeChoice, toggleMode } from "../theme";
import "../theme/go/go.css";
import type { AdminNav } from "./admin";
import { fetchWho, signIn, type Who } from "./auth";
import "./review.css";
import { el } from "./rows";

setWorkerUrl(workerUrl);
addProtocol("pmtiles", new Protocol().tile);

// The theme: Surveillance Go's tokens (theme/go/go.css, imported above) under
// data-ui="go"; the mode chosen (?mode=, the device's choice) or the phone's. The pre-paint
// (public/revue-prepaint.js) has set both already; this keeps them in step.
const root = document.documentElement;
root.dataset.ui = "go";
{
  // The map's choice (theme.ts: ?mode=sombre|clair|auto, kept as lacarte.mode).
  const choice = modeChoice();
  const dark =
    choice === "sombre" ||
    (choice === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.mode = dark ? "dark" : "light";
}
root.style.removeProperty("--page");
root.style.removeProperty("color-scheme");
// The fonts are the page's own files (theme/go/fonts.css, nothing fetched elsewhere).
// After a change of the phone's mode the page loads again (its small map in the new colours).
followMode(() => window.location.reload());
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

const app = document.getElementById("review-app") as HTMLElement;
document.body.classList.add("go");

/** The register's reports (a build with the index): its own module, in its punk container. */
function registreInto(host: HTMLElement, who: Who): void {
  const load = loadReviewRegistre();
  if (!load) return;
  host.classList.add("review", "review-punk");
  // Its punk faces (theme/fonts.ts, the site's own files), loaded only for this tab.
  void loadPunkFonts()?.then((f) => f.loadFonts());
  const nav: AdminNav = {
    who,
    head: () => el("div"),
    href: (params) => `${window.location.pathname}?${new URLSearchParams(params)}`,
    go: () => {},
    inPlace: (a) => a,
    fail: (e) => {
      host.replaceChildren(el("p", errorWord(e), "t2"));
    },
  };
  void load.then((m) => m.registreView(host, nav, null));
}

// --- the sign-in --------------------------------------------------------------------------

/** The page's own sign-in (no board draws it: the boards' frame — the top bar, the crumb,
 * the title —, and C-Connexion's box and buttons): « Connexion au suivi », who may enter,
 * the form; a contributor signed in on the map is named; a session that ended is said. */
async function signInView(ended = false): Promise<void> {
  const s = await loadSession();
  const page = el("div", "", "v3 x3 fcm sv");
  page.lang = "fr";
  page.dataset.go = "suivi.signin";
  const bar = el("div", "", "osd3");
  bar.setAttribute("role", "banner");
  const brand = el("a", "", "brand");
  brand.href = "/";
  const name = t("app.name");
  const cut = name.lastIndexOf(" ");
  brand.setAttribute("aria-label", t("go.suivi.brand", { name }));
  const logo = el("span", "", "lgo");
  logo.setAttribute("aria-hidden", "true");
  const files = LOGO[document.documentElement.dataset.mode === "dark" ? "dark" : "light"];
  const picture = el("picture");
  const phone = el("source");
  phone.media = "(max-width: 600px), (pointer: coarse) and (max-height: 500px)";
  phone.srcset = files.on48;
  const img = el("img");
  img.src = files.on;
  img.alt = "";
  picture.append(phone, img);
  logo.append(picture);
  brand.append(
    logo,
    cut > 0 ? name.slice(0, cut) : name,
    el("b", cut > 0 ? name.slice(cut + 1) : ""),
  );
  const r3 = el("span", "", "r3");
  const theme = el("button", "", "ib sv-keep");
  theme.type = "button";
  theme.setAttribute("aria-label", t("go.suivi.theme.switch"));
  theme.append(themeIcon());
  theme.addEventListener("click", () => toggleMode());
  r3.append(theme);
  bar.append(brand, r3);
  const hd = el("div", "", "hd");
  const crumb = el("p", "", "crb");
  crumb.append(el("b", t("go.suivi.crumb")));
  const idr = el("div", "", "idr");
  const box = el("div");
  const h1 = el("h1", t("go.suivi.signin.title"), "h1");
  h1.tabIndex = -1;
  box.append(h1, el("p", t("go.suivi.signin.lead"), "t2"));
  idr.append(box);
  hd.append(crumb, idr);
  const one = el("div", "", "one");
  const card = el("section", "", "cd3 sv-signin");
  const body = el("div", "", "bd");
  if (ended) body.append(el("p", t("go.suivi.signin.ended"), "sv-line"));
  if (s.state === "signed" && (s.me.role ?? "contributor") === "contributor")
    body.append(el("p", t("go.suivi.signin.signed", { name: pseudonym(s.me) }), "t2 sm sv-line"));
  body.append(loginForm());
  const back = el("a", t("go.suivi.signin.map"), "sv-back");
  back.href = "/";
  body.append(back);
  card.append(body);
  one.append(card);
  page.append(bar, hd, one);
  app.replaceChildren(page);
  h1.focus({ preventScroll: true });
}

function themeIcon(): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const c = document.createElementNS(NS, "circle");
  c.setAttribute("cx", "12");
  c.setAttribute("cy", "12");
  c.setAttribute("r", "8");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", "M12 4a8 8 0 0 0 0 16z");
  p.setAttribute("class", "fillc");
  svg.append(c, p);
  return svg;
}

/** The privileged entry's form: identifiant, mot de passe, « entrer », its error. */
function loginForm(): HTMLFormElement {
  const form = el("form", "", "sv-form");
  form.dataset.go = "suivi.signin.form";
  const field = (label: string, input: HTMLInputElement) => {
    const l = el("label", "", "sv-field");
    l.append(el("span", label, "lab"), input);
    return l;
  };
  const user = el("input");
  user.id = "review-pseudonym";
  user.type = "text";
  user.autocomplete = "username";
  user.autocapitalize = "none";
  user.spellcheck = false;
  user.required = true;
  const pass = el("input");
  pass.id = "review-password";
  pass.type = "password";
  pass.autocomplete = "current-password";
  pass.required = true;
  const error = el("p", "", "sv-line sv-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const submit = el("button", t("go.suivi.signin.submit"), "o3b pri");
  submit.type = "submit";
  form.append(
    field(t("account.form.pseudonym"), user),
    field(t("account.form.password"), pass),
    error,
    submit,
  );
  let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    submit.setAttribute("aria-disabled", "true");
    form.setAttribute("aria-busy", "true");
    const result = await signIn(user.value.trim(), pass.value);
    busy = false;
    submit.removeAttribute("aria-disabled");
    form.removeAttribute("aria-busy");
    if (result === "ok") {
      window.location.reload();
      return;
    }
    error.hidden = false;
    error.textContent = t(
      result === "credentials"
        ? "account.form.error"
        : result === "offline"
          ? "account.form.offline"
          : "account.form.failed",
    );
    if (result === "credentials") {
      pass.value = "";
      pass.focus();
    }
  });
  return form;
}

// --- start ---------------------------------------------------------------------------------

/** The API unreachable (a dev server without it, the API down): said in the page. */
function down(e: unknown): void {
  const page = el("div", "", "v3 x3 fcm sv");
  const hd = el("div", "", "hd");
  const h1 = el("h1", t("go.suivi.down.title"), "h1");
  h1.tabIndex = -1;
  hd.append(h1, el("p", errorWord(e), "t2"));
  page.append(hd);
  page.dataset.go = "suivi.down";
  app.replaceChildren(page);
  h1.focus({ preventScroll: true });
}

async function load(): Promise<void> {
  let who: Who;
  try {
    who = await fetchWho();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) void signInView();
    else down(e);
    return;
  }
  if (who.role !== "admin" && who.role !== "reviewer") {
    void signInView();
    return;
  }
  const m = mountSuivi(app, {
    who: { pseudonym: who.pseudonym, role: who.role },
    index: SITE_INDEX,
    mountRegistre: (host) => registreInto(host, who),
    signedOut: (ended) => {
      m.unmount();
      void signInView(ended);
    },
    logout: async () => {
      await logout();
      m.unmount();
      void signInView();
    },
  });
  // The h1 says where the page is; Tab starts from it.
  requestAnimationFrame(() =>
    app.querySelector<HTMLElement>('[data-go="suivi.h1"]')?.focus({ preventScroll: true }),
  );
}
// The page title comes from the catalogue at build time (revue.html, vite.config.ts).
void load();
