// /revue, the team's page: the « Suivi » of Surveillance Go (boards V-Suivi-*; go/suivi/).
// Contributions are published at once and the team watches afterwards: « à trancher » (what only
// the team can settle), « changements » (everything that changed, undone or put back), and for an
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
import { errorWord } from "../go/suivi/gestes";
import { mountSuivi } from "../go/suivi/suivi";
import { keepUncounted } from "../hit";
import "../go/suivi/suivi.css";
import { LOGO, nameParts } from "../go/brand";
import { t } from "../i18n";
import { loadPunkFonts, loadReviewRegistre, SITE_INDEX } from "../index-flag";
import { ApiError } from "../participate/api";
import { followMode, modeChoice } from "../theme";
import "../theme/go/go.css";
import type { AdminNav } from "./admin";
import { fetchWho, signIn, signInKey, type Who } from "./auth";
import { canUseKeys, type KeyOptions, stopAsking } from "./passkey";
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

/** A page before the suivi (the sign-in, the API down), in its frame: the bar with the brand, one
 * column under it (no board draws them: the suivi's own vocabulary). */
function plainPage(hook: string, title: string, ...body: Node[]): void {
  const page = el("div", "", "su");
  page.lang = "fr";
  page.dataset.go = hook;
  const name = t("app.name");
  const { first, last } = nameParts(name);
  const brand = el("a", "", "br9");
  brand.href = "/";
  brand.setAttribute("aria-label", t("go.suivi.brand", { name }));
  const files = LOGO[document.documentElement.dataset.mode === "dark" ? "dark" : "light"];
  const picture = el("picture");
  const phone = el("source");
  phone.media = "(max-width: 899px), (pointer: coarse) and (max-height: 500px)";
  phone.srcset = files.on48;
  const img = el("img");
  img.src = files.on;
  img.alt = "";
  picture.append(phone, img);
  brand.append(picture, el("span", first), " ", el("b", last));
  const bar = el("header", "", "ba9");
  const side = el("span", "", "r9");
  side.append(el("span", t("go.suivi.team"), "me9"));
  bar.append(brand, side);
  const h1 = el("h1", title);
  h1.tabIndex = -1;
  const column = el("div");
  column.append(h1, ...body);
  const at = el("div", "", "in9");
  at.append(column);
  page.append(bar, at);
  app.replaceChildren(page);
  h1.focus({ preventScroll: true });
}

/** The sign-in: who may enter, the form; a contributor signed in on the map is named; a session
 * that ended is said. */
async function signInView(ended = false): Promise<void> {
  const s = await loadSession();
  const back = el("a", t("go.suivi.signin.map"));
  back.href = "/";
  const lines = [t("go.suivi.signin.lead")];
  if (ended) lines.unshift(t("go.suivi.signin.ended"));
  else if (s.state === "signed" && (s.me.role ?? "contributor") === "contributor")
    lines.push(t("go.suivi.signin.signed", { name: pseudonym(s.me) }));
  plainPage(
    "suivi.signin",
    t("go.suivi.signin.title"),
    ...lines.map((x) => el("p", x)),
    loginForm(),
    back,
  );
}

/** The privileged entry's form: identifiant, mot de passe, « entrer », its error. */
function loginForm(): HTMLFormElement {
  const form = el("form", "", "fm9");
  form.dataset.go = "suivi.signin.form";
  const field = (label: string, input: HTMLInputElement) => {
    const l = el("label");
    l.append(el("span", label), input);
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
  const error = el("p", "", "er9");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const submit = el("button", t("go.suivi.signin.submit"), "b9 pri");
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
    if (typeof result === "object") {
      pass.value = "";
      error.hidden = true;
      form.replaceWith(
        keyStep(result.key, (why) => {
          document.querySelector('[data-go="suivi.signin.key"]')?.replaceWith(form);
          error.textContent = why;
          error.hidden = !why;
          pass.focus();
        }),
      );
      document.querySelector<HTMLElement>('[data-go="suivi.signin.key"] button')?.focus();
      return;
    }
    error.hidden = false;
    // One sentence for every refusal: which of the two was wrong is not said.
    error.textContent = t(
      {
        credentials: "go.suivi.signin.refused",
        rate: "go.suivi.signin.rate",
        offline: "account.form.offline",
        error: "account.form.failed",
      }[result],
    );
    if (result === "credentials") {
      pass.value = "";
      pass.focus();
    }
  });
  return form;
}

/** The entry's second step, for an account with an access key: asked at once, then again at the
 * button (a browser may want a gesture of its own); `back`: to the password, with why. */
function keyStep(options: KeyOptions, back: (why: string) => void): HTMLFormElement {
  const form = el("form", "", "fm9");
  form.dataset.go = "suivi.signin.key";
  const able = canUseKeys();
  const hint = el("p", t(able ? "go.suivi.signin.key" : "go.suivi.key.unable"));
  hint.id = "review-key-hint";
  const error = el("p", "", "er9");
  error.setAttribute("role", "alert");
  error.hidden = true;
  const use = el("button", t("go.suivi.key.use"), "b9 pri");
  use.type = "submit";
  use.setAttribute("aria-describedby", hint.id);
  const other = el("button", t("go.suivi.signin.key_back"), "b9 q");
  other.type = "button";
  other.addEventListener("click", () => {
    stopAsking();
    back("");
  });
  form.append(hint, error, ...(able ? [use] : []), other);
  let busy = false;
  const ask = async () => {
    if (busy) return;
    busy = true;
    error.hidden = true;
    use.setAttribute("aria-disabled", "true");
    form.setAttribute("aria-busy", "true");
    const result = await signInKey(options);
    busy = false;
    use.removeAttribute("aria-disabled");
    form.removeAttribute("aria-busy");
    if (result === "ok") return window.location.reload();
    if (!form.isConnected) return;
    // Its question served, or it is too late for it: from the password again.
    if (result === "refused") return back(t("go.suivi.signin.key_refused"));
    if (result === "late") return back(t("go.suivi.signin.key_late"));
    if (result === "served") return back(t("go.suivi.signin.key_served"));
    error.textContent = t(
      {
        silent: "go.suivi.key.silent",
        offline: "account.form.offline",
        error: "go.suivi.key.failed",
      }[result],
    );
    error.hidden = false;
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void ask();
  });
  if (able) void ask();
  return form;
}

// --- start ---------------------------------------------------------------------------------

/** The API unreachable (a dev server without it, the API down): said in the page. */
function down(e: unknown): void {
  const again = el("button", t("go.suivi.retry"), "b9");
  again.type = "button";
  again.addEventListener("click", () => window.location.reload());
  plainPage("suivi.down", t("go.suivi.down.title"), el("p", errorWord(e)), again);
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
  // The team's device from now on: the site's counters leave the map's visits from it out.
  keepUncounted({ uncounted: true });
  // Several requests may learn at once that the session ended: one sign-in.
  let out = false;
  const leave = (ended = false) => {
    if (out) return;
    out = true;
    m.unmount();
    void signInView(ended);
  };
  const m = mountSuivi(app, {
    who: { pseudonym: who.pseudonym, role: who.role },
    index: SITE_INDEX,
    mountRegistre: (host) => registreInto(host, who),
    signedOut: leave,
    logout: async () => {
      await logout();
      leave();
    },
  });
  // The h1 says where the page is; Tab starts from it.
  requestAnimationFrame(() =>
    app.querySelector<HTMLElement>('[data-go="suivi.h1"]')?.focus({ preventScroll: true }),
  );
}
// The page title comes from the catalogue at build time (revue.html, vite.config.ts).
void load();
