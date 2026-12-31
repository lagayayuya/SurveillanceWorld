// 24. A commune by its address, as a link brings one there: its text read whole without a program,
// then with them the same text until the map is there; the wrong name before the code put right in
// the bar; « partager » gives the one address, without the filters; Back; a camera's own address;
// and the commune's again without network, once kept.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { front } from "../offline-kit.mjs";
import { launchOptions } from "../ui.mjs";
import { FORMATS, go } from "./toolbox.mjs";

export const fault = {
  what: "the shared link with the filters and the place of the map, as the bar has them",
  async apply(context, role) {
    if (role !== "me") return;
    await context.addInitScript(() => {
      window.__wrong = true;
      Object.defineProperty(navigator, "share", {
        configurable: true,
        get: () => async () => {
          window.__shared = location.href;
        },
      });
      navigator.clipboard.writeText = async () => {
        window.__shared = location.href;
      };
    });
  },
};

const slugged = (name) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-");
const path = (me) => new URL(me.page.url()).pathname;
/** What « partager » gives is kept in the page: the phone's menu, or the clipboard. */
const LISTEN = () => {
  if (window.__shared !== undefined || window.__wrong) return;
  window.__shared = null;
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: async (what) => {
      window.__shared = what.url;
    },
  });
  if (navigator.clipboard)
    navigator.clipboard.writeText = async (text) => {
      window.__shared = text;
    };
};

/** The map alone is seen: the page's text is a screen reader's. */
const ALONE = () => {
  const text = document.querySelector("#texte");
  return !text || text.getBoundingClientRect().width <= 1;
};

/** The page as it is served: every word of the text, and links that lead to pages of the site. */
async function without(j, city, dep) {
  j.step("without a program");
  const context = await j.env.browser.newContext({ ...j.options(), javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    const link = `${j.app}commune/${slugged(city.name)}-${city.insee}`;
    const answer = await page.goto(link);
    j.ok(answer.status() === 200, "the commune's address answers", String(answer.status()));
    const main = page.locator("main#texte");
    j.need(await main.isVisible(), "its text is on the screen");
    const h1 = await main.locator("h1").innerText();
    j.ok(h1.includes(city.name), "it says which commune", h1);
    j.ok(/\d+ caméras? .*recensées?/.test(await main.innerText()), "and how many cameras");
    const title = await page.title();
    j.ok(title.includes(city.name), "the page's title too", title);
    const covered = await page.evaluate(() => {
      const r = document.querySelector("main#texte h1").getBoundingClientRect();
      const top = document.elementFromPoint(r.x + 8, r.y + r.height / 2);
      return top?.closest("main") ? null : (top?.outerHTML.slice(0, 80) ?? "nothing");
    });
    j.ok(covered === null, "nothing stands over it", covered ?? "");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    j.ok(wide <= 0, "nothing goes out sideways", `${wide} px`);
    if (j.env.shots)
      await page.screenshot({ path: join(j.env.shots, `${j.format}-p24-sans-programme.png`) });
    await main.locator(`a[href*="/departement/"][href$="-${dep.code}"]`).first().click();
    await page.waitForURL(/\/departement\//);
    j.ok(
      (await page.locator("main#texte h1").innerText()).length > 0,
      "the département's page opens from it",
    );
  } finally {
    await context.close();
  }
}

export default async function (j) {
  const { city, dep } = j.place;
  const right = `/commune/${slugged(city.name)}-${city.insee}`;
  await without(j, city, dep);

  j.step("with them, under a wrong name, a filter on");
  const me = await j.person();
  await me.context.addInitScript(LISTEN);
  // The map's tiles wait a moment: what is read meanwhile is the commune's text.
  let let_go;
  const held = new Promise((done) => {
    let_go = done;
  });
  await me.context.route(/\/tiles\/meta\.json/, async (route) => {
    await held;
    await route.fallback();
  });
  await me.open(`commune/une-autre-${city.insee}?forme=dome`);
  j.ok(
    await me.lit("main#texte h1"),
    "its text is read while the map is on its way",
    await me.text("#texte"),
  );
  await me.shot("texte");
  let_go();
  await me.mapReady();
  j.need(
    await me.reads(go("shell.panel"), new RegExp(city.name, "i")),
    "the commune's panel opens on the map",
  );
  j.ok(await me.until(ALONE, null, 10_000), "the text leaves the screen, never both");
  j.ok(
    await me.until((p) => location.pathname === p, right, 10_000),
    "the bar has the right name",
    me.page.url(),
  );
  j.ok(me.query("forme") === "dome", "the filter is still on", me.page.url());
  await me.healthy("the commune by its address");
  await me.shot("carte");

  j.step("« partager »");
  const canonical = () =>
    me.page.evaluate(() => document.querySelector("link[rel=canonical]").href);
  await me.press(go("shell.share"));
  await me.until(() => typeof window.__shared === "string", null, 10_000);
  const shared = await me.page.evaluate(() => window.__shared);
  j.ok(
    shared === `${j.app.slice(0, -1)}${right}` && shared === (await canonical()),
    "the link is the commune's one address: no filter, no place",
    shared,
  );
  if (!me.phone)
    j.ok(
      await me.reads(go("shell.shared"), /^lien copié$/i),
      "« lien copié » is said",
      await me.text(go("shell.shared")),
    );
  await me.healthy("the link given");

  j.step("the département from there, then Back");
  await me.press(`${go("shell.panel")} nav a[href*="/departement/"]`);
  j.ok(
    await me.until(() => location.pathname.startsWith("/departement/"), null, 15_000),
    "the département has its own address",
    me.page.url(),
  );
  await me.page.goBack();
  j.ok(
    (await me.address("insee", city.insee)) && path(me) === right,
    "Back: the commune's",
    me.page.url(),
  );
  await me.page.reload();
  await me.mapReady();
  j.ok(
    await me.reads(go("shell.panel"), new RegExp(city.name, "i")),
    "reloaded, the same commune",
    me.page.url(),
  );

  j.step("a camera by its address");
  const { camera } = j.place.p3;
  await me.open(`camera/${camera.id}`);
  await me.mapReady();
  j.ok(await me.until(ALONE, null, 10_000), "its text leaves the screen once the map is there");
  j.ok(await me.lit(go("fiche.name")), "its sheet opens on the map", me.page.url());
  j.ok(path(me) === `/camera/${camera.id}`, "the address kept", me.page.url());
  if (me.phone) {
    const crumbs = await me.text(`${go("shell.panel")} nav`);
    j.ok(!/^carte/i.test(crumbs ?? ""), "its line of places without « carte »", crumbs);
  }
  await me.healthy("a camera by its address");
  await me.shot("camera");

  await offline(j, city, right);
}

/** The commune kept, the network cut, its address opened again. */
async function offline(j, city, right) {
  j.step("without network");
  const profile = mkdtempSync(join(tmpdir(), "parcours-"));
  const net = await front(j.app);
  const engine = FORMATS[j.format].engine;
  try {
    const context = await { chromium, webkit }[engine].launchPersistentContext(profile, {
      ...launchOptions(engine),
      ...j.options(),
      headless: true,
    });
    const me = await j.welcome(context, { app: `${net.url}/` });
    await me.open(right.slice(1));
    const button = go("commune.keep-button");
    await me.reads(button, /garder hors ligne/i);
    await me.press(button);
    j.need(await me.reads(button, /^retirer$/), "the commune is kept", await me.text(button));
    await net.cut();
    await me.open(right.slice(1));
    j.ok(
      await me.reads(go("shell.panel"), new RegExp(city.name, "i")),
      "its address opens it without network",
      me.page.url(),
    );
    j.ok(
      await me.until(
        (all) =>
          all.every((s) => {
            const b = document.querySelector(s);
            const r = b.getBoundingClientRect();
            return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          }),
        me.phone
          ? [go("shell.share")]
          : [go("shell.share"), `${go("shell.panel")} [data-go="shell.close"]`],
        10_000,
      ),
      "« partager » and ✕ stand clear of the « hors ligne » bar",
    );
    await me.healthy("the commune by its address, without network");
    await me.shot("hors-ligne");
  } finally {
    for (const p of [...j.people]) if (p.app.startsWith(net.url)) await p.context.close();
    await net.close?.();
    rmSync(profile, { recursive: true, force: true });
  }
}
