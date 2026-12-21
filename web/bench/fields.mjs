// The site's text fields and how to reach each one, for the benches that type in them
// (smoke-keyboard.mjs: a phone's keyboard over them; smoke-formats.mjs: the page never
// zoomed by them, on every touch format). One list, so that a new field is checked by
// both. Each case opens its screen in a fresh context (the API answered by the page:
// account.mjs mockApi, compte-mock.mjs mockCompte, profile-mock.mjs mockProfile) and names its
// field and its form's submit button; `box`, the window the keyboard must leave the field in
// view of (the sign-in's and « réglages »' dialogs: go/; none, the camera sheet #sheet);
// `keyboard: false`, a field smoke-keyboard does not play the keyboard over (« Modifier »'s
// panel is not a sheet). /revue's fields are a desktop tool's: not here.
import { mockApi, OSM_SIGNUP } from "./account.mjs";
import { mockCompte } from "./compte-mock.mjs";
import { DOME_CAM, mockProfile, AT as PROFILE_AT } from "./profile-mock.mjs";

/** The cases on the site at `app` (its address, ending with /), the map at `at`. */
export function fieldCases(app, at) {
  /** Signed out, sign-in with OpenStreetMap on (its signup waiting for `?osm=signup`). */
  const visitor = (url, ready) => async (context) => {
    await mockApi(context, { osm: { login: true, server: "dev", signup: { ...OSM_SIGNUP } } });
    const page = await context.newPage();
    await page.goto(`${app}?${url.slice(1)}${at}`);
    await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60_000 });
    await page.waitForSelector(ready, { timeout: 30_000 });
    return page;
  };
  /** Signed in (the account's routes answered by compte-mock.mjs), « réglages » open
   * (?compte=reglages), then `open` tapped (a key that unfolds a form). */
  const signed = (opts, open, ready) => async (context) => {
    await mockCompte(context, opts);
    const page = await context.newPage();
    await page.goto(`${app}?mode=clair&compte=reglages${at}`);
    await page.waitForSelector(open, { timeout: 30_000 });
    await page.waitForTimeout(800);
    await page.locator(open).scrollIntoViewIfNeeded();
    await page.locator(open).tap();
    await page.waitForSelector(ready, { state: "visible", timeout: 15_000 });
    return page;
  };
  const rg = (part) => `[data-go='reglages.${part}']`;
  return [
    {
      name: "« Entrer », the password (?compte=motdepasse)",
      open: visitor("&compte=motdepasse", "[data-go='connexion.password-form']"),
      field: "[data-go='connexion.secret']",
      submit: "[data-go='connexion.enter']",
      box: "[data-go='connexion.dialog']",
    },
    {
      name: "« Choisissez votre pseudonyme » (?osm=signup)",
      open: visitor("&osm=signup", "[data-go='connexion.pseudo-form']"),
      field: "[data-go='connexion.pseudonym']",
      submit: "[data-go='connexion.go']",
      box: "[data-go='connexion.dialog']",
    },
    {
      name: "« Changer le mot de passe », the new one",
      open: signed({ password: true }, rg("password"), rg("password-form")),
      field: rg("password-new"),
      submit: rg("password-send"),
      box: "[data-go='shell.page']",
    },
    {
      name: "« Supprimer mon compte », the password",
      open: signed({ password: true }, rg("delete"), rg("delete-form")),
      field: rg("delete-input"),
      submit: rg("delete-confirm"),
      box: "[data-go='shell.page']",
    },
    {
      name: "« Relier à OpenStreetMap », the password",
      open: signed({ password: true, osm: false }, rg("osm-link"), rg("osm-form")),
      field: rg("osm-password"),
      submit: rg("osm-send"),
      box: "[data-go='shell.page']",
    },
    {
      name: "« Publier aussi sur OpenStreetMap en mon nom », the password",
      open: signed({ password: true, osm: true }, rg("publish"), rg("publish-form")),
      field: rg("publish-password"),
      submit: rg("publish-send"),
      box: "[data-go='shell.page']",
    },
    {
      name: "the filters' operator (C-Filtres, « quel exploitant ? »)",
      open: async (context) => {
        await mockApi(context, {});
        const page = await context.newPage();
        await page.goto(`${app}?filtres&op=V${at}`);
        await page.waitForFunction(() => window.__map?.loaded(), null, { timeout: 60_000 });
        await page.waitForSelector("[data-go='filters.operator']", { timeout: 15_000 });
        return page;
      },
      field: "[data-go='filters.operator']",
      submit: null,
    },
    {
      name: "« Modifier », « Exploitant précis »",
      keyboard: false,
      open: async (context) => {
        await mockProfile(context, { account: { password: true } });
        const page = await context.newPage();
        await page.goto(`${app}?cam=${DOME_CAM}${PROFILE_AT}`);
        await page.waitForSelector("#sheet #part-modify", { timeout: 30_000 });
        await page.waitForTimeout(800);
        await page.locator("#part-modify").tap();
        await page.waitForSelector("#modify-panel", { timeout: 20_000 });
        const line = page.locator('#modify-panel .modify-line[data-field="operator"]');
        if (await line.evaluate((e) => e.tagName === "BUTTON")) await line.tap();
        await page.waitForSelector("#modify-operator-search", { timeout: 10_000 });
        return page;
      },
      field: "#modify-operator-search",
      submit: null,
    },
  ];
}
